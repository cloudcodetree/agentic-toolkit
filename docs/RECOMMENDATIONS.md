---
kind: topic
owner: maintainer
status: current
last_verified: 2026-12-06
sources: []
---

# Recommended Claude Code plugins & MCP servers

Back to the [hub](HOME.md).

Curated, opinionated picks. Nothing here is installed or enabled automatically — opt in per project.

> This project also has a committed governance layer (permission policy + guardrail hooks).
> See `ENTERPRISE.md` for what is enforced and how to roll it out org-wide.

## Plugins

| Plugin | Why | Install |
| --- | --- | --- |
| `superpowers` | Workflow discipline: brainstorming, planning, TDD, debugging skills. | `/plugin install superpowers` |
| `pr-review-toolkit` | Specialized review agents (bugs, tests, types, silent failures). | `/plugin install pr-review-toolkit` |
| `plugin-dev` | Build and validate your own Claude Code plugins. | `/plugin install plugin-dev` |
| `sentry` | Production error context while debugging. | `/plugin install sentry` |

## Stack LSP plugins

A language server gives Claude real symbol, type, and diagnostic awareness for your stack. Enable the one matching your project:

| Stack | Plugin | Install |
| --- | --- | --- |
| Node / TypeScript | `typescript-lsp` | `/plugin install typescript-lsp` |
| Go | `gopls-lsp` | `/plugin install gopls-lsp` |
| Rust | `rust-analyzer-lsp` | `/plugin install rust-analyzer-lsp` |

Python has no first-party LSP plugin here — use `pyright` and `ruff` directly.

## MCP servers

Entries are pre-written (disabled) in `.mcp.json` under `_recommended_disabled`. To enable one, move it into `mcpServers` and fill any required env/args. These are starting points — verify the current package and version before enabling.

| Server | Why |
| --- | --- |
| `github` | PRs, issues, and code search across GitHub. Needs a scoped personal access token. The entry runs GitHub's official `github-mcp-server` in Docker. The hosted GitHub MCP needs no Docker. |
| `playwright` | Drive a real browser to verify web UI changes. |
| `postgres` | Schema-aware queries against your database. Use a read-only role. (Reference/community-maintained server.) |
| `context7` | Pull current library/framework documentation into context. |

## Before enabling an MCP server (read this)

An MCP server is third-party code you grant access and tool-use to — treat it like adding a dependency that holds credentials. Before enabling one:

- Prefer official or well-vetted servers; check what tools and data the server exposes.
- Use **scoped, least-privilege credentials** — a read-only DB role, a fine-grained PAT — never an admin or root token.
- Don't commit live secrets: put tokens in environment variables or `.claude/settings.local.json` (gitignored), not in the committed `.mcp.json`.
- Enable one server at a time so you can see what each one adds.

> Review any MCP server before enabling it — MCP servers can read and act on your behalf.
