---
name: check-legal-claim
description: Check a legal statement against its primary source before saying it, and match the wording to how certain the source is. Use when about to state a legal rule, deadline, consequence, odds, or what a court or regulator will do, in chat or in a document, and before advising that a deadline be allowed to pass.
---

# Check a legal claim

A legal statement is only as certain as the primary source behind it. Confident advice from memory is how a wrong deadline gets passed on.

## When to use

- Before stating a rule, a deadline, a consequence, or a number such as odds or a rate.
- Before calling something a ground, a claim or a second chance.
- Before telling anyone that a deadline can pass.

## Inputs

- The statement you are about to make.
- The project's legal notes or knowledge base, if it keeps one. The project's CLAUDE.md says where.
- The primary source: the statute, rule, regulation, contract clause or decision.

## Steps

1. Open the note that covers the point. If none covers it, research it into a note first, with the source URL. Do not answer from memory.
2. Quote the controlling text in your working notes. If the note only paraphrases, open the source and quote that.
3. Read how sure the note is, and any traps it lists.
4. Match your words to the source:

   | The source | Say it as |
   |---|---|
   | Clear text and a decision on point | A plain statement |
   | Clear text, no decision on point, or sources that disagree | "We think", "the rule allows", and name what is untested |
   | Thin, old, or no decision at all | A question for the lawyer, listed under "not sure" |

5. For a deadline, count the days yourself, from the event that starts the clock, using the rule's own counting method. Write the arithmetic down.
6. For a number, cite where it comes from and say what it measures. A rate for one category is not a rate for another.
7. Never advise that a deadline pass. The advice is: ask the lawyer of record today, in writing, and record the answer. A step taken in time usually costs nothing on later clocks. Whether it has a basis turns on the record, which the lawyer has and you may not.
8. If this check overturns something already said, say so plainly in the next message, and fix the note or file that carried the error.

## Output

The statement, worded to its certainty, with the source beside it:

```
<statement> [source: <citation or URL>, read <date>]
```

Deadlines add the count: `<start date> + <n> days, counted by <rule> = <deadline>`.

## Checks

- Every legal statement has a source you opened in this session.
- No statement is more certain than its source.
- Every deadline shows its arithmetic.
- Nothing says or implies that a deadline may pass.
- The text states that it is legal information, not legal advice, wherever a reader could act on it.
