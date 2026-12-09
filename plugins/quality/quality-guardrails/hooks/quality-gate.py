#!/usr/bin/env python3
"""quality-gate: Stop hook. Off by default.

When `quality_gate.enabled` is true it runs the project's tests before the session
stops and sends a failure back so the work continues. It blocks once per turn,
and skips the run when nothing changed since the last pass.

The test command comes from `quality_gate.command`. When that is empty the gate
looks at the project root: package.json with a `test` script, pyproject.toml or
pytest.ini, Cargo.toml, go.mod. With nothing to go on it prints one line and
lets the stop through.
"""
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402

HOOK = "quality-gate"
MAX_SECONDS = 840       # stays under the hook timeout in hooks.json
TAIL_LINES = 40


def exists(root, name):
    return os.path.exists(os.path.join(root, name))


def detect(root):
    """The project's test command, read from its manifest files. None when there is nothing to go on."""
    if exists(root, "package.json"):
        try:
            with open(os.path.join(root, "package.json"), encoding="utf-8") as handle:
                scripts = json.load(handle).get("scripts")
        except (OSError, ValueError, AttributeError):
            scripts = None
        test = scripts.get("test") if isinstance(scripts, dict) else None
        if isinstance(test, str) and test.strip() and "no test specified" not in test:
            for lock, runner in (("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("bun.lock", "bun"),
                                 ("bun.lockb", "bun")):
                if exists(root, lock):
                    return runner + " test"
            return "npm test --silent"
    if exists(root, "pyproject.toml") or exists(root, "pytest.ini"):
        if exists(root, "uv.lock"):
            return "uv run pytest -q"
        if exists(root, "poetry.lock"):
            return "poetry run pytest -q"
        return "python3 -m pytest -q"
    if exists(root, "Cargo.toml"):
        return "cargo test"
    if exists(root, "go.mod"):
        return "go test ./..."
    return None


def fingerprint(root):
    """A digest of the commit and every uncommitted file. None outside a git repository."""
    status = guardlib.git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root, timeout=20)
    if status is None:
        return None
    digest = hashlib.sha256()
    digest.update((guardlib.git(["rev-parse", "HEAD"], root) or "no commit").encode("utf-8"))
    digest.update(status.encode("utf-8"))
    for entry in status.split("\0"):
        for path in (entry[3:], entry):
            try:
                info = os.stat(os.path.join(root, path))
            except (OSError, ValueError):
                continue
            digest.update(("%s %d %d" % (path, info.st_size, info.st_mtime_ns)).encode("utf-8"))
            break
    return digest.hexdigest()


def read_state(path):
    try:
        with open(path, encoding="utf-8") as handle:
            state = json.load(handle)
    except (OSError, ValueError):
        return {}
    return state if isinstance(state, dict) else {}


def run_tests(command, root, seconds):
    """Run the test command in its own process group. Returns (exit code or None on timeout, output)."""
    env = dict(os.environ)
    env.setdefault("CI", "1")       # keeps watch-mode runners from waiting for a key press
    child = subprocess.Popen(command, shell=True, cwd=root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, env=env, start_new_session=True)
    try:
        output, _ = child.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except OSError:
            child.kill()
        child.communicate()
        return None, ""
    return child.returncode, output.decode("utf-8", "replace")


def body():
    event, settings, root = guardlib.start(HOOK)
    rules = settings["quality_gate"]
    if not rules["enabled"]:
        return
    if event.get("stop_hook_active"):
        return      # already sent back once this turn: never loop
    command = rules["command"].strip() or detect(root)
    if not command:
        guardlib.warn(HOOK, "no test command found. Set quality_gate.command in .claude/quality-guardrails.json. "
                            "The stop was let through.")
        return
    runner = command.split()[0]
    if not rules["command"].strip() and shutil.which(runner) is None:
        guardlib.warn(HOOK, "'%s' is not installed, so the tests did not run. The stop was let through." % runner)
        return

    mark = fingerprint(root)
    state_file = guardlib.state_path(root, "quality-gate.json")
    if mark and read_state(state_file).get("passed") == mark:
        return      # nothing changed since the last pass

    seconds = int(min(max(rules["timeout_seconds"], 1), MAX_SECONDS))
    code, output = run_tests(command, root, seconds)
    if code is None:
        guardlib.warn(HOOK, "`%s` did not finish in %d seconds. The stop was let through." % (command, seconds))
        return
    if code in (126, 127) or "No module named pytest" in output:
        guardlib.warn(HOOK, "`%s` could not start (exit %d). The stop was let through." % (command, code))
        return
    if code == 0 or (code == 5 and "pytest" in command):     # pytest exits 5 when it collects no tests
        if mark:
            with open(state_file, "w", encoding="utf-8") as handle:
                json.dump({"passed": mark}, handle)
        return

    tail = "\n".join(output.rstrip().split("\n")[-TAIL_LINES:])
    sys.stderr.write(
        "quality-gate: the project's tests fail, so the work is not finished.\n"
        "Command: %s (exit %d)\n"
        "Last lines of its output:\n%s\n"
        "Fix the failures, then finish. If a failure does not come from this session's changes, say so to "
        "the user and stop. The gate sends the work back once per turn.\n" % (command, code, tail))
    sys.exit(2)


if __name__ == "__main__":
    guardlib.run(HOOK, body)
