# project-knowledge-base

One knowledge base per project, kept current by Claude: a hub page with the project's status and open actions, one page per topic, a decision log, a lessons page, research notes whose sources get re-checked, an unverified page for claims with no source, and an index a script writes. One written standard says where each fact goes: `CLAUDE.md` for rules every session follows, the wiki for knowledge, memory only for notes about one person. A checker holds the wiki to the standard, and an optional session-start brief shows what is open and what has gone stale.

```
claude plugin install project-knowledge-base@agentic-toolkit
```

## Pieces

| Piece | Layer | Use |
|---|---|---|
| `skills/use-knowledge-base` | skill | The standard (`standard.md`) and how to apply it: read the hub first, pick each fact's home, write pages with front matter and a hub link |
| `skills/set-up-knowledge-base` | skill | Create the wiki from `templates/` in a project that has none. Never overwrites a file |
| `skills/migrate-docs-to-knowledge-base` | skill | Convert an existing docs folder: plan first, then front matter, hub links, moves, link rewrites, and a proof that every original line survived |
| `skills/record-decision` | skill | Add a dated decision entry with why, and mark the entry it replaces |
| `skills/record-lesson` | skill | Put a hard-won lesson in its spoke and the lessons page, and turn it into a check or a `CLAUDE.md` line when it must hold |
| `skills/add-research-note` | skill | Write a research note whose findings each cite a source, or re-check a stale one |
| `skills/sync-hub` | skill | Update the hub's Status and Open actions after a chunk of work, then index and check |
| `bin/kb-check` | script | Report pages with no hub link, orphans, broken links and anchors, missing front matter, stale pages, unsourced research claims, logs out of order, a bad hub and an out-of-date index |
| `bin/kb-index` | script | Write the index page from every page's front matter. `--check` fails when it is out of date |
| `bin/lib/` | library | Settings, front matter, links, anchors and log entries, shared by the scripts above and the skills' scripts |
| `hooks/session-brief.py` | hook, SessionStart, off by default | Print the hub's open actions and the stale pages in one short block. `hooks/session-brief.sh` launches it and exits at once when the project has no settings file |
| `templates/wiki/` | template | The hub, decision log, lessons page and unverified page a new wiki starts with |
| `templates/pages/` | template | A topic spoke and a research note, copied by the skills when a page is added |
| `templates/dot-claude/project-knowledge-base.json` | template | The settings file, every default written out |
| `templates/claude-md-section.md` | template | The `CLAUDE.md` section that tells each session how to use the wiki |

## Setup

1. Have `node` 22 or later on the `PATH` for `kb-check` and `kb-index`. Have `python3` 3.9 or later only if you turn the session brief on. Nothing is installed and nothing uses the network.
2. In a project with no docs, run the set-up-knowledge-base skill. In a project with a docs folder, run migrate-docs-to-knowledge-base.
3. Run `kb-check` before each commit that touches the wiki, or in CI: it exits 1 on any error. `kb-check --strict` also fails on stale pages.

## Settings

`.claude/project-knowledge-base.json` in the project. Every key is optional. A key of the wrong type keeps its default, and `kb-check` reports it.

| Key | Default | Meaning |
|---|---|---|
| `wiki_dir` | `docs/wiki` | The wiki folder, from the project root |
| `hub` | `HOME.md` | The hub page, inside the wiki |
| `index` | `index.md` | The generated index page, inside the wiki |
| `stale_after_days` | `90` | A page whose `last_verified` is older is stale |
| `research_stale_after_days` | `30` | The same, for research notes |
| `max_page_lines` | `600` | A longer page gets a warning to split it |
| `ignore` | `[]` | Glob patterns, from the wiki folder, of Markdown files that are not pages, for example `["raw/**"]` |
| `default_owner` | `maintainer` | The owner written into new and migrated pages |
| `session_brief` | `false` | Turn the SessionStart brief on |

`kb-check` and `kb-index` find the project from the working directory: the nearest folder with the settings file, else the git root. `--dir <folder>` overrides the wiki folder. `KB_TODAY=YYYY-MM-DD` pins the date for both scripts and the hook.

## What kb-check does not do

- It does not fetch URLs. A source that moved is found by re-reading it, in the add-research-note skill.
- It reads claims in research notes as list items. A claim written as a paragraph is not checked.
- It cannot tell whether a page is true. `last_verified` is a promise that someone checked.
