---
name: sync-hub
description: Bring the wiki hub up to date after a chunk of work: Status rows that state checkable facts, open actions ticked off or added with owner and date, new spokes mapped, then the index regenerated and kb-check run. Use when a change ships, a deploy or a session's task finishes, or the hub's state no longer matches the repository.
---

# sync-hub

## When to use

- After each chunk of work: a commit, a deploy, a migration run, a test run that settles something. Not batched at the end of a session: detail is lost.
- When the hub's Status or Open actions disagree with the code, the issue tracker or what the user just said.
- At the end of a session, as a last check that every chunk was recorded.

## Inputs

- What changed since the hub was last updated: the commits (`git log` since the hub's `last_verified`), the session's work, the user's words.
- The hub: `HOME.md` in the wiki folder, or `hub` in `.claude/project-knowledge-base.json`.

## Steps

1. Read the hub's Status table and Open actions.
2. List what this chunk changed: features that now work, things now broken, decisions made, actions finished, new work found.
3. Update the Status rows the chunk touched. State a fact a reader can check ("Exports run nightly on CI", "Login fails on the staging build: issue 41"). Set the Updated column to today. Add a row for a new area.
4. Open actions:
   - remove each finished action. If it settled a choice, record it with the record-decision skill;
   - add each new action as `- [ ] action (owner, added YYYY-MM-DD)`. One action per line, each small enough to start;
   - an action that waits on something names what it waits on.
5. Add a Spokes row for every page created in this chunk. Move a page that stopped being current to the History table and set its `status: historical`.
6. Check that every decision and lesson from this chunk has its entry. If not, write them now.
7. Set the hub's `last_verified` to today.
8. Run `kb-index`, then `kb-check`. Fix every error. For each `stale` warning, re-check the page or add an open action to re-check it.
9. Commit the hub with the work it describes.

## Output

A short report, then the hub diff:

```
Status: <rows changed>
Done: <actions removed>
New: <actions added>
kb-check: <final line>
```

## Checks

- Every Status row is a fact, dated today or earlier, that the repository or a run can confirm.
- No finished action remains open, and no action lacks an owner and a date.
- `kb-check` prints `0 errors`.
