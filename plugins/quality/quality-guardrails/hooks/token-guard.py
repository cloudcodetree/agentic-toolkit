#!/usr/bin/env python3
"""token-guard: PreToolUse on Agent, Task, Workflow, Read and Bash. Off by default.

When `token_guard.enabled` is true it refuses:
- a subagent call that names no model, so it would run on the session's model
- a multi-agent workflow, unless the flag file `.claude/workflow-ok` exists
- a whole-file read of a file the project lists as slice-only
- a shell command whose numeric flag is over the project's cap for that flag
Settings: `token_guard` in `.claude/quality-guardrails.json`.
"""
import fnmatch
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import shellparse  # noqa: E402

HOOK = "token-guard"


def over_cap(parsed, caps):
    """First (flag, value, cap) where a command passes a number over the cap for that flag."""
    for command in parsed.commands:
        argv = command.argv
        for index, word in enumerate(argv):
            flag, joined, value = word.partition("=")
            if flag not in caps:
                continue
            if not joined:
                value = argv[index + 1] if index + 1 < len(argv) else ""
            if re.match(r"^\d+$", value) and int(value) > caps[flag]:
                return flag, int(value), caps[flag]
    return None


def body():
    event, settings, root = guardlib.start(HOOK)
    rules = settings["token_guard"]
    if not rules["enabled"]:
        return
    tool = event.get("tool_name")
    data = guardlib.tool_input(event)

    if tool in ("Agent", "Task"):
        kind = data.get("subagent_type") if isinstance(data.get("subagent_type"), str) else ""
        exempt = any(fnmatch.fnmatchcase(kind, pattern) for pattern in rules["model_exempt_agents"])
        named = data.get("model") not in (None, "", "inherit")      # `inherit` is the session's model again
        if rules["require_agent_model"] and not named and not exempt:
            guardlib.deny(
                "token-guard blocked this subagent call: it names no model, so it would run on the session's "
                "model, which is usually the most expensive one. Pass `model`: haiku for lookups and searches, "
                "sonnet for most work, opus only for architecture and judgement calls. An agent that pins its "
                "own model can be listed in token_guard.model_exempt_agents in .claude/quality-guardrails.json.")

    elif tool == "Workflow":
        if rules["block_workflows"] and not os.path.exists(os.path.join(root, guardlib.WORKFLOW_FLAG)):
            guardlib.deny(
                "token-guard blocked this workflow: multi-agent workflows are off in this project, because one "
                "run can cost as much as many sessions. Use one subagent instead. Only if the user asked for a "
                "workflow in their own words: create the empty file %s, keep the workflow small, and delete "
                "the file when it ends." % guardlib.posix(guardlib.WORKFLOW_FLAG))

    elif tool == "Read":
        path = data.get("file_path")
        if not isinstance(path, str) or not rules["slice_only_files"]:
            return
        sliced = any(data.get(key) not in (None, "", 0) for key in ("offset", "limit", "pages"))
        full = os.path.join(guardlib.session_dir(event), path)
        if not sliced and guardlib.glob_match(guardlib.relative(full, root), rules["slice_only_files"], fold=True):
            guardlib.deny(
                "token-guard blocked a whole-file read of '%s': the project lists it as read by slice only, "
                "because it is large and most of it is rarely needed. Pass `offset` and `limit` to read the "
                "part you need, or search it with Grep first." % os.path.basename(path))

    elif tool == "Bash":
        command = data.get("command")
        if not isinstance(command, str) or not rules["flag_caps"]:
            return
        parsed = shellparse.parse(command)
        if parsed.unreadable:
            guardlib.deny(
                "token-guard blocked this command: %s, so the guard cannot read its flags. Run the inner "
                "command directly, and pass long text in a file instead of on the command line."
                % parsed.unreadable)
        found = over_cap(parsed, rules["flag_caps"])
        if found:
            guardlib.deny(
                "token-guard blocked this command: %s %d is over the project's cap of %s for that flag, and a "
                "run that large can cost real money or time. Run a smaller batch first. If the full run is "
                "needed, ask the user to run it. Caps are set in token_guard.flag_caps in "
                ".claude/quality-guardrails.json." % (found[0], found[1], found[2]))


if __name__ == "__main__":
    guardlib.run(HOOK, body)
