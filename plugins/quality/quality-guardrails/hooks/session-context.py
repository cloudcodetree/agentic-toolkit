#!/usr/bin/env python3
"""session-context: SessionStart hook.

Prints, into the session's context, the state the session starts in: the branch
and whether it is protected, the count of uncommitted files, one line per guard
saying whether it is on, any problem with the settings file, and a note when the
project's rule files changed upstream since this branch's base. It reads only
what git already has locally and never uses the network.
Setting: `session_context.enabled` in `.claude/quality-guardrails.json`.
"""
import fnmatch
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import trust  # noqa: E402

HOOK = "session-context"
RULE_PATHS = ["CLAUDE.md", "AGENTS.md", ".claude"]
SHOWN_FILES = 6


def say(line):
    sys.stdout.write("[guardrails] %s\n" % line)


def switch(on):
    return "on" if on else "off"


def git_state(cwd, protected):
    branch = guardlib.git(["symbolic-ref", "--quiet", "--short", "HEAD"], cwd)
    status = guardlib.git(["status", "--porcelain"], cwd)
    if status is None:
        return "branch: none (not a git repository)", None
    count = len([line for line in status.split("\n") if line.strip()])
    name = branch.strip()[:80] if branch and branch.strip() else None
    if name is None:
        label = "detached HEAD"
    elif any(fnmatch.fnmatchcase(name, pattern) for pattern in protected):
        label = "%s (protected)" % name
    else:
        label = name
    return "branch: %s | uncommitted files: %d" % (label, count), name


def rules_drift(cwd, protected):
    """Rule files that changed on the remote's protected branch since this branch left it, from refs already fetched."""
    for name in protected:
        if any(char in name for char in "*?["):
            continue
        remote = guardlib.git(["rev-parse", "--quiet", "--verify", "refs/remotes/origin/%s" % name], cwd)
        if not remote:
            continue
        base = guardlib.git(["merge-base", "HEAD", remote.strip()], cwd)
        if not base or base.strip() == remote.strip():
            return None
        changed = guardlib.git(["diff", "--name-only", base.strip(), remote.strip(), "--"] + RULE_PATHS, cwd)
        files = [line for line in (changed or "").split("\n") if line.strip()]
        if not files:
            return None
        shown = ", ".join(files[:SHOWN_FILES])
        if len(files) > SHOWN_FILES:
            shown += " and %d more" % (len(files) - SHOWN_FILES)
        return ("rule files changed on origin/%s since this branch's base: %s. This session read the older "
                "copies. Between commits, take them in: git rebase origin/%s." % (name, shown, name))
    return None


def body():
    event = guardlib.read_event(HOOK)
    root = guardlib.project_dir(event)
    cwd = guardlib.session_dir(event)
    settings, problems, found = guardlib.load_settings(root)
    if not settings["session_context"]["enabled"]:
        return
    protected = settings["protected_branches"]

    line, _ = git_state(cwd, protected)
    say(line)
    say("settings: %s" % (guardlib.posix(guardlib.SETTINGS_FILE) if found
                          else "defaults (no %s)" % guardlib.posix(guardlib.SETTINGS_FILE)))
    for problem in problems:
        say("settings problem: %s" % problem)

    secrets = settings["secrets_guard"]
    say("secrets-guard: %s" % switch(secrets["enabled"]))

    git = settings["git_guard"]
    if git["enabled"]:
        refused = []
        if git["block_force_push"]:
            refused.append("force-push to %s" % ", ".join(protected))
        if git["block_no_verify"]:
            refused.append("--no-verify")
        if git["secret_files"]:
            refused.append("commits of secret-bearing files")
        if git["scan_staged_content"]:
            refused.append("commits that add a secret-shaped string")
        if git["max_file_mb"]:
            refused.append("commits of files over %s MB" % git["max_file_mb"])
        if git["block_commits_on_protected"]:
            refused.append("commits and pushes on a protected branch")
        say("git-guard: on. Refuses: %s." % ("; ".join(refused) or "nothing"))
    else:
        say("git-guard: off")

    paths = settings["path_guard"]
    if paths["enabled"]:
        refused = []
        if paths["production_patterns"]:
            refused.append("production config files")
        if paths["protect_settings"]:
            unlocked = os.environ.get(guardlib.UNLOCK_VARIABLE) == "1"
            refused.append("the guardrails settings" + (" (unlocked for this session)" if unlocked else ""))
        if paths["main_checkout_read_only"]:
            refused.append("the main checkout")
        say("path-guard: on. Refuses writes to: %s." % ("; ".join(refused) or "nothing"))
    else:
        say("path-guard: off")

    tokens = settings["token_guard"]
    if tokens["enabled"]:
        flag = os.path.exists(os.path.join(root, guardlib.WORKFLOW_FLAG))
        parts = ["subagents must name a model: %s" % switch(tokens["require_agent_model"])]
        if tokens["block_workflows"]:
            parts.append("workflows: %s" % ("allowed, the flag file exists" if flag else "refused"))
        parts.append("slice-only files: %d" % len(tokens["slice_only_files"]))
        parts.append("flag caps: %d" % len(tokens["flag_caps"]))
        say("token-guard: on. %s." % "; ".join(parts))
    else:
        say("token-guard: off")

    gate = settings["quality_gate"]
    subject = trust.gate_subject(root, gate) if gate["enabled"] else None
    if not gate["enabled"]:
        say("quality-gate: off")
    elif subject and not trust.trusted(root, subject):
        say("quality-gate: on, but its test command `%s` is not trusted here, so it does not run. The user "
            "reviews it with %s." % (subject[1], trust.TRUST_COMMAND))
    else:
        say("quality-gate: on, runs the tests before the session stops")
    say("audit-log: %s" % switch(settings["audit_log"]["enabled"]))
    fmt = settings["format_on_edit"]
    subject = trust.format_subject(root, fmt) if fmt["enabled"] else None
    if subject and (subject[1] or subject[2]) and not trust.trusted(root, subject):
        say("format-on-edit: on, but the formatters this project chose are not trusted here, so they do not run. "
            "The user reviews them with %s." % trust.TRUST_COMMAND)
    else:
        say("format-on-edit: %s" % switch(fmt["enabled"]))
    say("memory-nudge: %s" % switch(settings["memory_nudge"]["enabled"]))

    if paths["enabled"] and paths["main_checkout_read_only"]:
        git_dir = guardlib.git(["rev-parse", "--git-dir"], cwd)
        common = guardlib.git(["rev-parse", "--git-common-dir"], cwd)
        if git_dir and common and git_dir.strip() == common.strip():
            trees = guardlib.git(["worktree", "list", "--porcelain"], cwd) or ""
            count = max(len([row for row in trees.split("\n") if row.startswith("worktree ")]) - 1, 0)
            say("this is the main checkout, which is read-only for sessions. Before any edit, enter a worktree "
                "(EnterWorktree, or git worktree add). Worktrees now: %d." % count)

    drift = rules_drift(cwd, protected)
    if drift:
        say(drift)
    say("When a guard blocks a call, say what was blocked and stop. Do not reach the same step another way.")


if __name__ == "__main__":
    guardlib.run(HOOK, body)
