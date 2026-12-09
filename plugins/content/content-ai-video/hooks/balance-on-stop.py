#!/usr/bin/env python3
"""Stop hook: when Claude finishes a turn, run the project's balance command and
show the result to the human, so spend is visible without asking.

Off unless the project names a command. Never blocks. Fails open: when the
command is missing, fails or hangs, it prints one line to stderr and exits 0.

Settings: .claude/content-ai-video.json in the project
  { "hooks": { "balanceOnStop": ["<balance command>", "<arg>"] } }

The command runs from the project folder, with no shell, and only while the
user's trust record holds its hash for this project. Settings come from the repo,
so a command nobody trusted, or one changed since, or one naming a project file
that changed since, is not run: the hook prints one line naming ai-video-trust and
lets the turn end. In a git work tree the hash also covers every tracked file
except data files (media and .jsonl) in the ledger and the capture folder, so
a pull that changes a module the command loads untrusts it too. Git is asked for
the index only, so no filter in the repo's git config runs. When git is missing
or fails there, or the ledger or capture folder is the project root or outside
it, nothing is trusted. A command with a character outside printable ASCII never
runs.

Trust record: ~/.claude/content-ai-video.trust.json
  { "<real project path>": { "hooks.balanceOnStop": "<sha256 of the canonical form below>" } }
"""
import hashlib
import json
import os
import stat
import subprocess
import sys
import time

NAME = "content-ai-video balance-on-stop"
SETTING = "hooks.balanceOnStop"
TIMEOUT = 15
GIT_TIMEOUT = 4
MAX_CHARS = 300
DEFAULT_LEDGER = "production/generations.jsonl"
DEFAULT_DIR = "production/outputs"
DATA_EXTENSIONS = [".jsonl", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm",
                   ".wav", ".mp3", ".m4a"]
GIT = ["git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-optional-locks"]


def warn(msg):
    print(f"{NAME}: {msg}", file=sys.stderr)


# Canonical form. bin/lib/trust.mjs (ai-video-trust) and hooks/capture-generations.py build the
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


def load_command(project_dir):
    """The balance command and the settings, or None."""
    path = os.path.join(project_dir, ".claude", "content-ai-video.json")
    if not os.path.isfile(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as exc:
        warn(f"cannot read {path} ({exc}); skipping")
        return None
    hooks = data.get("hooks") if isinstance(data, dict) else None
    cmd = hooks.get("balanceOnStop") if isinstance(hooks, dict) else None
    if cmd is None or cmd is False:
        return None
    if not (isinstance(cmd, list) and cmd and all(isinstance(a, str) and a for a in cmd)) or cmd[0].startswith("-"):
        warn("hooks.balanceOnStop must be a list of strings naming a command; skipping")
        return None
    return cmd, data


def main():
    raw = sys.stdin.read()
    try:
        event = json.loads(raw)
    except ValueError:
        warn("stdin is not JSON; skipping")
        return 0
    if not isinstance(event, dict):
        return 0
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or os.getcwd()
    loaded = load_command(project_dir)
    if loaded is None:
        return 0
    cmd, settings = loaded
    if not trusted(project_dir, SETTING, cmd, settings):
        warn(f"{SETTING} is not trusted for this project, so it did not run; review and trust it with ai-video-trust")
        return 0
    try:
        res = subprocess.run(cmd, cwd=project_dir, capture_output=True, text=True, timeout=TIMEOUT)
    except FileNotFoundError:
        warn(f"command not found: {cmd[0]}")
        return 0
    except subprocess.TimeoutExpired:
        warn(f"command timed out after {TIMEOUT}s")
        return 0
    except OSError as exc:
        warn(f"command failed: {exc}")
        return 0
    if res.returncode != 0:
        warn(f"command exited {res.returncode}")
        return 0
    text = " ".join(res.stdout.split())
    if not text:
        return 0
    if len(text) > MAX_CHARS:
        text = text[:MAX_CHARS] + "..."
    print(json.dumps({"systemMessage": f"Balance: {text}"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
