---
name: migrate-claude-folder
description: Move a project's hand-made .claude/ folder over to plugins. Inventories agents, skills, commands, hooks, rules and workflows, matches each to a plugin piece by reading plugin READMEs, writes the plugin settings that keep today's behavior, and flags git hooks, CI, tests and docs that use .claude/ paths. Plans first, then one approved step at a time. Use when a project has its own .claude/ pieces.
---

# Migrate a .claude/ folder to plugins

Replace hand-made copies with plugin pieces without losing a behavior or breaking a file that depends on them.

## When to use

- A project's `.claude/` holds agents, skills, commands, hooks or workflows, and a plugin now covers some of them.
- `ai-setup-detect` reported `migrate: true`.
- The user asks to move to plugins, clean up `.claude/`, or stop copying hooks between projects.

## Inputs

- The project folder. Default: the working directory.
- `scripts/inventory.mjs` in this skill's folder. `ai-setup-detect` and `ai-setup-settings` from this plugin's `bin/`.
- The marketplace folder. The inventory finds it; `--catalog <folder>` names it.
- A clean git working tree. If there are uncommitted changes, ask the user to commit or stash them first.
- Before the first commit, read the project's `post-commit` hook in `core.hooksPath` or `.git/hooks/`. If it pushes or starts a background job, tell the user before committing: a migration commit on a scratch branch can reach the remote on its own.

## Steps

1. Run `node <this skill's folder>/scripts/inventory.mjs .`. It lists every piece, a candidate match by name or hook purpose, the settings that stay, and every file outside `.claude/` that refers into it: git hooks, `core.hooksPath`, CI, tests, docs, scripts and symlinks.
2. Run `ai-setup-detect` for the stacks and the plugins the project fits.
3. Confirm each candidate. Read the hand-made piece and the plugin's README, and the plugin piece itself when the README is not enough. Mark each one:
   - `same`: the plugin piece does what the copy does.
   - `plugin does more`: fine. Name what changes for the user.
   - `plugin does less`: name the gap. The copy stays until the gap is closed.
   - `no match`: stays in the project.
   A name match is a lead, not proof. Plugin agents ignore `permissionMode`, `mcpServers` and `hooks` in frontmatter. A copy that relies on them has a gap.
4. Decide what stays. Always: `.claude/rules/` (plugins cannot carry rules), CLAUDE.md and project facts, the permission lists (plugins cannot carry them), `settings.local.json`, `.mcp.json`, and any skill or agent built on this product's own facts.
5. Work out the settings that keep today's behavior. Read each hand-made hook's toggles and constants. Example for `quality-guardrails`:
   - a hook that blocked commits on main: `git_guard.block_commits_on_protected: true`
   - a test-on-stop hook: `quality_gate.enabled: true` and its exact command
   - an audit hook: `audit_log.enabled: true`
   - a file-size limit or protected branch list: the matching key in that plugin's README
6. Write the plan in chat, in the shape under Output. Nothing changes before the user approves a step. Then run the steps in this order, one approval each:
   1. Enable the plugins: `ai-setup-settings . --no-policy --plugins <names>`. Show the list. Then `--write`.
   2. Write each plugin settings file, such as `.claude/quality-guardrails.json`. If it exists, show the merged result and the diff. If a guard refuses the write, stop and give the user the content to save.
   3. Update every dependent before anything is removed: git hooks, CI steps, tests, scripts and docs that name a `.claude/` path. Show each diff. A git hook or CI step that ran a hand-made hook script loses that check, because plugin hooks run only inside Claude Code: name the replacement (a CI secret scan, branch protection) or keep the script. A doc or CLAUDE.md line that names an agent gets the plugin's prefixed name, such as `quality-code-review:code-reviewer`.
   4. Remove each replaced hook's registration from `.claude/settings.json` in the same session as step 1, so no guard runs twice. Show the diff.
   5. Remove the replaced files with `git rm`, so history keeps them. Outside git, move them to `claude-migrated/` at the project root instead.
7. Verify. Run the inventory again: replaced pieces and their dependents are gone, kept pieces are listed. Run the project's tests. Ask the user to start a new session and confirm the plugins load. If `quality-guardrails` is on, its session-start line names each guard.

## Output

```
| # | Piece | Today | Plugin piece | Verdict | Action | Depends on it |
|---|---|---|---|---|---|---|
| 1 | hook | .claude/hooks/guardrails.sh | quality-guardrails:git-guard | same | replace; git_guard.block_commits_on_protected: true | .githooks/pre-commit:2 |
| 2 | agent | .claude/agents/billing-expert.md | none | no match | keep | |
| 3 | rule | .claude/rules/api.md | | stays | keep | |

Settings files to write: .claude/quality-guardrails.json
Plugins to enable: quality-guardrails, quality-code-review
Gaps: format-on-edit hook has no plugin piece; kept
Steps: 1 enable, 2 settings files, 3 dependents, 4 unregister hooks, 5 remove files
```

## Checks

- Every inventory row is in the plan with a verdict and an action.
- No file was changed before the user approved its step.
- No dependent still names a removed `.claude/` path: search for it.
- Each replaced hook's behavior has a plugin setting in the plan, or is listed as a gap.
- Rules, CLAUDE.md, permission lists and local files are untouched.
