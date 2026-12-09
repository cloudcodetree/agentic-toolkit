---
name: record-decision
description: Add a dated entry to the project's decision log, newest first, with the decision, why, the options turned down and its status, and mark any entry it replaces. Use when a direction is chosen or reversed, a constraint is discovered, the user says "we decided", or an open action on the hub is settled by a choice.
---

# record-decision

## When to use

- A direction was chosen between real options.
- An earlier decision was reversed.
- A constraint was found that rules options out: a platform limit, a licence, a cost.
- An open action on the hub was closed by a choice.

Not for: how something works (its spoke), a lesson from a failure (record-lesson), a rule for every session (one line in `CLAUDE.md`, plus this entry for the why).

## Inputs

- The decision, in one sentence.
- Why: the reason and the evidence. If the user gave the reason, use their words. If no reason is known, ask once. Never invent one.
- The options turned down, each with why it lost.
- The date, `YYYY-MM-DD`, today unless the decision was made earlier.
- The entry it replaces, if any.

## Steps

1. Find the log: the page with `kind: decisions` in the wiki (listed in the index). Read its first entries to match their shape.
2. Search the log for an earlier entry on the same subject. If this reverses one, note its heading.
3. Insert the entry above the newest one, below the page's intro:

   ```
   ## YYYY-MM-DD: Short title of the decision

   - **Decision:** what was chosen.
   - **Why:** the reason and the evidence, with links to the spoke, research note or issue.
   - **Instead of:** each option turned down, and why it lost.
   - **Status:** active
   ```

4. If it replaces an entry, add one line to the old entry: `- **Status:** superseded by [YYYY-MM-DD: title](#anchor)`. Change nothing else in it.
5. Update the spoke the decision affects so the spoke states the new current truth, and link the entry from it.
6. If the decision is a rule every session must follow, add one line to `CLAUDE.md` that links the entry. Ask first if `CLAUDE.md` is not yours to edit.
7. Remove the hub's open action the decision settles. Update the hub's Status row if the decision changes it.
8. Run `kb-index` if a page was added, then `kb-check`.

## Output

- The new entry, as written.
- The other pages changed: the superseded entry, the spoke, the hub, `CLAUDE.md`.

## Checks

- `kb-check` shows no `log-order` or `log-entry` finding.
- The entry has a Why line with a reason, not a restatement of the decision.
- The affected spoke no longer states the old truth.
