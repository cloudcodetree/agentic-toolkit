#!/usr/bin/env python3
"""audit-log: PostToolUse on every tool. Off by default.

When `audit_log.enabled` is true it appends one JSON line per tool call to
`.claude/quality-guardrails-state/audit.jsonl` in the project: time, session, tool and
target (the file, command, URL or pattern). The folder ignores itself in git.
Secret-shaped strings are replaced before the line is written, and the file
rolls over to `audit.jsonl.1` at 5 MB. The log is never written through a symlink.
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import secretscan  # noqa: E402

HOOK = "audit-log"
MAX_TARGET = 500
MAX_BYTES = 5 * 1024 * 1024
_TARGET_KEYS = ("file_path", "notebook_path", "command", "url", "pattern", "query", "subagent_type",
                "skill", "description")


def body():
    event, settings, root = guardlib.start(HOOK)
    if not settings["audit_log"]["enabled"]:
        return
    tool = event.get("tool_name")
    if not isinstance(tool, str) or not tool:
        return
    data = guardlib.tool_input(event)
    target = ""
    for key in _TARGET_KEYS:
        if isinstance(data.get(key), str) and data[key]:
            target = data[key]
            break
    target = secretscan.redact(target)
    if len(target) > MAX_TARGET:
        target = target[:MAX_TARGET] + " [cut]"
    session = event.get("session_id")
    record = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "session": session if isinstance(session, str) else "",
        "tool": tool,
        "target": target,
    }
    try:
        path = guardlib.state_path(root, "audit.jsonl")
        try:
            if os.lstat(path).st_size > MAX_BYTES:
                os.replace(path, path + ".1")
        except OSError:
            pass
        guardlib.append_state(path, json.dumps(record) + "\n")
    except OSError as error:
        guardlib.warn(HOOK, "the audit line was not written: %s" % error)


if __name__ == "__main__":
    guardlib.run(HOOK, body)
