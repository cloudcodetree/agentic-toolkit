---
name: record-lesson
description: Record something learned the hard way: put the detail in the spoke it concerns, add a dated entry to the lessons page that links there, and turn it into a CLAUDE.md line, a check or a test when it must hold every time. Use when a reviewer finds a real problem, a bug shows only in a real run, an API does not behave as documented, or a step costs time twice.
---

# record-lesson

## When to use

- A reviewer found a real problem that the next change could repeat.
- A bug only showed on real hardware, real data or a real account.
- A tool, API or platform did not behave as its documentation said.
- The same mistake or the same slow detour happened twice.
- The user corrects an approach and says why.

Not for: a choice between options (record-decision), an outside fact with sources (add-research-note).

## Inputs

- What happened, in one or two sentences, with the date.
- The general rule drawn from it, written so it applies next time.
- The spoke it concerns. If none fits, the lesson may show that a spoke is missing.

## Steps

1. Write the rule in general terms. "The parser drops the last row when the file has no trailing newline" beats "fixed the parser bug".
2. Add the detail to the spoke it concerns, under `## Traps`: what happened, how it showed, how to avoid it, the date. Create the section if the spoke lacks it.
3. Find the lessons page: the page with `kind: lessons`. Insert the entry above the newest one:

   ```
   ## YYYY-MM-DD: Short title

   - **What happened:** the event.
   - **Lesson:** the rule.
   - **Changed:** [the spoke](path.md#traps), and any check, test or CLAUDE.md line that now carries it.
   ```

4. Decide how hard the rule must hold:
   - Must hold every time and a script can see it: propose a check or a test. A test beats a line of prose.
   - Must hold every session and only judgement can apply it: propose one line in `CLAUDE.md` that links the entry.
   - Useful to know: the spoke and the entry are enough.
5. Make the change from step 4 when it is in scope. Otherwise add it to the hub's Open actions.
6. Run `kb-check`.

## Output

- The lessons entry and the spoke section, as written.
- The check, test or `CLAUDE.md` line proposed or made.

## Checks

- The entry's Changed line links a page or file that now carries the rule.
- `kb-check` shows no `log-order` finding.
- The rule reads as general guidance to someone who never saw the incident.
