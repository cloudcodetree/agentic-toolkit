# The knowledge-base standard

One model for every project: a hub, one page per topic, a decision log, a lessons page, research notes with sources, an unverified page and a generated index. `kb-check` enforces the parts a script can see. This file is the rest.

## Where each fact goes

| Fact | Home | Never |
|---|---|---|
| A rule every session must follow | `CLAUDE.md`, one line, linking the page that says why | Only in the wiki, where a session may not read it |
| How something works now | The topic spoke | The decision log |
| A choice made, reversed, or a constraint found | A dated decision-log entry, with why | Only in a commit message |
| Something learned the hard way | The spoke it concerns, plus a lessons entry that links it | A chat that ends with the session |
| An outside fact | A research note with sources, `last_verified` and `confidence` | A spoke, unless it cites the note |
| A claim with no source yet | The unverified page | Any main page |
| Project state and what is open | The hub's Status and Open actions | Scattered TODO lines in spokes |
| A note about one person: their preferences, their machine | That person's memory | The wiki or `CLAUDE.md` |
| A subagent's report, a scrape, a transcript | Raw material: a scratch folder, or a gitignored `raw/` folder the settings ignore | A page. The page you write from it is the deliverable |
| How a decision was reached | A history page, the decision log, git | A spoke's current text |

A spoke states current truth. When it stops being true, change the spoke and add a decision entry. Do not keep the old text in the spoke.

## Pages

Every page is Markdown in the wiki folder (default `docs/wiki/`, set by `wiki_dir` in `.claude/project-knowledge-base.json`). New page names are lowercase with hyphens. A migrated page keeps its name when something outside the wiki refers to it.

Every page except the index starts with front matter:

```
---
kind: topic
owner: maintainer
status: current
last_verified: 2026-01-31
sources: []
---
```

| Field | Rule |
|---|---|
| `kind` | `hub`, `topic`, `research`, `decisions`, `lessons`, `history`, `unverified` or `index` |
| `owner` | The role that keeps the page true. A role, not a person's name, in a shared repository |
| `status` | `current` (true now), `draft` (being written) or `historical` (a record of the past) |
| `last_verified` | `YYYY-MM-DD`: the day someone checked the page against its sources or the code. Editing a page is not verifying it |
| `sources` | Required on `topic`, `research` and `history`. A list of URLs or repository paths. `[]` when the page rests on the code itself |
| `confidence` | Required on `research`: `high` (primary sources, checked), `medium` (mixed, or partly read), `low` (anecdote, secondary, or snippets) |
| `attribution` | Optional on `research`. `page` means the note's method line names its whole source set and its items carry no citation each. Use it only when that is true. `kb-check` then checks only that `sources` holds a URL |

Every page except the hub links back to the hub, near the top: `Back to the [hub](HOME.md).` with the right relative path. Every page is linked from at least one other page, normally the hub's Spokes table. The index does not count.

## The hub

The hub (default `HOME.md`) has, in this order:

1. One paragraph: what the wiki covers.
2. `## Status`: a table with one row per area. Columns: Area, State, Next step, Updated. State is a fact, not a mood: "Login works with magic links", not "going well".
3. `## Open actions`: a checklist. One action per line, each with an owner and the date added: `- [ ] Do the thing (owner, added 2026-01-31)`. A done action is removed. If it settled something, it becomes a decision entry.
4. `## Spokes`: a table of every spoke with one line on what lives there. Group rows with a bold label row when the table passes about fifteen rows.
5. `## History`: the history pages, if any.

Update the hub after each chunk of work, in the same commit as the work: a status row, an action ticked off, an action added. Do not batch it to the end of a session: detail is lost.

## Topic spokes

One topic per page. Shape, from `templates/pages/topic.md`:

- A paragraph on what the page covers and which spoke covers the neighbouring topic.
- `## How it works`: current truth. A fact that was measured or tried says when and on what ("Verified 2026-01-31 on the staging database"). A fact read from code names the file.
- `## Traps`: facts worth not re-learning. What failed, what misled, what only showed in a real run. One item each, dated.
- `## Known gaps`: what is not built, not tried or not verified. An item here is open, not true.

Split a spoke before it passes `max_page_lines` (default 600) or a second topic.

## Decision log

Newest first. One entry per decision. An entry is never rewritten. A reversal is a new entry that names the one it replaces.

```
## 2026-01-31: Short title of the decision

- **Decision:** what was chosen, in one sentence.
- **Why:** the reason, and the evidence behind it.
- **Instead of:** the options turned down, and why each lost.
- **Status:** active, or superseded by [2026-02-14: title](#2026-02-14-title)
```

When the log passes about 1,500 lines, move the oldest year to a history page (`decisions-2025.md`, kind `history`) and link it from the hub.

## Lessons

Newest first. A lesson is the general rule drawn from something that went wrong or cost time twice.

```
## 2026-01-31: Short title

- **What happened:** the event, in one or two sentences.
- **Lesson:** the rule, written so it applies next time.
- **Changed:** the spoke, CLAUDE.md line, check or test that now carries it, as a link.
```

The lesson's detail lives in the spoke it concerns. The lessons page is the dated list that points there. A lesson every session must act on also becomes one line in `CLAUDE.md`.

## Research notes

One question per note, under `research/` in the wiki. Shape, from `templates/pages/research-note.md`: Summary, Findings, Open questions, Sources.

- Every finding is one list item that cites its source: a link, a URL, a footnote, or a source key such as `[3]` or `[S2]` that the Sources list or the method line defines. A lead-in line that cites, right above a list, covers that list. A citing parent item covers its children.
- `kb-check` reads the list items under headings named Findings, Evidence or Claims. A note with no such heading has every list item read, except under Summary, Takeaway, Inferences, Method, Gaps, Open questions and Sources.
- The note's own reasoning goes under a heading named Inferences or Summary, never mixed into Findings.
- A claim with no source goes on the unverified page.
- Mark the evidence: official documentation, a measurement, a single report, a search snippet. `confidence` sums it up.
- `last_verified` is the day the sources were last read. A note past `research_stale_after_days` (default 30) is stale: re-read its sources, fix what changed, then update the date. Re-reading is the check. Changing the date without re-reading is a false record.

## Unverified page

One claim per line, with where it was seen and when. Nothing on it is current truth and no spoke cites it. A claim leaves the page when it gets a source (it moves to a note or a spoke) or proves false (it is deleted, and a lesson records it if it misled someone).

## Index

`kb-index` writes the index page (default `index.md`) from the front matter of every page. Never edit it by hand. Run `kb-index` after adding, moving or retitling a page. `kb-check` fails when the index is out of date.

## Freshness

`kb-check` warns about a page whose `last_verified` is older than `stale_after_days` (default 90), or `research_stale_after_days` (default 30) for research notes. History pages, the decision log and the lessons page are not checked for age: they record the past.

## What kb-check reports

| Rule | Severity | Meaning |
|---|---|---|
| `front-matter` | error | Front matter missing, unreadable, or a field missing or invalid |
| `hub` | error | No hub page |
| `hub-link` | error | The page has no link back to the hub |
| `orphan` | error | No page but the index links here |
| `broken-link` | error | A relative link points at a missing file or a missing heading |
| `unsourced` | error | A research note without a source URL, or a finding without a citation |
| `hub-shape` | error | The hub lacks Status (with a table), Open actions or Spokes |
| `log-order` | error | Log entries not newest first |
| `log-entry` | error or warning | An entry heading without a date (error); a decision that does not say why (warning) |
| `index` | error | The index is missing, hand-made, or out of date |
| `stale` | warning | Past the freshness limit |
| `long-page` | warning | Longer than `max_page_lines` |
