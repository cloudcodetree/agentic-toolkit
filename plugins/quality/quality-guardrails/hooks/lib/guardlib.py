"""Shared plumbing for the guardrails hooks.

Reads the hook event from stdin, finds the project, loads `.claude/quality-guardrails.json`
over the defaults, and writes the documented replies. Every hook fails open and
loud: a problem prints one line to stderr and the call goes through.
"""
import copy
import fnmatch
import json
import os
import signal
import stat
import subprocess
import sys
import threading

SETTINGS_FILE = os.path.join(".claude", "quality-guardrails.json")
STATE_DIR = os.path.join(".claude", "quality-guardrails-state")
WORKFLOW_FLAG = os.path.join(".claude", "workflow-ok")
UNLOCK_VARIABLE = "GUARDRAILS_UNLOCK"

WRITE_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")

# Safe-everywhere defaults. A block that is almost never wrong is on. Anything
# that could interrupt normal work in an unknown project is off.
DEFAULTS = {
    "protected_branches": ["main", "master"],
    "secrets_guard": {
        "enabled": True,
        "scan_commands": True,
        "generic_assignments": True,
        "allow_paths": [],
        "extra_patterns": [],
    },
    "git_guard": {
        "enabled": True,
        "block_force_push": True,
        "block_no_verify": True,
        "secret_files": [
            ".env", ".env.*", ".envrc",
            "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
            "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519",
            "credentials.json", "service-account*.json", ".netrc", ".pypirc",
            "!*.example", "!*.sample", "!*.template", "!.env.dist", "!.env.defaults",
        ],
        "scan_staged_content": True,
        "max_file_mb": 10,
        "block_commits_on_protected": False,
    },
    "path_guard": {
        "enabled": True,
        "production_patterns": [
            ".env.production", ".env.production.*", ".env.prod", ".env.prod.*",
            "production.env", "prod.env", "*.production.env", "*.prod.env",
            "production.tfvars", "prod.tfvars", "*.production.tfvars", "*.prod.tfvars",
            "!*.example", "!*.sample", "!*.template",
        ],
        "protect_settings": True,
        "main_checkout_read_only": False,
    },
    "token_guard": {
        "enabled": False,
        "require_agent_model": True,
        "model_exempt_agents": [],
        "block_workflows": True,
        "slice_only_files": [],
        "flag_caps": {},
    },
    "quality_gate": {
        "enabled": False,
        "command": "",
        "timeout_seconds": 300,
    },
    "audit_log": {"enabled": False},
    "format_on_edit": {
        "enabled": False,
        "commands": [],
        "timeout_seconds": 30,
    },
    "session_context": {"enabled": True},
    "memory_nudge": {"enabled": True},
}

# Keys whose value is a free-form map, not a block of known keys.
_FREE_MAPS = ("flag_caps",)


def warn(hook, message):
    sys.stderr.write("guardrails/%s: %s\n" % (hook, message))


def read_event(hook):
    """The hook event as a dict. Unreadable input lets the call through."""
    try:
        event = json.load(sys.stdin)
    except Exception:
        warn(hook, "could not read the hook input as JSON. Nothing was checked.")
        sys.exit(0)
    if not isinstance(event, dict):
        warn(hook, "the hook input is not a JSON object. Nothing was checked.")
        sys.exit(0)
    return event


def tool_input(event):
    value = event.get("tool_input")
    return value if isinstance(value, dict) else {}


def session_dir(event):
    """Directory the session is working in."""
    cwd = event.get("cwd")
    if isinstance(cwd, str) and cwd and os.path.isdir(cwd):
        return cwd
    return os.getcwd()


def project_dir(event):
    """Project root: CLAUDE_PROJECT_DIR, else the git top level of the session directory, else that directory."""
    root = os.environ.get("CLAUDE_PROJECT_DIR")
    if root and os.path.isdir(root):
        return os.path.realpath(root)
    cwd = session_dir(event)
    top = git(["rev-parse", "--show-toplevel"], cwd)
    if top and top.strip():
        return os.path.realpath(top.strip())
    return os.path.realpath(cwd)


def plugin_dir():
    """Folder this plugin is installed in."""
    root = os.environ.get("CLAUDE_PLUGIN_ROOT")
    if root and os.path.isdir(root):
        return os.path.realpath(root)
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.realpath(os.path.join(here, os.pardir, os.pardir))


def _kind(value):
    if isinstance(value, bool):
        return "true or false"
    if isinstance(value, (int, float)):
        return "a number"
    if isinstance(value, str):
        return "a string"
    if isinstance(value, list):
        return "a list of strings"
    return "an object"


def _fits(default, value):
    if isinstance(default, bool):
        return isinstance(value, bool)
    if isinstance(default, (int, float)):
        return isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0
    if isinstance(default, str):
        return isinstance(value, str)
    if isinstance(default, list):
        return isinstance(value, list) and all(isinstance(item, str) for item in value)
    return isinstance(value, dict)


def _merge(base, override, prefix, problems):
    for key, value in override.items():
        name = prefix + key
        if key.startswith("_") or key.startswith("$"):
            continue
        if key not in base:
            problems.append("unknown key '%s' is ignored" % name)
            continue
        default = base[key]
        if key in _FREE_MAPS:
            good = isinstance(value, dict) and all(
                isinstance(cap, (int, float)) and not isinstance(cap, bool) for cap in value.values())
            if good:
                base[key] = value
            else:
                problems.append("'%s' must map a flag to a number, the default is kept" % name)
        elif isinstance(default, dict):
            if isinstance(value, dict):
                _merge(default, value, name + ".", problems)
            else:
                problems.append("'%s' must be an object, the defaults are kept" % name)
        elif _fits(default, value):
            base[key] = value
        else:
            problems.append("'%s' must be %s, the default is kept" % (name, _kind(default)))


def load_settings(root):
    """Return (settings, problems, found). No file means defaults. A broken file means defaults and a problem."""
    settings = copy.deepcopy(DEFAULTS)
    problems = []
    path = os.path.join(root, SETTINGS_FILE)
    if not os.path.exists(path):
        return settings, problems, False
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as error:
        problems.append("%s could not be read (%s). Defaults are in use." % (SETTINGS_FILE, error))
        return settings, problems, True
    if not isinstance(data, dict):
        problems.append("%s must hold a JSON object. Defaults are in use." % SETTINGS_FILE)
        return settings, problems, True
    _merge(settings, data, "", problems)
    return settings, problems, True


def start(hook):
    """Read the event and the settings. Returns (event, settings, root)."""
    event = read_event(hook)
    root = project_dir(event)
    settings, problems, _ = load_settings(root)
    for problem in problems:
        warn(hook, problem)
    return event, settings, root


def deny(message):
    """Refuse a PreToolUse call with the documented JSON reply."""
    reply = {"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": message,
    }}
    sys.stdout.write(json.dumps(reply) + "\n")
    sys.exit(0)


def run(hook, body):
    """Run a hook body. A crash prints one line and lets the call through."""
    try:
        body()
    except SystemExit:
        raise
    except Exception as error:
        warn(hook, "internal error (%s: %s). Nothing was blocked." % (type(error).__name__, error))
    sys.exit(0)


# The hooks run git in folders a proposed command names, before the user approves it. That
# folder's own config must not get to run a command: no fsmonitor, no pager, no ssh command,
# no external diff and no textconv driver.
_GIT_SAFE_CONFIG = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.pager=cat"]
_GIT_SAFE_ENV = {
    "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_PAGER": "cat", "PAGER": "cat", "GIT_SSH_COMMAND": "false", "GIT_ASKPASS": "false", "SSH_ASKPASS": "false",
}
_GIT_DRIVER_SUBCOMMANDS = frozenset(["diff", "log", "show"])
_GIT_VALUED_OPTIONS = frozenset(["-c", "-C", "--git-dir", "--work-tree", "--namespace", "--config-env"])


_filters_seen = {}


def _filter_overrides(cwd, prefix, full_env):
    """`-c` settings that switch off every clean, smudge and process filter the repository's config names.

    git runs a clean filter even for `git diff --name-only`. None when a filter name cannot be
    passed safely on the command line, so the caller skips the git call.
    """
    key = (cwd, tuple(prefix), tuple(full_env.get(name) for name in ("GIT_DIR", "GIT_WORK_TREE")))
    if key not in _filters_seen:
        command = ["git", "-C", cwd] + _GIT_SAFE_CONFIG + prefix + ["config", "--null", "--get-regexp", r"^filter\."]
        try:
            done = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, timeout=10, env=full_env)
            listing = done.stdout.decode("utf-8", "replace") if done.returncode == 0 else ""
        except (OSError, ValueError, subprocess.SubprocessError):
            listing = ""
        names = set()
        for entry in listing.split("\0"):
            name = entry.split("\n", 1)[0]
            names.add(name[len("filter."):name.rfind(".")] if name.count(".") >= 2 else "")
        names.discard("")
        overrides = []
        for name in sorted(names):
            if "=" in name or "\n" in name:
                overrides = None
                break
            for setting, value in (("clean", ""), ("smudge", ""), ("process", ""), ("required", "false")):
                overrides += ["-c", "filter.%s.%s=%s" % (name, setting, value)]
        _filters_seen[key] = overrides
    return _filters_seen[key]


def _hardened(args, cwd, full_env):
    """git arguments with the safe config in front, every filter off, and external diff and textconv off.

    None when the repository names a filter that cannot be switched off.
    """
    args = list(args)
    i = 0
    while i < len(args) and args[i].startswith("-"):
        i += 2 if args[i] in _GIT_VALUED_OPTIONS else 1
    filters = _filter_overrides(cwd, args[:i], full_env)
    if filters is None:
        return None
    if i < len(args) and args[i] in _GIT_DRIVER_SUBCOMMANDS:
        extra = [flag for flag in ("--no-ext-diff", "--no-textconv") if flag not in args]
        args[i + 1:i + 1] = extra
    return _GIT_SAFE_CONFIG + filters + args


def git(args, cwd, timeout=10, env=None, stdin=None, limit=None):
    """Output of a read-only git command, or None when git fails, is missing or is slow.

    Every call runs with the repository's command-running settings turned off (see _hardened).
    With a limit, at most that many bytes are read and the rest is dropped: the output is then a
    Truncated string. The timeout applies in both cases.
    """
    full_env = dict(os.environ)
    if env:
        full_env.update(env)
    full_env.update(_GIT_SAFE_ENV)
    hardened = _hardened(args, cwd, full_env)
    if hardened is None:
        return None
    command = ["git", "-C", cwd] + hardened
    try:
        if limit is None:
            done = subprocess.run(
                command, input=stdin.encode("utf-8") if stdin is not None else None,
                stdin=subprocess.DEVNULL if stdin is None else None, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, timeout=timeout, env=full_env)
            if done.returncode != 0:
                return None
            return done.stdout.decode("utf-8", "replace")
        # Its own process group, so a timeout or a cut stops git and anything it started.
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                 stderr=subprocess.DEVNULL, env=full_env, start_new_session=True)
        expired = []

        def expire():
            expired.append(True)
            _stop(child)

        timer = threading.Timer(timeout, expire)
        timer.daemon = True
        timer.start()
        cut = False
        try:
            data = child.stdout.read(limit)
            cut = bool(child.stdout.read(1))
        finally:
            timer.cancel()
            if cut:
                _stop(child)
            child.stdout.close()
            child.wait()
        if expired or (child.returncode != 0 and not cut):
            return None
        text = data.decode("utf-8", "replace")
        return Truncated(text) if cut else text
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


class Truncated(str):
    """Output of a git call that reached its byte limit: the rest was dropped."""


def _stop(child):
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except (OSError, AttributeError):
        try:
            child.kill()
        except OSError:
            pass


def posix(path):
    return path.replace(os.sep, "/")


def relative(path, root):
    """Path relative to root with forward slashes, or the absolute path when it lies outside."""
    path = os.path.normpath(path)
    try:
        rel = os.path.relpath(path, root)
    except ValueError:
        return posix(path)
    if rel == os.pardir or rel.startswith(os.pardir + os.sep):
        return posix(path)
    return posix(rel)


def glob_match(path, patterns, fold=False):
    """First pattern that matches the path, its file name or any trailing part of it. `*` crosses folders."""
    path = posix(path)
    name = path.rsplit("/", 1)[-1]
    if fold:
        path, name = path.lower(), name.lower()
    for pattern in patterns:
        probe = pattern.lower() if fold else pattern
        probe = probe.strip("/") if probe.strip("/") else probe
        if (fnmatch.fnmatchcase(path, probe) or fnmatch.fnmatchcase(name, probe)
                or fnmatch.fnmatchcase(path, "*/" + probe)):
            return pattern
    return None


def listed(path, patterns, fold=True):
    """Match against a list where `!pattern` entries are exceptions. Returns the matching pattern or None."""
    blocks = [p for p in patterns if not p.startswith("!")]
    passes = [p[1:] for p in patterns if p.startswith("!")]
    if glob_match(path, passes, fold):
        return None
    return glob_match(path, blocks, fold)


_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_NONBLOCK = getattr(os, "O_NONBLOCK", 0)


def state_path(root, name):
    """Path of a state file under the project's `.claude/quality-guardrails-state/`, which ignores itself in git.

    A repository can commit a symlink in that place, so neither folder may be one: OSError when
    `.claude` or the state folder is a symlink or not a folder.
    """
    real_root = os.path.realpath(root)
    folder = real_root
    for part in STATE_DIR.split(os.sep):
        folder = os.path.join(folder, part)
        try:
            os.mkdir(folder)
        except FileExistsError:
            pass
        if not stat.S_ISDIR(os.lstat(folder).st_mode):
            raise OSError("%s is a symlink or not a folder, so no state is written there"
                          % relative(folder, real_root))
    try:
        write_new(os.path.join(folder, ".gitignore"), "*\n")
    except FileExistsError:
        pass
    return os.path.join(folder, name)


def _regular(fd, path):
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise OSError("%s is not a regular file" % os.path.basename(path))
    return fd


def write_new(path, text):
    """Create a file that must not exist yet. FileExistsError when anything, a symlink included, is there."""
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(text)


def append_state(path, text):
    """Append to a state file, creating it if needed. OSError when it is a symlink or not a regular file."""
    fd = _regular(os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | _NOFOLLOW | _NONBLOCK, 0o600), path)
    with os.fdopen(fd, "a", encoding="utf-8") as handle:
        handle.write(text)


def replace_state(path, text):
    """Write a state file whole: a new file beside it, renamed over it, so a symlink there is replaced, not followed."""
    temporary = "%s.%d.%s.tmp" % (path, os.getpid(), os.urandom(4).hex())
    write_new(temporary, text)
    try:
        os.replace(temporary, path)
    except OSError:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise


def read_state(path):
    """Text of a state file, or None when it is missing, a symlink or not a regular file."""
    try:
        fd = _regular(os.open(path, os.O_RDONLY | _NOFOLLOW | _NONBLOCK), path)
    except OSError:
        return None
    with os.fdopen(fd, encoding="utf-8", errors="replace") as handle:
        return handle.read()
