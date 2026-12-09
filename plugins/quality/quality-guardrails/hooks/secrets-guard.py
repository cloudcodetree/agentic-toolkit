#!/usr/bin/env python3
"""secrets-guard: PreToolUse on Write, Edit, MultiEdit, NotebookEdit and Bash.

Refuses a write, an edit or a shell command that holds a secret-shaped string:
a private key block, a cloud or API key format, a database URL with a password,
or a secret-named setting given a long generated value. Placeholders and variable
references pass. Settings: `secrets_guard` in `.claude/quality-guardrails.json`.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import secretscan  # noqa: E402

HOOK = "secrets-guard"

# Parts of a tool call that are not new text: where it goes, and the text being replaced.
_NOT_NEW_TEXT = frozenset(["file_path", "notebook_path", "old_string", "cell_id", "cell_type",
                           "edit_mode", "replace_all"])


def new_text(value):
    """Every string a writing tool would put in the file."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            if key not in _NOT_NEW_TEXT:
                for text in new_text(item):
                    yield text
    elif isinstance(value, list):
        for item in value:
            for text in new_text(item):
                yield text


def describe(hits, where):
    return "; ".join("%s, line %d of %s" % (label, line, where) for label, line in hits)


def body():
    event, settings, root = guardlib.start(HOOK)
    rules = settings["secrets_guard"]
    if not rules["enabled"]:
        return
    tool = event.get("tool_name")
    data = guardlib.tool_input(event)
    extra, problems = secretscan.compile_extra(rules["extra_patterns"])
    for problem in problems:
        guardlib.warn(HOOK, problem)

    if tool == "Bash":
        command = data.get("command")
        if not rules["scan_commands"] or not isinstance(command, str):
            return
        hits = secretscan.find(command, rules["generic_assignments"], extra)
        if hits:
            guardlib.deny(
                "secrets-guard blocked this command: it holds a secret-shaped string (%s). "
                "A secret typed into a command is saved in the session transcript and the shell history, and a "
                "redirect, a commit message or a config setter writes it to a file. "
                "Refer to it through an environment variable instead, such as \"$NAME\", or ask the user to run "
                "the command. If the value is a made-up test fixture, write it with the Write tool to a path "
                "listed in secrets_guard.allow_paths." % describe(hits, "the command"))
        return

    if tool not in guardlib.WRITE_TOOLS:
        return
    path = data.get("file_path") or data.get("notebook_path") or ""
    if not isinstance(path, str):
        path = ""
    if path and rules["allow_paths"]:
        full = os.path.join(guardlib.session_dir(event), path)
        if guardlib.glob_match(guardlib.relative(full, root), rules["allow_paths"]):
            return
    hits = secretscan.find("\n".join(new_text(data)), rules["generic_assignments"], extra)
    if hits:
        guardlib.deny(
            "secrets-guard blocked this %s of %s: the new text holds a secret-shaped string (%s). "
            "A secret written to a file ends up in git history, backups and logs. "
            "Write a placeholder or a variable reference instead, such as ${NAME}, and let the user put the "
            "real value in an untracked file or a secret manager. If this is a made-up test fixture, the "
            "project can list the path in secrets_guard.allow_paths in .claude/quality-guardrails.json."
            % (tool, path or "a file", describe(hits, "the new text")))


if __name__ == "__main__":
    guardlib.run(HOOK, body)
