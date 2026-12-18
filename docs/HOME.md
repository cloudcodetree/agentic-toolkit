---
kind: hub
owner: maintainer
status: current
last_verified: 2026-12-17
---

# agentic-toolkit knowledge base

The hub. It holds the repo's state, the open actions and a map of every spoke. Each spoke is one topic and links back here. Update this page after every chunk of work, in the same commit.

The material under `research/` comes with rules: read [Rules for this material](research/HANDOFF.md#rules-for-this-material) before using it.

## Status

| Area | State | Next step | Updated |
|---|---|---|---|
| Plugins | 16 plugins in 5 domains, all passing `pnpm validate:plugins` and their tests. The root README's table and `.claude-plugin/marketplace.json` are the current list | None open. This repo works in session worktrees through its own `quality-ci-gates`. Its sweep clears deleted worktrees and landed branches, and `gate-worktree remove` refuses to delete ignored work such as an edited `.env` without `--discard` | 2026-12-14 |
| Repository and CI | Public on GitHub since 2026-12-09. Every pull request runs the content scans and the push gate's checks on Node 22. CodeRabbit reviews a pull request when "Trigger review" is ticked in its skip comment, because it skips automatic reviews below 10 stars. Its free plan also limits how many reviews run. Past the limit it posts "Review limit reached", and a `@coderabbitai review` comment after the stated wait starts the review ([note](research/notes/coderabbit_on_this_repo.md)). The audit fixes, pull requests #6 to #11, merged on 2026-12-16 and 2026-12-17 with both checks green. `main` is at `41cc6ec`. A merged branch is deleted on GitHub. Dependabot bumps the action pins. CI reads the private-terms list only from the Actions secret, and gives none to forks or Dependabot ([decision](decisions.md#2026-12-16-the-private-terms-list-is-plain-text-by-default-and-reaches-ci-only-as-an-actions-secret)). `main` is protected: a merge needs the checks "Content scans on every added line" and "The push gate's checks", and force-push and deletion are refused. Admins are not bound, so the maintainer can still push in an emergency | None open | 2026-12-17 |
| Harvest tool | `tools/harvest/` snapshots named projects and their tracked tooling, reports coverage, lints plugins, writes the marketplace list, and runs the public check: private terms and copied prose, at commit, push and in CI. Every source is mapped or left out with a reason. The scan skips `.no-harvest` folders and NDA projects at any depth, asks git per file whether it is ignored, and stops when git fails. No output prints a private term | None open | 2026-12-17 |
| Adoption | Ten of the owner's projects are migrated on unmerged branches: `claude-plugins-migration` in nine, and `worktree-plugins-migration` in the one whose own flow lands `worktree-*` branches. 96% of their hand-made Claude pieces are removed: 10,534 lines down to 390. Counting every line under `.claude/`, 81% is gone: 12,347 down to 2,342. What stays is project facts, product rules, permission rules, or pieces waiting on a plugin gap below. The marketplace is the public GitHub repo `cloudcodetree/agentic-toolkit`, started fresh on 2026-12-09. Nine branches pin a commit of the earlier private repo and must move to the public one. The tenth relies on the marketplace being added at user level, because its public-readiness gate refuses the repo path | Review and merge one branch | 2026-12-07 |
| MCP servers | None yet. `mcp/` is created with the first server | None open | 2026-12-06 |
| Knowledge base | `docs/` follows the hub-and-spoke model of the `project-knowledge-base` plugin. `.claude/project-knowledge-base.json` points the plugin at `docs` | None open | 2026-12-06 |
| Research | Nine notes, the report and three reference sheets, all read on 2026-12-06 | Re-check them before 2027-01-05, when they pass the 30-day research limit | 2026-12-06 |

## Open actions

- [ ] Run `guardrails-trust --yes` once in your own terminal in the main checkout of each project that uses `quality-guardrails`, and type `yes`. Its worktrees take that trust once the installed plugin holds #13. Until then the stop-time test gate warns and skips (maintainer, added 2026-12-17)
- [ ] A `tools/harvest` lint rule that flags `writeFileSync`, `copyFileSync` or `appendFileSync` in a plugin script with no lstat, `wx` or `O_NOFOLLOW`. The three plugins that write files carry `bin/lib/safe-write.mjs` (maintainer, added 2026-12-17)
- [ ] When the marketplace changes, move each project's `extraKnownMarketplaces` pin to the new commit. A project keeps the plugins of the commit it pins (maintainer, added 2026-12-07)
- [ ] Close the plugin gaps the migrations found, all in `quality-guardrails` or `quality-ci-gates`: a guard for network calls to restricted domains; path-guard treating a nested repo as part of the main checkout; session-context running project commands; worktree-start for a nested repo and a per-prompt notice that main changed (maintainer, added 2026-12-06)
- [ ] `engineering-feature-delivery` watch-upstream: a setting for a project-owned refresh command and its own knowledge-base format (maintainer, added 2026-12-06)
- [ ] Eight research pages carry `attribution: page`: their method notes name the whole source set, but 125 list items have no citation of their own. Cite those items, then drop the line (maintainer, added 2026-12-06)

## Spokes

| Spoke | What lives there |
|---|---|
| **Guides** | |
| [Using Claude Code in this project](CLAUDE-CODE.md) | The plugins this repo enables, its guards, the agents to reach for, permissions and MCP servers |
| [Governance](ENTERPRISE.md) | What is enforced, how to tune it, its known limits, and rolling it out across an organization |
| [Recommended plugins and MCP servers](RECOMMENDATIONS.md) | Opt-in picks, and what to check before enabling an MCP server |
| **Research** | |
| [Enforce Claude Code Rules Outside the Prompt](research/report.md) | The research report: rules that must hold go outside the prompt. Ends with an ordered setup list |
| [Official configuration surfaces](research/notes/official_capabilities.md) | Hooks, settings, permissions, skills, subagents and plugins, as the official docs state them |
| [Instruction files](research/notes/claude_md_and_rules.md) | CLAUDE.md, rule files and AGENTS.md: length, content and cost |
| [Hooks and guardrails](research/notes/hooks_and_guardrails.md) | Hooks, permissions and sandboxing as quality gates and guardrails |
| [Skills, agents and plugins](research/notes/skills_agents_plugins.md) | Skills, subagents, plugins and MCP servers worth having, and the risks of each |
| [CI and automation](research/notes/ci_and_automation.md) | GitHub Actions, automated review, scheduled and cloud agents, cost and merge policy |
| [CodeRabbit on this repo](research/notes/coderabbit_on_this_repo.md) | When CodeRabbit reviews a pull request here, and how to ask it for a review |
| [Controls for AI-built apps](research/notes/ai_built_saas_controls.md) | Failure modes of AI-written apps and the engineering controls against them |
| [Hacker News and GitHub reports](research/notes/practitioner_reports_hn_github.md) | Practitioner reports from Hacker News, GitHub and long-form blogs |
| [Reddit reports](research/notes/reddit_practitioner_reports.md) | The digest of 26 Reddit threads. Cite this note, never the raw scrape |
| [Video tutorials and talks](research/notes/youtube_tutorials.md) | Talks and tutorials, which are current, and a watch list |
| **Reference** | |
| [Where each piece takes effect](research/reference/where-things-load.md) | Which piece loads in which kind of session, and what a plugin can carry |
| [Verified config names](research/reference/verified-config-names.md) | Settings keys, hook fields and frontmatter fields, each marked confirmed or not found |
| [Lessons from building hooks](research/reference/hook-lessons.md) | Know-how from writing hooks and having them reviewed three times |
| **Logs** | |
| [Decision log](decisions.md) | Every choice made, dated, newest first, each with why |
| [Lessons](lessons.md) | What was learned the hard way, and the rule or page it changed |
| [Unverified claims](unverified.md) | Claims with no source yet. Nothing here is current truth |
| [Index](index.md) | Every page with its kind, owner and last check date. Generated by `kb-index` |

## History

Dated records, kept for how a decision was reached. They are not current truth.

| Page | What it records |
|---|---|
| [Handoff](research/HANDOFF.md) | The research handover of 2026-12-06: what was asked, what existed then, the gaps, and the rules for this material |

## Ground rules

- A spoke states current truth. History lives in the decision log, the history pages and git.
- Every entry says why, not only what.
- Knowledge learned the hard way goes in the spoke it concerns, in the same commit as the change.
- Split a spoke before it grows past one topic.
- The `research/raw-reddit/` folder stays out of git. Its own `.gitignore` keeps it out.
