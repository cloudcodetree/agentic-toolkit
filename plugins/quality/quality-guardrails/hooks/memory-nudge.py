#!/usr/bin/env python3
"""memory-nudge: PostToolUse on Write, Edit and MultiEdit.

After a session writes one of its own memory notes (a file under
`.claude/projects/<project>/memory/`, the index MEMORY.md aside), it reminds the
session that a rule useful to everyone belongs in the repository. It never
undoes the write: exit code 2 on PostToolUse shows the reminder to the model
after the tool has run. Setting: `memory_nudge.enabled` in `.claude/quality-guardrails.json`.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402

HOOK = "memory-nudge"

REMINDER = (
    "guardrails/memory-nudge: a reminder, not an error. The memory note is saved.\n"
    "If the note holds a rule or a lesson that would help anyone who works in this repository, it belongs "
    "in the repository, where every developer and every session gets it: CLAUDE.md or a file under "
    ".claude/rules/. A fact that names one person's devices, accounts or private paths goes in an untracked "
    "local file such as CLAUDE.local.md. Keep memory for what is about the person or about this session's "
    "own state. If the note holds a repository rule, move it now and take it out of the note.\n")


def is_memory_note(path):
    path = path.replace("\\", "/")
    name = path.rsplit("/", 1)[-1]
    return ("/.claude/projects/" in path and "/memory/" in path and name.endswith(".md")
            and name != "MEMORY.md")


def body():
    event, settings, _ = guardlib.start(HOOK)
    if not settings["memory_nudge"]["enabled"]:
        return
    if event.get("tool_name") not in ("Write", "Edit", "MultiEdit"):
        return
    path = guardlib.tool_input(event).get("file_path")
    if isinstance(path, str) and is_memory_note(path):
        sys.stderr.write(REMINDER)
        sys.exit(2)


if __name__ == "__main__":
    guardlib.run(HOOK, body)
