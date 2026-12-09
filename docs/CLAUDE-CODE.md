---
kind: topic
owner: maintainer
status: current
last_verified: 2026-12-06
sources: []
---

# Using Claude Code in this project

Back to the [hub](HOME.md).

This repo runs on its own plugins. No agent or hook is copied into `.claude/`.

## What is enabled

`.claude/settings.json` enables four plugins from this repo's marketplace, at project scope. They load straight from `plugins/`, so an edit to a plugin applies on the next session.

| Plugin | What it gives this repo |
|---|---|
| `quality-guardrails` | Hooks for secrets, git, production config, tests before stop, an audit log and a status line at session start |
| `engineering-feature-delivery` | `planner`, `architect`, `debugger`, `test-writer` and the builder agents |
| `quality-code-review` | `code-reviewer`, `security-reviewer`, `adversarial-reviewer`, `qa-verifier`, `frontend-reviewer` |
| `project-knowledge-base` | The wiki in `docs/`: `kb-check`, `kb-index`, the decision and lesson skills, and a short brief of open actions at session start |

On a new machine, add the marketplace once:

```
claude plugin marketplace add <path to your clone of this repository>
```

## Guards

Settings live in `.claude/quality-guardrails.json`. Every key and its default is in `plugins/quality/quality-guardrails/README.md`.

This repo turns on three guards beyond the defaults:

- Commits and pushes on `main` are refused. Work on a branch.
- The tests run before a session stops. About 25 seconds, and skipped when nothing changed since the last pass.
- Every tool call is logged to `.claude/quality-guardrails-state/audit.jsonl`, which is gitignored.

A session cannot edit `.claude/quality-guardrails.json` or anything under `plugins/quality/quality-guardrails/`. To work on the guardrails plugin, start the session with `GUARDRAILS_UNLOCK=1` in its environment.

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
