---
name: migrate-docs-to-knowledge-base
description: Convert an existing docs folder into the hub-and-spoke knowledge base without losing content. Shows the plan first, then adds front matter and hub links, moves or renames pages on request, rewrites links, creates the missing hub and logs, and proves every original line survived. Use when a project already has docs, a wiki or notes to bring into the model.
---

# migrate-docs-to-knowledge-base

## When to use

- A project has a `docs/` folder, a wiki or a notes folder that predates the model.
- A wiki exists but its pages lack front matter, hub links or an index.

## Inputs

- `source`: the folder to convert, relative to the working directory.
- `to`: where the wiki should live. Default: the source folder itself, so nothing moves.
- `rename`: lowercase the file names and turn spaces and underscores into hyphens. Off by default. Leave it off when other files, tools or rules refer to the pages by name.
- A clean working tree. Commit or stash first, so git holds the originals.

## Steps

1. Plan, which changes nothing: `node scripts/migrate.mjs plan <source> [--to <dir>] [--rename] --out <scratch>/plan.json` (in this skill's folder: `${CLAUDE_SKILL_DIR}/scripts/migrate.mjs`). Save the plan outside the project.
2. Read the first 30 lines of every page whose note says to check it, and of every page the script called `topic`. A file name is not proof: a page named "lessons" may describe a product feature. Correct each `kind` in the plan JSON:
   - `history` for a dated record that is no longer current (a retired design, an old roadmap, a handoff). Its `status` becomes `historical`.
   - `research` for outside facts with URLs. Set `confidence` from the evidence the page itself describes. Check `sources`: the script lists the five most cited URLs.
   - `decisions` and `lessons` for dated logs.
3. For a research page whose method line names its whole source set, but whose items do not each cite, you may set `"attribution": "page"`. Say so in the hub's Open actions, with the count of items to cite.
4. Show the user the plan table: every page, where it goes, its kind, and the notes. Wait for a yes. Moving pages that other files link to needs those files fixed too: list them with a search for each old path outside the folder.
5. Optional dry run: `node scripts/migrate.mjs apply <plan.json> --dry-run`. It proves no line would be lost and writes nothing.
6. Apply: `node scripts/migrate.mjs apply <plan.json>`. It refuses to start if a target exists or a source is gone. It checks that every non-blank line of each original appears, in order, in its new page, with only link targets changed, before it writes anything. It deletes an original only after the new copy is written and checked again.
7. Write the hub's Status rows and Open actions from what the pages say is current and open. Carry open items from old roadmaps or handoffs into Open actions, worded as they were, with a link back.
8. If the wiki is not `docs/wiki`, or the hub is not `HOME.md`, set `wiki_dir` or `hub` in `.claude/project-knowledge-base.json`, as the plan's notes say.
9. Run `kb-index`, then `kb-check`. Fix errors in the pages the migration created or changed. A finding in an original page's own content (a dead link, a log out of order, an uncited claim) is reported to the user as an open action, not silently rewritten.
10. List every path that moved, so references outside the wiki can be fixed.

## Output

- The plan table, before any change.
- After apply: pages updated, moved and created, then `kb-check` output.
- The list of moved paths.

## Checks

- `apply` printed no "would be lost" line.
- `git diff --stat` shows additions in the pages, and no deletions beyond changed link targets.
- `kb-check` prints `0 errors`, or every remaining error is a reported finding in original content.
- Every original page appears in the hub's Spokes or History table.
