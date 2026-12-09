---
name: use-knowledge-base
description: Apply the knowledge-base standard when reading or writing any page of the project wiki: where each fact goes (CLAUDE.md, wiki or memory), page front matter, the hub, spokes, logs, research notes and the generated index. Use when a session starts work that depends on project state, when about to write project knowledge anywhere, or when unsure where a fact belongs.
---

# use-knowledge-base

## When to use

- At the start of work that depends on the project's state: read the hub first.
- Before writing any project fact, to pick its home.
- When a page is created, moved, renamed or retitled.
- When a subagent returns a report that holds project knowledge.

## Inputs

- The wiki folder: `wiki_dir` in `.claude/project-knowledge-base.json`, default `docs/wiki/`. No wiki yet: use the set-up-knowledge-base skill. A docs folder that predates the model: use the migrate-docs-to-knowledge-base skill.
- The full standard: `${CLAUDE_SKILL_DIR}/standard.md`. Read it once per session before the first write.

## Steps

1. Read the hub's Status and Open actions. Say in one line what state they describe before acting on it.
2. Pick the home for each fact with the table in `standard.md`, "Where each fact goes". The short form:
   - a rule every session must follow: `CLAUDE.md`, one line, linking the page with the why;
   - how something works now: its topic spoke;
   - a choice made: the decision log (record-decision skill);
   - something learned the hard way: its spoke and the lessons page (record-lesson skill);
   - an outside fact: a research note with sources (add-research-note skill);
   - a claim with no source: the unverified page;
   - a note about one person: that person's memory, never the wiki.
3. Write the page or entry. A new page starts from `${CLAUDE_PLUGIN_ROOT}/templates/pages/`, has full front matter, links back to the hub with the right relative path, and gets a row in the hub's Spokes table.
4. Treat a subagent's report as raw material. Read it, check what you can, and write the page. Never commit the report as a page.
5. Change a spoke's text when its truth changes. Put the history in a decision entry, not in the spoke.
6. Run `kb-index`, then `kb-check`. Fix every error before the commit. Warnings name pages to re-check: re-check them or add an open action.
7. Commit the wiki change with the work it describes.

## Output

- The page or entry, in its home, with front matter.
- `kb-check` output ending in `0 errors`.

## Checks

- `kb-check` prints `0 errors`.
- `kb-index --check` prints `is current`.
- Every new fact is in exactly one home. A rule in `CLAUDE.md` links to its page instead of repeating the page.
- No page cites the unverified page as support.
