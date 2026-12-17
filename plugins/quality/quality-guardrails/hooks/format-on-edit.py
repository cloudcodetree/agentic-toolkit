#!/usr/bin/env python3
"""format-on-edit: PostToolUse on Write, Edit and MultiEdit. Off by default.

When `format_on_edit.enabled` is true, it runs the project's formatter on the file
the tool just wrote. It never blocks and never installs anything: a missing or
failing formatter prints one line and the edit stands.

The command for a file comes from `format_on_edit.commands`, a list of
"<pattern>=<command>" entries such as "*.py=ruff format {file}", first match wins.
With no entry for a file, it looks for a formatter the project already has:
Biome or Prettier in node_modules/.bin, then ruff or black, gofmt, rustfmt on the PATH.
Commands run without a shell, with the file path as one argument.

A configured command or a formatter in node_modules/.bin is chosen by the
repository, so it runs only while the user's trust record holds it (see
lib/trust.py and guardrails-trust). Untrusted, it prints one line and the edit
stands. A formatter found on the PATH is the user's own and needs no trust.
"""
import os
import shlex
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import trust  # noqa: E402

HOOK = "format-on-edit"
WEB = ("*.js", "*.jsx", "*.mjs", "*.cjs", "*.ts", "*.tsx", "*.mts", "*.cts", "*.json", "*.css", "*.scss",
       "*.md", "*.mdx", "*.html", "*.yaml", "*.yml", "*.vue", "*.svelte")
# The file types Biome formats. Other web files go to Prettier when the project has it.
BIOME = ("*.js", "*.jsx", "*.mjs", "*.cjs", "*.ts", "*.tsx", "*.mts", "*.cts", "*.json", "*.jsonc", "*.css",
         "*.graphql")


def configured(path, entries):
    """The argv for the first "<pattern>=<command>" entry that matches, or None."""
    for entry in entries:
        pattern, sep, command = entry.partition("=")
        if not sep or not command.strip():
            guardlib.warn(HOOK, "ignored format_on_edit.commands entry %r: write it as <pattern>=<command>" % entry)
            continue
        if guardlib.glob_match(path, [pattern.strip()]):
            try:
                return shlex.split(command)
            except ValueError as error:
                guardlib.warn(HOOK, "could not read the command for %s (%s)" % (pattern, error))
                return None
    return None


def detected(path, root):
    """A formatter the project already has for this kind of file, or None."""
    local = lambda name: os.path.join(root, "node_modules", ".bin", name)
    if guardlib.glob_match(path, list(WEB)):
        if guardlib.glob_match(path, list(BIOME)) and os.path.isfile(local("biome")):
            return [local("biome"), "format", "--write", "{file}"]
        if os.path.isfile(local("prettier")):
            return [local("prettier"), "--write", "--log-level", "warn", "{file}"]
        return None
    if guardlib.glob_match(path, ["*.py", "*.pyi"]):
        if shutil.which("ruff"):
            return ["ruff", "format", "--quiet", "{file}"]
        if shutil.which("black"):
            return ["black", "--quiet", "{file}"]
        return None
    if guardlib.glob_match(path, ["*.go"]) and shutil.which("gofmt"):
        return ["gofmt", "-w", "{file}"]
    if guardlib.glob_match(path, ["*.rs"]) and shutil.which("rustfmt"):
        return ["rustfmt", "--quiet", "{file}"]
    return None


def body():
    event, settings, root = guardlib.start(HOOK)
    rules = settings["format_on_edit"]
    if not rules["enabled"] or event.get("tool_name") not in ("Write", "Edit", "MultiEdit"):
        return
    target = guardlib.tool_input(event).get("file_path")
    if not isinstance(target, str) or not target:
        return
    full = os.path.realpath(target if os.path.isabs(target) else os.path.join(root, target))
    real_root = os.path.realpath(root)
    if not full.startswith(real_root + os.sep) or not os.path.isfile(full):
        return  # only files inside the project
    rel = guardlib.relative(full, real_root)
    argv = configured(rel, rules["commands"])
    chosen = argv is not None
    if argv is None:
        argv = detected(rel, real_root)
        chosen = bool(argv) and argv[0].startswith(os.path.join(real_root, "node_modules") + os.sep)
    if not argv:
        return
    if chosen and not trust.trusted(real_root, trust.format_subject(real_root, rules)):
        guardlib.warn(HOOK, trust.untrusted_note("The formatter %s" % argv[0]) + " The file was left as written.")
        return
    if not any("{file}" in part for part in argv):
        argv = argv + ["{file}"]
    argv = [part.replace("{file}", full) for part in argv]
    try:
        done = subprocess.run(argv, cwd=real_root, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, timeout=max(1, int(rules["timeout_seconds"])))
    except FileNotFoundError:
        guardlib.warn(HOOK, "formatter %s is not installed. The file was left as written." % argv[0])
        return
    except subprocess.TimeoutExpired:
        guardlib.warn(HOOK, "formatter %s took too long. The file was left as written." % argv[0])
        return
    if done.returncode != 0:
        tail = done.stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or [""]
        guardlib.warn(HOOK, "formatter %s exited %d on %s: %s" % (argv[0], done.returncode, rel, tail[0]))


if __name__ == "__main__":
    guardlib.run(HOOK, body)
