---
kind: decisions
owner: maintainer
status: current
last_verified: 2026-12-16
---

# Decision log

Back to the [hub](HOME.md).

Newest first. One entry per decision: a direction chosen, a direction reversed, or a constraint found. An entry is never edited after the fact. A reversal is a new entry that names the one it replaces.

## 2026-12-16: The private-terms list is plain text by default and reaches CI only as an Actions secret

- **Decision:** Each line of the private-terms list is plain text, `re:<regex>` or `text:<literal>`. A line that holds regex syntax with no prefix stops the check. CI reads the list only from the `HARVEST_PRIVATE_TERMS` Actions secret, never from the checkout. Pull requests from forks and Dependabot get no list, and the maintainer reads those changes before merging. The Dependabot copy of the secret is deleted.
- **Why:** An audit found that a name with a regex character in it was matched as a pattern, and a broken one could stop the check or match nothing. A pull request could also commit its own list. A Dependabot bump changes the actions the job runs, so it should not see the list at all. Merged in pull requests #7 and #9.
- **Instead of:** Every line a regex, as before. Every line plain text, which loses patterns. Keeping the Dependabot copy, one more place that holds the list.
- **Status:** active

## 2026-12-16: CodeRabbit reviews a pull request when asked

- **Decision:** Each pull request asks CodeRabbit for its review by ticking "Trigger review" in CodeRabbit's skip comment. This narrows the 2026-12-14 entry: CodeRabbit no longer reviews every pull request on its own.
- **Why:** A constraint found. From 2026-12-16 CodeRabbit skips automatic reviews here because the repository has fewer than 10 stars. Ticking the box runs a review. A `@coderabbitai review` comment did not ([research note](research/notes/coderabbit_on_this_repo.md)).
- **Instead of:** Going without its review until the repository has 10 stars. A paid plan, for a public repository whose reviews are free.
- **Status:** active

## 2026-12-14: CodeRabbit reviews every pull request, on the public repo only

- **Decision:** The CodeRabbit GitHub App is installed on `cloudcodetree/agentic-toolkit` alone. It reviews every pull request beside the repo's own push-gate review. Its findings are checked against the code before anything is changed.
- **Why:** A second reviewer that does not share the author's view of the change. On its first pull request it raised 10 findings across four rounds that held up against the code, among them two ways the worktree cleanup could delete work. Reviews of public repositories are free.
- **Instead of:** Installing it on every repository of the account, which would send private code to a third party and start paid per-review billing after the trial. No outside reviewer.
- **Status:** active

## 2026-12-09: Every change gets its own worktree, swept when landed

- **Decision:** Work in this repo happens in session worktrees under `.claude/worktrees/`, using the repo's own `quality-ci-gates` plugin. Its session-start sweep removes landed worktrees, clears records of deleted ones and deletes landed session branches. Landing goes by pull request and merge.
- **Why:** Sessions shared the main checkout, and worktrees left in a temp folder were lost without cleanup. The repo should use what it ships.
- **Instead of:** Branches switched in the main checkout, and worktrees in temp folders cleaned by hand.
- **Status:** active

## 2026-12-09: Go public from a fresh repository, under MIT

- **Decision:** The repo is public under the MIT licence. It starts as a new `cloudcodetree/agentic-toolkit` with one commit of the reviewed tree. The earlier repo is renamed `agentic-toolkit-archive` and stays private. Code drawn from the owner's own GPL-licensed project is released here under MIT by its only author.
- **Why:** The owner chose public and MIT. A fresh read of every tracked file found private details in the tree, and the git history held them in every commit since. A history rewrite needs a force-push to `main`, which the git guard refuses, and old commit IDs break either way. The copied code was checked: every commit to those files in the source project is the owner's, apart from bots, so the owner can licence it again. MIT because it lets the most people use the plugins.
- **Instead of:** Rewriting history in place (a force-push past the guard). Fixing forward only (the old commits would stay readable). Apache-2.0 or GPL-3.0 (the owner picked MIT).
- **Status:** active. Replaces the private half of [2026-12-06: Build to a public standard](#2026-12-06-build-to-a-public-standard).

## 2026-12-07: Name commands and skills for the task a stranger would type

- **Decision:** A command or skill is named as a plain verb phrase for the task: `make-video`, `review-continuity`, `write-script`, `plan-go-to-market`, `trace-page-changes`, `audit-dependencies`, `review-audio-code`, `compare-with-competitor`, `set-up-claude-code`. Plain words like `roadmap` and `standup` stay. A command that only wraps a skill is removed.
- **Why:** Trade terms (`greenlight`, `dailies`, `gtm`, `dsp`, `parity`) mean nothing to someone searching for the task. The plugin names already follow this rule.
- **Instead of:** Film-set and team jargon kept from the source projects.
- **Status:** active

## 2026-12-07: Hook trust binds every tracked file except data in excluded folders

- **Decision:** A trust record hashes every git-tracked file. Only files with a data extension under the ledger, capture or posts folder are left out, plus the website's one configured post index. `.json`, `.yml` and symlinks are never data. An exclude that is the root, outside the project or a file is refused.
- **Why:** A repo's own settings choose the excluded folders. Any wider exclusion lets a pulled change to config or code run without re-trust.
- **Instead of:** Excluding whole folders, or binding only the files a command names.
- **Status:** active

## 2026-12-06: Build to a public standard

- **Decision:** The repo is built as if for public use: every plugin generic, named for the outcome a stranger searches for, with no private project, person, product or path in a tracked file. The repo itself stays private until a licence is chosen and every tracked file has had a fresh read.
- **Why:** The owner asked to imagine the toolkit built for general use by the public. That answers the handoff's open question of who the repo is for.
- **Instead of:** A private kit with project names left in.
- **Status:** active

## 2026-12-06: Organize plugins by domain, name them for the outcome

- **Decision:** Plugins sit at `plugins/<domain>/<domain>-<outcome>/`. Domains: project, engineering, quality, business, content. The outcome half is the words a searcher would type, for example `content-personal-website`.
- **Why:** A flat list named after source projects or internal nouns could not be searched or browsed. Research on public marketplaces showed nested domain folders and domain-prefixed names as one working pattern.
- **Instead of:** One plugin per source project, then short function names such as `review` or `content-site`.
- **Status:** active

## 2026-12-06: Three delivery layers per plugin

- **Decision:** A plugin carries behavior (agents, skills, commands, hooks), shared scripts in `bin/` that update with the plugin, and `templates/` that a skill copies into a project once.
- **Why:** Most reusable value in mature projects lives outside `.claude/`: test runners, git hooks, CI, release checks, site scaffolds. A plugin can carry scripts and templates, but not rule files or CLAUDE.md.
- **Instead of:** Plugins with agents and skills only, which left every project rebuilding its tooling.
- **Status:** active

## 2026-12-06: This repo runs on its own plugins

- **Decision:** `.claude/` holds only settings. Agents and hooks come from the repo's own plugins, enabled at project scope and loaded straight from `plugins/`.
- **Why:** Using the plugins daily is the fastest way to find what is wrong with them.
- **Instead of:** Hooks and agents copied into `.claude/` by a scaffolder.
- **Status:** active

## 2026-12-06: Keep project knowledge in a hub-and-spoke wiki

- **Decision:** Project knowledge lives in this wiki: one hub, one page per topic, this log, a lessons page and research notes with sources.
- **Why:** Knowledge spread over chat logs, memory and loose files is lost between sessions. One standard layout lets every session find it and lets a checker keep it honest.
- **Instead of:** Notes in personal memory, or one long notes file.
- **Status:** active

