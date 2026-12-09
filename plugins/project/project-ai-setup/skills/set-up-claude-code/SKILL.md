---
name: set-up-claude-code
description: Set up Claude Code in a new or existing project. Detects the stack, writes a short CLAUDE.md of project facts, merges a per-stack permission policy into .claude/settings.json and enables the fitting plugins from this marketplace. Never overwrites and never seeds hooks or agents. Use when starting Claude Code in a repo, or asked to set up, bootstrap or onboard a project.
---

# Set up a project

Give a project the setup that pays off: exact commands in a short CLAUDE.md, a permission policy, and plugins for the rest. Hooks and agents come from plugins, never from copies in `.claude/`.

## When to use

- A project has no CLAUDE.md or no `.claude/settings.json` yet.
- The user asks to set up, bootstrap, scaffold or onboard Claude Code in a project.
- After cloning a project that should use this marketplace's plugins.
- If the project already has hand-made agents, skills, commands or hooks in `.claude/`, run the `migrate-claude-folder` skill for those. This skill leaves them alone.

## Inputs

- The project folder. Default: the working directory.
- `ai-setup-detect`, `ai-setup-settings` and `ai-setup-check-md`, on the PATH from this plugin's `bin/`.
- `scripts/render-claude-md.mjs` in this skill's folder.
- Node 22 or later. No network, no installs.

## Steps

1. Run `ai-setup-detect` in the project root and read its JSON. It finds:
   - `stacks`: Node, Python, Go and Rust, each with its package manager and exact commands.
   - `plugins.recommended` and `plugins.consider`, each with the evidence that picked it.
   - `lsp` and `mcp`: suggestions only.
   - `existing`: what setup the project has. `migrate: true` means hand-made pieces exist.
2. Show the user one short summary: stacks, commands found and not found, recommended plugins with their evidence, and anything in `consider`. Every code project gets `quality-guardrails`, `quality-code-review` and `engineering-feature-delivery`.
3. Ask one question: which plugins to enable. Recommend the `recommended` list. Ask a second question only for the opt-in deny rules on `rm -rf` of root, home and parent folders. Default no.
   - With `migrate: true` and hand-made hooks, enable plugins through the `migrate-claude-folder` skill instead. It switches each copy off in the same step, so no guard runs twice. Here, run step 5 with `--plugins` left out.
4. CLAUDE.md.
   - No CLAUDE.md: run `node <this skill's folder>/scripts/render-claude-md.mjs . --plugins <chosen, comma separated>`. Show the output. On approval run it again with `--write`.
   - Only an AGENTS.md: the render starts with `@AGENTS.md`, so shared rules stay in one file.
   - A CLAUDE.md exists: never replace it. Run `ai-setup-check-md CLAUDE.md`. If the Commands are missing, propose only those lines as an edit and show the diff. Offer the `trim-claude-md` skill for the rest.
5. Settings. Run `ai-setup-settings . --plugins <chosen>` (add `--deny-rm` if chosen). It prints every line it would add and every conflict. Show that list as it is. On approval, run it again with `--write`.
   - A `!` conflict means the project already lists that rule elsewhere, or switched that plugin off. Leave it. Mention it once.
   - To have teammates pick up the marketplace from settings, pass `--marketplace-repo <owner/repo>` when the marketplace lives in a git host. Never write a local folder path into settings.
6. Plugin settings. When `quality-guardrails` is chosen, ask whether to run the tests before a session stops. If yes, show this `.claude/quality-guardrails.json`, with the detected type-check and test commands joined by `&&`:

   ```json
   { "quality_gate": { "enabled": true, "command": "<type-check> && <test>" } }
   ```

   On approval write it, only if the file is absent. If it exists, show the merged result and the diff instead. If a guard refuses the write, stop and give the user the content to save. Never reach the file another way.
7. Report suggestions without writing them:
   - LSP plugins from `lsp`. Ask the user to confirm the id with `/plugin` before installing.
   - MCP servers from `mcp`, each with its `how` line. Never write `.mcp.json`: project servers start without a prompt in headless and cloud sessions.
8. Run the checks below and report.

## Output

```
Stacks: node (pnpm)
CLAUDE.md: written | kept (check: pass with fixes) | not changed
.claude/settings.json: N rules added, M plugins enabled, K conflicts left as they were
.gitignore: added .claude/settings.local.json, CLAUDE.local.md
Enabled: quality-guardrails, quality-code-review, engineering-feature-delivery
Suggested, not written: typescript-lsp; Library documentation server
To fill in CLAUDE.md: Layout, Invariants, Gotchas
Next: claude plugin install quality-guardrails@agentic-toolkit --scope project
```

This skill never installs anything. The user installs each enabled plugin once per machine. A machine that has never added this marketplace needs `claude plugin marketplace add <path or repo>` first.

## Checks

- `ai-setup-check-md CLAUDE.md` reports no `major` finding. A project with no tests yet reports `no exact test command`: list it first under "To fill in".
- `ai-setup-settings . --plugins <chosen>` now prints `Nothing to change.`
- `.claude/settings.json` parses as JSON and has no `hooks` key added by this skill.
- No new file under `.claude/agents/`, `.claude/hooks/`, `.claude/skills/` or `.claude/commands/`.
- Every existing file the user had is unchanged, except the additions shown and approved.
