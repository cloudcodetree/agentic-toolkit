---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: high
attribution: page
sources:
  - https://code.claude.com/docs/en/cloud-environments.md
  - https://code.claude.com/docs/en/claude-code-on-the-web.md
  - https://code.claude.com/docs/en/claude-projects.md
  - https://code.claude.com/docs/en/settings.md
---

# Where each piece of a Claude setup takes effect

Back to the [hub](../../HOME.md).

This is the constraint that shapes the toolkit most. A piece that never loads protects nothing, and it
looks like protection. Facts are from the official docs, fetched 2026-12-06, unless a row says otherwise.

## The matrix

| Piece | Local session | Cloud session on one repo | Cloud thread inside a Project | Can a plugin carry it? |
|---|---|---|---|---|
| Repo `CLAUDE.md` | Yes | Yes | Yes | No. A CLAUDE.md in a plugin root is not loaded |
| `.claude/rules/` | Yes | Yes | Not stated | No. Rules are not a plugin part |
| `.claude/skills/`, `agents/`, `commands/` | Yes | Yes | Not stated | Yes, namespaced as `plugin:name` |
| Repo `.claude/settings.json` hooks | Yes | Yes. The docs say repo hooks run. They name SessionStart and do not name PreToolUse | No | Yes, through `hooks/hooks.json` |
| Repo `.claude/settings.json` permission rules | Yes | Yes | No | Not checked |
| Repo `.mcp.json` | Yes | Yes | No | Yes |
| User `~/.claude/` settings, CLAUDE.md, skills, agents | Yes | No | No | Not applicable |
| Plugins enabled only in user settings | Yes | No | No | Not applicable |
| `sandbox` settings block | Yes, on macOS, Linux and WSL2 | Not stated | Not stated | Not applicable |

More cloud facts:

- In a cloud session with several repos, repo hooks, permission rules and `env` are not read. Only
  `enabledPlugins` and `extraKnownMarketplaces` are read from each repo, and the research notes record the
  docs as saying declared marketplaces are still not added in cloud sessions.
- Cloud sessions offer the Auto, Accept edits and Plan modes. They do not offer Manual or Bypass.
- A Project thread is a Claude Code cloud session. Each thread works on its own branch and can open a pull
  request. Projects were in public beta on 2026-12-06.
- A repo's permission rules are ignored when managed settings set `allowManagedPermissionRulesOnly`.
- Sources: https://code.claude.com/docs/en/cloud-environments.md,
  https://code.claude.com/docs/en/claude-code-on-the-web.md, https://code.claude.com/docs/en/claude-projects.md,
  https://code.claude.com/docs/en/settings.md

## What follows for the toolkit

1. **Two ways to deliver, and the toolkit needs both.**
   - Installed: skills, agents, hooks and MCP servers travel in a plugin. One update reaches every project.
     Works in local sessions.
   - Copied in: CLAUDE.md, rule files, settings and permission rules, GitHub workflows. A plugin can't carry
     them, and cloud sessions only see what is in the repo. This toolkit's `project-ai-setup` plugin does this
     with its `templates/` folders.
2. **For a single repo, plain `.claude/` files avoid the install step.** Plugins pay off when the same
   piece is wanted in several repos.
3. **A guard should say whether it is running.** Have a SessionStart hook send the guard one call that
   must be refused, then print "guard: on" or "guard: NOT RUNNING" into the session. Add one line to
   CLAUDE.md telling Claude to report a missing line. Then a setup that does not load is noticed in the
   first session, not weeks later.
4. **Hooks are speed bumps.** They match the text of a command. Anthropic and Trail of Bits both say they
   are not a security boundary. The wall is on the server: required checks on a protected branch.
5. **Count the always-on cost.** Each installed plugin adds tokens to every turn. `claude plugin details NAME`
   prints the figure. Several small plugins that a project can pick from beat one large one.

## GitHub facts that limit the server-side wall

From docs.github.com and github.com/pricing, fetched 2026-12-06.

- Protected branches and rulesets for private repositories owned by an organization need the Team plan or
  higher. On the Free plan they cover public repositories only. The pricing page listed Team at $4 per
  user per month, with no date on the page.
- "Require review from Code Owners" is listed with the same plans.
- When one GitHub account both writes and merges, a required approval can't be met. A second account is
  needed: a second person, or a separate identity for the agent.
- "Do not allow bypassing the above settings" must be on, or an owner's account merges past the rules.
- Commits pushed with the default `GITHUB_TOKEN` do not trigger workflows.
- Not found in the docs: a general rule that an author can't approve their own pull request.
