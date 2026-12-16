#!/usr/bin/env python3
"""PostToolUse hook: after a Bash call that submits a generation, find the result
URLs in its output, optionally download each with the project's own fetch command,
and append one ledger line per result as each one finishes.

Off unless the project turns it on. Never blocks. Fails open: on bad input or a
failed download it prints one line to stderr and lets the call through.

Settings: .claude/content-ai-video.json in the project
  {
    "paths": { "ledger": "production/generations.jsonl" },
    "hooks": {
      "capture": {
        "match": "<submit command prefix>",
        "dir": "production/outputs",
        "fetch": ["<project download command>", "<fixed arg>"]
      }
    }
  }

The hook makes no network call itself. When "fetch" is set, it runs that command
once per result, with the URL and the destination path appended as two arguments,
from the project folder, with no shell. Settings come from the repo, so the fetch
command runs only while the user's trust record holds its hash for this project,
which covers the arguments, every project file they name and, in a git work tree,
every tracked file except data files (media and .jsonl) in the ledger and the
download folder (see ai-video-trust). When git is missing or fails there, or the
ledger or download folder is the project root or outside it, nothing is trusted.
Git is asked for the index only, so no filter in the repo's git config runs. A
command with a character outside printable ASCII is never trusted. Untrusted,
results are logged as not downloaded.

Downloads stop after 250 s, so the hook ends inside its 300 s limit. The rest are
logged as not downloaded. CONTENT_AI_VIDEO_CAPTURE_BUDGET overrides the 250.
Ledger and downloads stay inside the project, even through a symlinked folder.
"""
import datetime
import hashlib
import json
import os
import re
import shlex
import stat
import subprocess
import sys
import time

NAME = "content-ai-video capture-generations"
SETTING = "hooks.capture.fetch"
DEFAULT_DIR = "production/outputs"
DEFAULT_LEDGER = "production/generations.jsonl"
FETCH_TIMEOUT = 90
GIT_TIMEOUT = 20
DEFAULT_BUDGET = 250.0
DATA_EXTENSIONS = [".jsonl", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm",
                   ".wav", ".mp3", ".m4a"]
GIT = ["git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-optional-locks"]
MEDIA = r"mp4|mov|webm|gif|png|jpe?g|webp"
URL_RE = re.compile(r"https://[^\s\"'<>]+?\.(" + MEDIA + r")(?:\?[^\s\"'<>]*)?(?=[\s\"'<>),\]]|$)", re.IGNORECASE)


def warn(msg):
    print(f"{NAME}: {msg}", file=sys.stderr)


def budget():
    try:
        return float(os.environ.get("CONTENT_AI_VIDEO_CAPTURE_BUDGET", DEFAULT_BUDGET))
    except ValueError:
        return DEFAULT_BUDGET


# Canonical form. bin/lib/trust.mjs (ai-video-trust) and hooks/balance-on-stop.py build the
# same bytes; change all three together.
#   Only a command whose every argument is printable ASCII (0x20 to 0x7E) can be trusted.
#   The hash is the sha256 hex of compact JSON [argv, files, tree], with every character outside 0x20
#   to 0x7E written as a lowercase \uXXXX escape (UTF-16 units; JSON's own short escapes such as \n stay).
#   files lists, in argv order, each argument that names an existing regular file. An argument is
#   resolved as given when absolute, else as <real project path>/<arg>, with symlinks resolved by the OS:
#     [i, "in", "<path relative to the real project path, / separated>", "<sha256 hex of its bytes>"]
#       when its real path is inside the project;
#     [i, "out", "<real path>"]
#       when its real path is outside the project, whether the argument is absolute or relative. Bound
#       by path only, since files outside the project are not repo-controlled, but a symlink in the
#       project that the repo points somewhere else changes the real path.
#   excludes is [ledger, capture dir]: paths.ledger (default production/generations.jsonl) and
#     hooks.capture.dir (default production/outputs), the paths the capture hook writes. A value that is
#     not a printable ASCII string, is blank or starts with -, takes the default. Otherwise spaces round
#     it are cut and empty and . segments dropped. Nothing is trusted when a value starts with / or has
#     a .. segment, when nothing is left (the project root), when the path, with every symlink in it
#     resolved, is the real project path or outside it, when the ledger's extension (as below) is not
#     .jsonl or it is an existing folder, or when the capture dir exists and is not a folder.
#   tree is null when neither the real project path nor any folder above it holds a .git entry: then
#   only the named files are covered. Otherwise it is [excludes, data extensions, "<sha256 hex>"]:
#     data extensions is [".jsonl", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm",
#       ".wav", ".mp3", ".m4a"]. No config format is one, so package.json and the like stay bound.
#     Run from the real project path, with no shell and every GIT_* variable removed from the
#     environment, one git call: `git -c core.fsmonitor=false -c core.hooksPath=/dev/null
#     --no-optional-locks ls-files -s -z -- .`. It reads the index only, so no filter runs. Each
#     NUL-separated record is "<mode> <object> <stage>\t<path>", the path relative to the project.
#     A record is a data file, and left out, when all hold: its path is an exclude or under one (the
#     exclude then "/"); the part of its last segment from the last "." on, not at the start of the
#     segment, lowercased (ASCII), is a data extension; its mode is not 120000; and the path, read
#     without following a symlink, is not a symlink. Every other record is kept, in order.
#     The hex is the sha256 of, for each kept record: path NUL mode NUL state NUL, where state is
#     "file <sha256 hex of its bytes>", "link <link target>", "missing" or "other", read from the work
#     tree without following a symlink. When git is missing, fails or times out, nothing is trusted.


def printable(cmd):
    return all(all(0x20 <= ord(c) <= 0x7E for c in arg) for arg in cmd)


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def command_files(root, cmd):
    """The files entry of the canonical form. Raises OSError when a project file cannot be read."""
    files = []
    for i, arg in enumerate(cmd):
        full = os.path.join(root, arg)
        if not os.path.isfile(full):
            continue
        real = os.path.realpath(full)
        if real.startswith(root + os.sep):
            files.append([i, "in", real[len(root) + 1:].replace(os.sep, "/"), file_sha256(real)])
        else:
            files.append([i, "out", real])
    return files


def extension(rel):
    """The part of a path's last segment from its last ".", ASCII lowercased, or "" when there is none."""
    base = rel[rel.rfind("/") + 1:]
    dot = base.rfind(".")
    return "".join(c.lower() if "A" <= c <= "Z" else c for c in base[dot:]) if dot > 0 else ""


def excluded(root, value, default, ledger):
    """One excluded path from settings, as the canonical form says, or None when it is the project
    root or outside it, when a folder is an existing non-folder, or when the ledger is not .jsonl."""
    rel = default
    if isinstance(value, str) and printable([value]) and value.strip() and not value.strip().startswith("-"):
        v = value.strip()
        parts = [p for p in v.split("/") if p not in ("", ".")]
        if v.startswith("/") or ".." in parts or not parts:
            return None
        rel = "/".join(parts)
    real = os.path.realpath(os.path.join(root, rel))
    if not real.startswith(root + os.sep):
        return None
    if ledger and (extension(rel) != ".jsonl" or os.path.isdir(real)):
        return None
    if not ledger and os.path.exists(real) and not os.path.isdir(real):
        return None
    return rel


def excludes(root, data):
    """The paths the hooks write, whose data files are left out of the tree hash, or None when one
    is the project root or outside it."""
    data = data if isinstance(data, dict) else {}
    paths = data.get("paths") if isinstance(data.get("paths"), dict) else {}
    hooks = data.get("hooks") if isinstance(data.get("hooks"), dict) else {}
    cap = hooks.get("capture") if isinstance(hooks.get("capture"), dict) else {}
    out = [excluded(root, paths.get("ledger"), DEFAULT_LEDGER, True),
           excluded(root, cap.get("dir"), DEFAULT_DIR, False)]
    return None if None in out else out


def is_data(rel, mode, skip, full):
    """True when a tracked path is a data file under an excluded path, as the canonical form says."""
    if mode == b"120000":
        return False
    if not any(rel == p or rel.startswith(p + b"/") for p in skip):
        return False
    base = rel[rel.rfind(b"/") + 1:]
    dot = base.rfind(b".")
    if dot <= 0 or base[dot:].lower().decode("latin-1") not in DATA_EXTENSIONS:
        return False
    try:
        return not stat.S_ISLNK(os.lstat(full).st_mode)
    except OSError:
        return True


def in_git_tree(root):
    folder = root
    while True:
        if os.path.lexists(os.path.join(folder, ".git")):
            return True
        parent = os.path.dirname(folder)
        if parent == folder:
            return False
        folder = parent


def git(root, args, deadline):
    left = deadline - time.monotonic()
    if left <= 0:
        raise OSError("git timed out")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    try:
        res = subprocess.run(GIT + args, cwd=root, env=env, stdin=subprocess.DEVNULL,
                             capture_output=True, timeout=left)
    except subprocess.TimeoutExpired:
        raise OSError("git timed out")
    if res.returncode != 0:
        raise OSError(f"git exited {res.returncode}")
    return res.stdout


def file_state(path):
    try:
        st = os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return b"missing"
    if stat.S_ISLNK(st.st_mode):
        return b"link " + os.readlink(path)
    if stat.S_ISREG(st.st_mode):
        return b"file " + file_sha256(path).encode("ascii")
    return b"other"


def tree_state(root, skip, timeout):
    """The tree entry of the canonical form. Raises OSError when git is missing or fails."""
    if not in_git_tree(root):
        return None
    index = git(root, ["ls-files", "-s", "-z", "--", "."], time.monotonic() + timeout)
    skip_bytes = [p.encode("ascii") for p in skip]
    digest = hashlib.sha256()
    base = os.fsencode(root) + os.fsencode(os.sep)
    for record in index.split(b"\0"):
        if not record:
            continue
        tab = record.find(b"\t")
        if tab == -1:
            raise OSError("git printed an index line with no path")
        mode, rel = record[:record.find(b" ")], record[tab + 1:]
        if is_data(rel, mode, skip_bytes, base + rel):
            continue
        digest.update(rel + b"\0" + mode + b"\0" + file_state(base + rel) + b"\0")
    return [list(skip), DATA_EXTENSIONS, digest.hexdigest()]


def command_hash(project_dir, cmd, skip):
    root = os.path.realpath(project_dir)
    tree = tree_state(root, skip, GIT_TIMEOUT)
    text = json.dumps([cmd, command_files(root, cmd), tree], separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(text.replace("\x7f", "\\u007f").encode("ascii")).hexdigest()


def trusted(project_dir, setting, cmd, settings):
    """True only when the user's trust record, read without following a symlink, holds this command,
    the project files it names and, in a git work tree, the tracked files, and every argument is
    printable ASCII. False when git is missing or fails in a git work tree, or when an excluded path
    in the settings is the project root or outside it."""
    if not printable(cmd):
        return False
    skip = excludes(os.path.realpath(project_dir), settings)
    if skip is None:
        return False
    path = os.path.join(os.path.expanduser("~"), ".claude", "content-ai-video.trust.json")
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, encoding="utf-8") as fh:
            data = json.load(fh)
        entry = data.get(os.path.realpath(project_dir)) if isinstance(data, dict) else None
        if not isinstance(entry, dict) or not isinstance(entry.get(setting), str):
            return False
        return entry[setting] == command_hash(project_dir, cmd, skip)
    except (OSError, ValueError):
        return False


def safe_rel(value, default):
    """A project-relative path with no '..', no leading '/' and no leading '-'."""
    if not isinstance(value, str) or not value.strip():
        return default
    v = value.strip().rstrip("/")
    if v.startswith(("/", "-")) or ".." in v.split("/"):
        warn(f"refusing path {value!r}; using {default}")
        return default
    return v


def load_settings(project_dir):
    path = os.path.join(project_dir, ".claude", "content-ai-video.json")
    if not os.path.isfile(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as exc:
        warn(f"cannot read {path} ({exc}); capture is off")
        return None
    if not isinstance(data, dict):
        return None
    hooks = data.get("hooks") if isinstance(data.get("hooks"), dict) else {}
    cap = hooks.get("capture")
    if not isinstance(cap, dict):
        return None
    match = cap.get("match")
    if not isinstance(match, str) or not match.strip():
        return None
    fetch = cap.get("fetch")
    if fetch is not None:
        ok = isinstance(fetch, list) and fetch and all(isinstance(a, str) and a for a in fetch)
        if not ok or fetch[0].startswith("-"):
            warn("hooks.capture.fetch must be a list of strings naming a command; downloads are off")
            fetch = None
    paths = data.get("paths") if isinstance(data.get("paths"), dict) else {}
    return {
        "match": match.strip(),
        "dir": safe_rel(cap.get("dir"), DEFAULT_DIR),
        "fetch": fetch,
        "ledger": safe_rel(paths.get("ledger"), DEFAULT_LEDGER),
        "settings": data,
    }


def response_text(resp):
    if isinstance(resp, str):
        return resp
    if not isinstance(resp, dict):
        return ""
    parts = [resp.get(k) for k in ("stdout", "output") if isinstance(resp.get(k), str)]
    content = resp.get("content")
    if isinstance(content, str):
        parts.append(content)
    elif isinstance(content, list):
        parts.extend(c.get("text", "") for c in content if isinstance(c, dict))
    return "\n".join(parts)


def find_urls(text):
    seen, out = set(), []
    for m in URL_RE.finditer(text):
        url = m.group(0)
        if url not in seen:
            seen.add(url)
            out.append((url, m.group(1).lower()))
    return out


# The ledger is usually committed, so the submit command is logged with its secrets replaced. The
# command is split into shell words first, so quoting and line continuations cannot hide a value.
REDACTED = "[REDACTED]"
COMMAND_LIMIT = 2000
UNPARSED = "[not logged: the command could not be split into shell words]"
# A name is secret when, lower-cased with its separators removed, it holds one of these words,
# or ends in one of the short ones. So api-key, api_key and apikey match, and keyframe does not.
SECRET_WORDS = ("token", "secret", "password", "passwd", "passphrase", "credential", "apikey",
                "accesskey", "privatekey", "authorization", "cookie", "session", "signature", "bearer")
SECRET_ENDINGS = ("key", "auth", "pass", "pwd", "sig")
USER_FLAGS = ("-u", "--user", "--proxy-user")
TOKEN_SHAPES = [
    re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+"),
    re.compile(r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"),
    re.compile(r"\b[0-9a-fA-F]{32,}\b"),
]
MIXED = re.compile(r"[A-Za-z0-9_+/=-]{24,}")


def secret_name(name):
    flat = re.sub(r"[^a-z0-9]", "", name.lower())
    return bool(flat) and (any(w in flat for w in SECRET_WORDS) or flat.endswith(SECRET_ENDINGS))


def mixed_token(m):
    t = m.group(0)
    looks_generated = re.search(r"[a-z]", t) and re.search(r"[A-Z]", t) and re.search(r"\d", t)
    return REDACTED if looks_generated else t


def redact_text(text):
    """Secrets inside one shell word: a URL password, query values, auth schemes, JSON values,
    a header value, and token-shaped strings (web tokens, UUIDs, long hex, generated keys)."""
    text = re.sub(r"(://)[^/\s@]+:[^/\s@]+@", lambda m: f"{m.group(1)}{REDACTED}@", text)
    text = re.sub(r"([?&;])([^=&\s#]+)=([^&\s#]*)",
                  lambda m: f"{m.group(1)}{m.group(2)}={REDACTED}" if secret_name(m.group(2)) else m.group(0), text)
    text = re.sub(r"\b(Bearer|Basic|Token|Digest)\s+\S+", lambda m: f"{m.group(1)} {REDACTED}", text, flags=re.IGNORECASE)
    text = re.sub(r"(\"([^\"\\]*)\"\s*:\s*)(\"(?:\\.|[^\"\\])*\"|[^,}\s]+)",
                  lambda m: f"{m.group(1)}\"{REDACTED}\"" if secret_name(m.group(2)) else m.group(0), text)
    text = re.sub(r"^([A-Za-z0-9-]+)(\s*:\s*)(.+)$",
                  lambda m: f"{m.group(1)}{m.group(2)}{REDACTED}" if secret_name(m.group(1)) else m.group(0), text)
    for shape in TOKEN_SHAPES:
        text = shape.sub(REDACTED, text)
    return MIXED.sub(mixed_token, text)


def redact_words(words):
    out = []
    hide_next = False
    for word in words:
        if hide_next:
            out.append(REDACTED)
            hide_next = False
            continue
        flag = re.match(r"^(-{1,2}[A-Za-z0-9][\w-]*)=(.*)$", word, re.DOTALL)
        assign = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)=(.*)$", word, re.DOTALL)
        if flag and (secret_name(flag.group(1)) or flag.group(1) in USER_FLAGS):
            out.append(f"{flag.group(1)}={REDACTED}")
        elif assign and secret_name(assign.group(1)):
            out.append(f"{assign.group(1)}={REDACTED}")
        elif word.startswith("-u") and len(word) > 2 and not word.startswith("--"):
            out.append(f"-u{REDACTED}")
        elif word.startswith("-") and (secret_name(word) or word in USER_FLAGS):
            out.append(word)
            hide_next = True
        else:
            out.append(redact_text(word))
    return out


def redact_command(command):
    """The command as the ledger records it, before any cut: secrets replaced, re-quoted from its
    shell words. UNPARSED when it does not split, so nothing unchecked is written."""
    joined = re.sub(r"\\\r?\n", " ", command.strip())
    try:
        words = shlex.split(joined, posix=True)
    except ValueError:
        return UNPARSED
    return shlex.join(redact_words(words))


def ledger_command(redacted):
    return redacted if len(redacted) <= COMMAND_LIMIT else redacted[:COMMAND_LIMIT] + "…"


def setting_of(command, match):
    m = re.search(re.escape(match) + r"\s+(\S+)", command)
    return m.group(1).strip("'\"") if m else "unknown"


def is_link(path):
    try:
        return stat.S_ISLNK(os.lstat(path).st_mode)
    except FileNotFoundError:
        return False


def inside(project_dir, path):
    """True when path, with every symlink in it resolved, stays inside the project."""
    root = os.path.realpath(project_dir)
    real = os.path.realpath(path)
    return real == root or real.startswith(root + os.sep)


def make_folder(project_dir, folder, rel):
    """Create a folder that must resolve inside the project. Return an error, or None."""
    if not inside(project_dir, folder):
        return f"refusing {rel}: it resolves outside the project"
    if is_link(folder):
        return f"refusing to write through symlink {rel}"
    try:
        os.makedirs(folder, exist_ok=True)
    except OSError as exc:
        return f"cannot create {rel} ({exc})"
    if not inside(project_dir, folder):
        return f"refusing {rel}: it resolves outside the project"
    return None


def free_dest(project_dir, folder, stamp, index, ext):
    i = index
    while True:
        rel = f"{folder}/{stamp}_{i}.{ext}"
        if not os.path.lexists(os.path.join(project_dir, rel)):
            return rel, i
        i += 1


def fetch_one(cmd, url, rel, project_dir, timeout):
    try:
        res = subprocess.run(cmd + [url, rel], cwd=project_dir, capture_output=True,
                             text=True, timeout=timeout)
    except FileNotFoundError:
        return f"fetch command not found: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return f"fetch timed out after {timeout:.0f}s"
    except OSError as exc:
        return f"fetch failed: {exc}"
    if res.returncode != 0:
        tail = (res.stderr or res.stdout).strip().splitlines()[-1:] or [""]
        return f"fetch exited {res.returncode}: {tail[0]}"
    if not os.path.isfile(os.path.join(project_dir, rel)):
        return "fetch reported success but wrote no file"
    return None


def append_ledger(project_dir, rel, line):
    """Append one line, opening and closing the file, so it is on disk if the hook is killed."""
    path = os.path.join(project_dir, rel)
    parent = os.path.dirname(path)
    if parent:
        err = make_folder(project_dir, parent, os.path.dirname(rel))
        if err:
            warn(err)
            return False
    if is_link(path):
        warn(f"refusing to write through symlink {rel}")
        return False
    flags = os.O_WRONLY | os.O_APPEND | getattr(os, "O_NOFOLLOW", 0)
    if not os.path.exists(path):
        flags |= os.O_CREAT | os.O_EXCL
    try:
        fd = os.open(path, flags, 0o644)
        with os.fdopen(fd, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(line) + "\n")
    except OSError as exc:
        warn(f"cannot write ledger {rel} ({exc})")
        return False
    return True


def capture(event, started):
    if not isinstance(event, dict) or event.get("tool_name") != "Bash":
        return 0
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or os.getcwd()
    cfg = load_settings(project_dir)
    if cfg is None:
        return 0
    tool_input = event.get("tool_input") if isinstance(event.get("tool_input"), dict) else {}
    command = str(tool_input.get("command", ""))
    if cfg["match"] not in command:
        return 0
    urls = find_urls(response_text(event.get("tool_response")))
    if not urls:
        return 0

    # The setting comes from the redacted command, so a secret right after the match is not logged.
    redacted = redact_command(command)
    setting = "unknown" if redacted == UNPARSED else setting_of(redacted, cfg["match"])
    stamp = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    saved, pending, late, failed = [], [], [], []
    notes = []
    if cfg["fetch"] and not trusted(project_dir, SETTING, cfg["fetch"], cfg["settings"]):
        warn(f"{SETTING} is not trusted for this project, so downloads are off; review and trust it with ai-video-trust")
        notes.append("Downloads are off: the fetch command is not trusted. Run ai-video-trust in the project to review and trust it.")
        cfg["fetch"] = None
    if cfg["fetch"]:
        err = make_folder(project_dir, os.path.join(project_dir, cfg["dir"]), cfg["dir"])
        if err:
            warn(f"{err}; downloads are off")
            cfg["fetch"] = None

    deadline = started + budget()
    ledger_ok = True
    index = 0
    for url, ext in urls:
        local = None
        if cfg["fetch"]:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                late.append(url)
            else:
                rel, index = free_dest(project_dir, cfg["dir"], stamp, index, ext)
                index += 1
                err = fetch_one(cfg["fetch"], url, rel, project_dir, min(FETCH_TIMEOUT, remaining))
                if err:
                    warn(f"{url}: {err}")
                    failed.append(f"{url} ({err})")
                else:
                    local = rel
                    saved.append(rel)
        else:
            pending.append(url)
        if ledger_ok:
            ledger_ok = append_ledger(project_dir, cfg["ledger"], {
                "time": now, "setting": setting, "url": url, "local_path": local,
                "command": ledger_command(redacted), "source": "capture-hook"})

    parts = [f"content-ai-video: {len(urls)} result(s) from {setting}."]
    parts.extend(notes)
    if saved:
        parts.append("Saved: " + ", ".join(saved) + ".")
    if pending:
        parts.append("Not downloaded: " + ", ".join(pending)
                     + ". Download each with the tool sheet's download command, then file it.")
    if late:
        parts.append("Not downloaded, time limit reached: " + ", ".join(late)
                     + ". Download each with the tool sheet's download command, then file it.")
    if failed:
        parts.append("Download failed: " + "; ".join(failed) + ".")
    parts.append(f"Ledger: {cfg['ledger']}." if ledger_ok else "Ledger not fully written; see stderr.")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse",
                                             "additionalContext": " ".join(parts)}}))
    return 0


def main():
    started = time.monotonic()
    raw = sys.stdin.read()
    try:
        event = json.loads(raw)
    except ValueError:
        warn("stdin is not JSON; skipping")
        return 0
    try:
        return capture(event, started)
    except Exception as exc:  # fail open: a hook bug must never block the call
        warn(f"unexpected error ({exc}); skipping")
        return 0


if __name__ == "__main__":
    sys.exit(main())
