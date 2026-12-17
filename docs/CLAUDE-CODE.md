---
kind: topic
owner: maintainer
status: current
last_verified: 2026-12-09
sources: []
---

# Using Claude Code in this project

Back to the [hub](HOME.md).

This repo runs on its own plugins. No agent or hook is copied into `.claude/`.

## What is enabled

`.claude/settings.json` enables five plugins from this repo's marketplace, at project scope. They run from the installed copy in `~/.claude/plugins/cache/`, not from `plugins/`, so an edit to a plugin applies once it is merged and the installed copy is updated from the marketplace.

| Plugin | What it gives this repo |
|---|---|
| `quality-guardrails` | Hooks for secrets, git, production config, tests before stop, an audit log and a status line at session start |
| `engineering-feature-delivery` | `planner`, `architect`, `debugger`, `test-writer` and the builder agents |
| `quality-code-review` | `code-reviewer`, `security-reviewer`, `adversarial-reviewer`, `qa-verifier`, `frontend-reviewer` |
| `project-knowledge-base` | The wiki in `docs/`: `kb-check`, `kb-index`, the decision and lesson skills, and a short brief of open actions at session start |
| `quality-ci-gates` | Its session-start hook links `node_modules` and the harvest data into a worktree and sweeps landed ones. Its git hooks are in `.githooks/` and run once a clone sets `core.hooksPath` |

On a new machine, add the marketplace once:

```
claude plugin marketplace add <path to your clone of this repository>
```

## Worktrees

Every change is made in its own worktree under `.claude/worktrees/`, on a branch named `worktree-<name>`. Start one with `claude -w <name>`, or the EnterWorktree tool from a running session. Commit there, never in the main checkout.

Land it as now: push the branch, open a pull request, merge with a merge commit. Then remove the worktree with `gate-worktree remove <path>`, or let the sweep do it. Both count a branch as landed once `origin/main` holds it, as last fetched. Neither fetches, so run `git fetch` after a merge on GitHub.

At each session start in the main checkout, the sweep:

- removes a worktree whose branch main holds and that sat 12 hours with no checkout or commit. One holding an ignored file that may be work, such as an edited `.env`, is kept and named;
- clears the record of a worktree whose folder was deleted without git;
- deletes each `worktree-` branch with no worktree that main already holds.

A branch with commits main lacks is kept and named. A squash or rebase merge leaves the branch's own commits outside main, so the sweep keeps that worktree. Run `gate-worktree remove <path>`, which keeps the branch and names it, then `git branch -D` it. A worktree in a temp folder is lost when the folder is cleared, so never put one there.

## Guards

Settings live in `.claude/quality-guardrails.json`. Every key and its default is in `plugins/quality/quality-guardrails/README.md`.

This repo turns on three guards beyond the defaults:

- Commits and pushes on `main` are refused. Work on a branch.
- The tests run before a session stops. About 25 seconds, and skipped when nothing changed since the last pass.
- Every tool call is logged to `.claude/quality-guardrails-state/audit.jsonl`, which is gitignored.

A session cannot edit `.claude/quality-guardrails.json` or the copy of `quality-guardrails` that runs, which sits in the plugin cache under `~/.claude/plugins/cache/`. `GUARDRAILS_UNLOCK=1` in the session's environment lifts that. The plugin's source in `plugins/quality/quality-guardrails/` is not the copy that runs, so a session edits it in a worktree like any other code. The change runs once it is merged and the installed copy is updated.

The test gate runs only a command the user trusted. Trust given once in the main checkout covers each worktree whose test command and `package.json` test script match.

When a guard blocks a call, say what was blocked and stop. Never reach the same step another way.

## Agents to reach for

- `engineering-feature-delivery:planner` before a multi-step change: an ordered, test-first plan.
- `engineering-feature-delivery:debugger` when a test fails and the cause is unknown.
- `engineering-feature-delivery:test-writer` to add tests for changed code.
- `quality-code-review:code-reviewer` after a chunk of work, before a commit.
- `quality-code-review:security-reviewer` on any change to a hook or to the harvest tool.
- `quality-code-review:adversarial-reviewer` before a merge: it tries to break the change.

## Permissions

`.claude/settings.json` also holds the permission policy. A plugin cannot carry permission rules, so they stay in the repo. `ENTERPRISE.md` explains the policy and its limits.

## MCP servers

Recommended servers ship disabled in `.mcp.json`, under `_recommended_disabled`. `RECOMMENDATIONS.md` has the list. Enable one by moving it into `mcpServers`.

## Do not run a project scaffolder here

A scaffolder that seeds hooks and agents into `.claude/` would copy back what the plugins replace, and every guard would run twice.
