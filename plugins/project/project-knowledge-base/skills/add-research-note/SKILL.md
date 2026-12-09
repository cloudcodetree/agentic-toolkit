---
name: add-research-note
description: Write or re-check a research note in the project wiki: one question, findings that each cite a source, a confidence level and a last_verified date, with unsourced claims sent to the unverified page. Use when outside facts need recording (docs, vendors, laws, prices, studies), when a subagent returns research, or when kb-check flags a research note as stale.
---

# add-research-note

## When to use

- A session gathered outside facts the project will rely on: documentation, vendor limits, prices, studies, laws, reports from practitioners.
- A subagent returned a research report. The report is raw material. The note is the deliverable.
- `kb-check` warns that a research note is stale.

## Inputs

- The question the note answers, in one line.
- The sources, each with a URL and the date it was read. With no network, work only from sources already in hand and say so in the note.
- The raw material: search results, fetched pages, a subagent's report.

## Steps

New note:

1. Check the index for a note on the same question. Extend it rather than start a second one.
2. Copy `${CLAUDE_PLUGIN_ROOT}/templates/pages/research-note.md` to `research/<question-in-a-few-words>.md` in the wiki. Fill `owner`, `last_verified` (the day the sources were read), the hub link's relative path, and `sources` with every URL the findings cite.
3. Write `## Summary`: the answer in three to five sentences, and how strong the evidence is.
4. Write `## Findings`: one list item per claim, each citing its source with a link or a key such as `[3]` from the Sources list. Mark the kind of evidence when it matters: official documentation, a measurement, one person's report, a search snippet.
5. Move every claim you cannot source to the unverified page, one line each, with where it was seen and the date. Never leave it in the note.
6. Put your own reasoning under `## Inferences` if the note needs it, never inside Findings.
7. Set `confidence`: `high` for primary sources read in full and in agreement, `medium` for mixed or partly read sources, `low` for anecdote, secondary write-ups or snippets.
8. Write `## Open questions` and `## Sources`.
9. Add a row to the hub's Spokes table. If a finding changes how the project works, update that spoke and link the note from it.
10. Run `kb-index`, then `kb-check`.

Re-check a stale note:

1. Re-read every source in `sources`. A source that moved or vanished is a finding: say so, and find a replacement or drop the claims that rested on it.
2. Correct the findings that changed. Note what changed in one line under Summary, with the date.
3. Update `last_verified` to today only after every source was re-read. If some could not be read, leave the date and add an open action naming them.
4. Run `kb-check`.

## Output

- The note's path, its confidence and its source count.
- The lines added to the unverified page, if any.
- For a re-check: what changed, or "no change", and the new `last_verified`.

## Checks

- `kb-check` shows no `unsourced` finding for the note.
- Every URL in a finding is also in `sources`, or in the Sources list.
- `last_verified` is a day the sources were actually read.
