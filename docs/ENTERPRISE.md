---
kind: topic
owner: maintainer
status: current
last_verified: 2026-12-06
sources: []
---

# Governance

Back to the [hub](HOME.md).

What is enforced in this project, how to tune it, and where its limits are.

## What is in place

- **Permission policy** (`.claude/settings.json`, under `permissions`).
  - `allow`: safe read-only commands, the test runners, pushes, and creating and merging pull requests, so they do not prompt. The maintainer chose to let pushes and pull requests through; the git guard still blocks force-pushes and deletes of protected branches.
  - `ask`: installs, deleting a remote branch, work-loss git commands (`reset --hard`, `clean`, `restore`, `checkout --`) and deploys (`terraform apply` and `destroy`, `kubectl delete`, `vercel`, `serverless deploy` and similar).
  - `deny`: force-pushes in their common spellings, `gh pr merge --admin`, `curl | sh`, `wget | sh`, `chmod 777`, `rm -rf` on root and home folders, `rg --pre`, `git diff`, `log` and `show` with `--output` or `--ext-diff`, and reading `.env` files through the Read tool or plain `cat`, `head`, `tail` and `grep`.
- **Guard hooks** (the `quality-guardrails` plugin, enabled in `.claude/settings.json`). They refuse a secret written into a file or a command, a force-push to a protected branch, `--no-verify`, a commit that holds a secret-bearing or oversized file, and a write to production config. This repo also refuses commits on `main` and runs the tests before a session stops.
- **Audit log** (`.claude/quality-guardrails-state/audit.jsonl`). One line per tool call. Gitignored.

## Tuning

- Loosen or tighten the `permissions` lists in `.claude/settings.json`. `deny` beats `ask`, and `ask` beats `allow`. The permission grammar has no negative matching, so keep dangerous commands out of `allow` instead of trying to carve them out.
- Change a guard in `.claude/quality-guardrails.json`. `plugins/quality/quality-guardrails/README.md` lists every key and its default. Edit that file yourself: a session cannot, unless it was started with `GUARDRAILS_UNLOCK=1`.

## Known limits

A permission list and a set of hooks are speed bumps, not a sandbox.

- **Reading secrets through the shell.** `head`, `tail` and `grep` are allowed. Plain `.env` spellings are denied, but a path the shell builds (a variable, a glob, a subshell) still gets through. The real protections are the secrets guard, which refuses to write a secret, and keeping `.env` gitignored.
- **Fetch and run.** `deny` entries such as `curl | sh` match command text. An interpreter can fetch and run code another way. `node`, `python` and `python3` have no rule here, so auto mode decides each call.
- **Pattern rules miss spellings.** git accepts abbreviated options (`--rec` for `--receive-pack`). The git guard parses push arguments the way git does; the `deny` patterns are a first layer only.
- **Hooks read the command line.** They do not read a script file, a Makefile target or a git alias that the command runs. `plugins/quality/quality-guardrails/README.md` lists the known gaps.
- **The wall is on the server.** Back the guards with branch protection, required checks and a secret scan in CI.

## Rolling out across an organization

For policy that users cannot override, deploy a system-level managed settings file. Claude Code reads managed settings at a system path, and they take precedence over user and project settings. Put the baseline `permissions` there:

```json
{
  "permissions": {
    "deny": [
      "Bash(curl * | sh)", "Bash(curl * | bash)", "Bash(wget * | sh)", "Bash(wget * | bash)",
      "Bash(chmod 777 *)", "Read(.env)", "Read(.env.*)"
    ]
  }
}
```

Distribute that file through your device management to every developer machine. The project's `.claude/settings.json` then adds the team's conventions, and each person's `.claude/settings.local.json` stays personal and gitignored.
