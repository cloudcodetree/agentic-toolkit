"""Trust records for the commands a project's settings ask the hooks to run.

The settings file sits in the repository, so a cloned project can turn on quality-gate
or format-on-edit and pick what they run. Those hooks run a repo-chosen command only
while the user's trust record holds a hash of it for this project. guardrails-trust
shows what would run and writes the record. Anything else is skipped with one line.

What is bound, per setting:
- quality_gate: the test command that would run (configured or detected) and the
  `test` script of package.json.
- format_on_edit: the `commands` list, and the real path and sha256 of each formatter
  in node_modules/.bin that the hook would use. Formatters found on the PATH are the
  user's own and need no trust.
Not bound: test code and scripts those commands load. A trusted command runs the
project's current code, as running it by hand would.

Record: ~/.claude/quality-guardrails.trust.json, { "<real project path>": { "<setting>": "<sha256>" } }.
A linked git worktree also takes its main checkout's entry: the same hash trusts it there too.
The hash is the sha256 of compact JSON of the subject, with every character outside ASCII
written as a lowercase \\uXXXX escape. A command with a character outside printable ASCII
is never trusted, since it can hide what runs.

Run as a script, it prints the plan guardrails-trust shows: python3 trust.py <folder>.
"""
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import guardlib  # noqa: E402

RECORD_NAME = "quality-guardrails.trust.json"
TRUST_COMMAND = "guardrails-trust"
LOCAL_FORMATTERS = ("biome", "prettier")


def record_path():
    return os.path.join(os.path.expanduser("~"), ".claude", RECORD_NAME)


def printable(text):
    return all(" " <= char <= "~" for char in text)


def _exists(root, name):
    return os.path.exists(os.path.join(root, name))


def package_test(root):
    """The `test` script of package.json at the root, or None."""
    try:
        with open(os.path.join(root, "package.json"), encoding="utf-8") as handle:
            scripts = json.load(handle).get("scripts")
    except (OSError, ValueError, AttributeError):
        return None
    test = scripts.get("test") if isinstance(scripts, dict) else None
    return test if isinstance(test, str) else None


def detect_tests(root):
    """The project's test command, read from its manifest files. None when there is nothing to go on."""
    if _exists(root, "package.json"):
        test = package_test(root)
        if test and test.strip() and "no test specified" not in test:
            for lock, runner in (("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("bun.lock", "bun"),
                                 ("bun.lockb", "bun")):
                if _exists(root, lock):
                    return runner + " test"
            return "npm test --silent"
    if _exists(root, "pyproject.toml") or _exists(root, "pytest.ini"):
        if _exists(root, "uv.lock"):
            return "uv run pytest -q"
        if _exists(root, "poetry.lock"):
            return "poetry run pytest -q"
        return "python3 -m pytest -q"
    if _exists(root, "Cargo.toml"):
        return "cargo test"
    if _exists(root, "go.mod"):
        return "go test ./..."
    return None


def gate_command(root, rules):
    return rules["command"].strip() or detect_tests(root)


def local_formatter(root, name):
    """node_modules/.bin/<name> in the project, as [name, real path, sha256], or None when there is none.

    A file that is there but cannot be read gets None for its sha256, which no record can trust:
    the hook may still be able to run it.
    """
    path = os.path.join(root, "node_modules", ".bin", name)
    if not os.path.isfile(path):
        return None
    real = os.path.realpath(path)
    digest = hashlib.sha256()
    try:
        with open(real, "rb") as handle:
            for block in iter(lambda: handle.read(1 << 16), b""):
                digest.update(block)
    except OSError:
        return [name, real, None]
    return [name, real, digest.hexdigest()]


def gate_subject(root, rules):
    command = gate_command(root, rules)
    return ["quality_gate", command, package_test(root)] if command else None


def format_subject(root, rules):
    found = [entry for entry in (local_formatter(root, name) for name in LOCAL_FORMATTERS) if entry]
    return ["format_on_edit", list(rules["commands"]), found]


def refusal(subject):
    """Why this subject can never be trusted, or None when it can."""
    if subject[0] == "quality_gate":
        texts = [subject[1]] + ([subject[2]] if subject[2] is not None else [])
    else:
        texts = subject[1]
        if any(sha is None for _, _, sha in subject[2]):
            return "a formatter in node_modules/.bin cannot be read, so what it runs cannot be bound"
    if not all(printable(text) for text in texts):
        return "a command holds a character outside printable ASCII, which can hide what runs"
    return None


def usable(subject):
    return refusal(subject) is None


def digest(subject):
    text = json.dumps(subject, separators=(",", ":"), ensure_ascii=True).replace("\x7f", "\\u007f")
    return hashlib.sha256(text.encode("ascii")).hexdigest()


def _record():
    """The user's trust record, read without following a symlink. {} when it is missing or unusable."""
    try:
        data = json.loads(guardlib.read_state(record_path()) or "{}")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _read_line(path):
    with open(path, encoding="utf-8") as handle:
        return handle.readline().strip()


def main_checkout(root):
    """The main checkout of the linked git worktree at root, or None when root is not one.

    Read from the files git writes, not by running git. The worktree's .git file names a folder
    under the main checkout's .git/worktrees/, and that folder's gitdir file must name the
    worktree's .git back. A .git file alone, such as a download can carry, links to nothing.
    """
    link = os.path.join(root, ".git")
    if os.path.islink(link) or not os.path.isfile(link):
        return None
    try:
        first = _read_line(link)
        if not first.startswith("gitdir: "):
            return None
        gitdir = os.path.realpath(os.path.join(root, first[len("gitdir: "):]))
        back = _read_line(os.path.join(gitdir, "gitdir"))
        common = os.path.realpath(os.path.join(gitdir, _read_line(os.path.join(gitdir, "commondir"))))
    except (OSError, UnicodeDecodeError):
        return None
    if os.path.realpath(os.path.join(gitdir, back)) != os.path.realpath(link):
        return None
    if os.path.basename(common) != ".git" or os.path.dirname(gitdir) != os.path.join(common, "worktrees"):
        return None
    return os.path.dirname(common)


def state(root, subject):
    """'trusted', 'changed', 'untrusted' or 'refused' for this subject in this project.

    A linked worktree also takes the main checkout's trust for the same subject, so a command
    trusted once in the main checkout runs in each worktree whose settings ask for the same thing.
    """
    if not usable(subject):
        return "refused"
    record = _record()
    want = digest(subject)
    status = "untrusted"
    for place in (root, main_checkout(root)):
        entry = record.get(os.path.realpath(place)) if place else None
        known = entry.get(subject[0]) if isinstance(entry, dict) else None
        if known == want:
            return "trusted"
        if isinstance(known, str):
            status = "changed"
    return status


def trusted(root, subject):
    return state(root, subject) == "trusted"


def untrusted_note(what):
    path = os.path.join(guardlib.plugin_dir(), "bin", TRUST_COMMAND)
    return ("%s is not trusted for this project, so it did not run. The project's settings chose it. To review "
            "it, run %s in the project. To trust it, the user runs %s --yes in their own terminal. The command is "
            "%s." % (what, TRUST_COMMAND, TRUST_COMMAND, path))


def plan(folder):
    """What guardrails-trust shows and records for the project that holds this folder."""
    root = guardlib.project_dir({"cwd": folder})
    settings, problems, found = guardlib.load_settings(root)
    items = []
    gate = settings["quality_gate"]
    if gate["enabled"]:
        subject = gate_subject(root, gate)
        if subject:
            lines = ["runs through the shell before each stop: %s" % json.dumps(subject[1])]
            if subject[2] is not None:
                lines.append("package.json test script: %s" % json.dumps(subject[2]))
            items.append((subject, lines))
    fmt = settings["format_on_edit"]
    if fmt["enabled"]:
        subject = format_subject(root, fmt)
        if subject[1] or subject[2]:
            lines = ["command: %s" % json.dumps(entry) for entry in subject[1]]
            lines += ["project formatter %s: %s %s" % (name, json.dumps(real),
                                                       "sha256 %s" % sha if sha else "cannot be read")
                      for name, real, sha in subject[2]]
            items.append((subject, lines))
    out = []
    for subject, lines in items:
        status = state(root, subject)
        out.append({"key": subject[0], "state": status, "lines": lines, "reason": refusal(subject),
                    "hash": digest(subject) if status != "refused" else None})
    return {"project": os.path.realpath(root), "record": record_path(), "settings": found,
            "problems": problems, "items": out}


if __name__ == "__main__":
    print(json.dumps(plan(sys.argv[1] if len(sys.argv) > 1 else os.getcwd())))
