---
name: review-legal-document
description: Run five independent adversarial reviews (legal, facts, reader, contacts, safety) on a document that gives legal information to a non-lawyer, then sort and apply the findings. Use when such a document has changed in substance and before it is delivered to anyone.
---

# Review a legal document

Five reviewers, each told to assume the author was wrong. One reviewer misses what it is not looking for, so each attacks one thing.

## When to use

- After any change of substance to a guide, letter or form a non-lawyer will rely on.
- Before the document is delivered, every time.

## Inputs

- The document's source files.
- The sources of truth, in order of authority: official records first, then the project's own timeline and facts notes, then material supplied by the people involved.
- The legal notes behind the rules and deadlines.
- The privacy rules for the matter: which names, places and numbers must never leave the machine.

## Steps

1. Start all five reviewers in parallel, each as a separate subagent with a fresh context. Give each the files to read, the privacy rules, and its brief:

   | Reviewer | Brief |
   |---|---|
   | Legal | For every deadline, clock, rule, consequence and number: open the primary source, quote the controlling text, count each deadline yourself. Verdict per statement: `CONFIRMED`, `WRONG`, `OVERSTATED` or `UNSUPPORTED`, with the fix and the source opened. Flag any advice that lets a deadline pass |
   | Facts | Check every date, name, number, address and described document against the sources of truth. Quote the document. Find contradictions between files. List the claims that rest only on what the people involved said |
   | Reader | Read as the intended reader. Find overwhelm, contradictions, undefined terms, hidden assumptions, and any place the reader would stop or lose trust. Count the actions asked for |
   | Contacts | Trace every contact line to a source and the date it was checked. Report dead, outdated or unsourced entries |
   | Safety | Find anything that exposes the reader, the subject, a witness or a helper. Check what goes through a channel a third party can read. Check file names and metadata |

2. Tell every reviewer the same three rules. They never put a name, place, date or case number from the matter into a web search, a URL or a form. They report and do not edit. Each ends with a ranked list.
3. Wait for all five before changing anything.
4. Sort each finding into one of three: fix now, log as unverified, or reject with a reason.
5. Apply the fixes to the source files and to the legal notes. Update the date each note was last verified.
6. Run the project's document checker again, if it has one, until it is clean.
7. Write the review log: date, version, findings by reviewer, what was rejected and why. The log is the proof that the gate ran.

## Output

```
| Reviewer | Findings | Fixed | Logged unverified | Rejected |
|---|---:|---:|---:|---:|
```

Then the rejected findings, each with its reason, and the list of claims that rest only on what the people involved said.

## Checks

- All five reviews ran on this version, not an earlier one.
- No finding was dropped without a recorded reason.
- Nothing from the matter appeared in a search, a URL or a form.
- The review log exists and names the version.
