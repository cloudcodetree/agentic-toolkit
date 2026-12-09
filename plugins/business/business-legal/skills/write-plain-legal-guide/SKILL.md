---
name: write-plain-legal-guide
description: Write legal information for a reader with no legal training who is under stress, as one short entry document with every claim sourced. Use when writing or changing a guide, letter, checklist or form that a non-lawyer will rely on to act in a legal matter.
---

# Write a plain legal guide

Write for one reader: frightened, tired, on a phone, with no legal training. If that reader cannot act on the first screen, the guide has failed, however accurate it is.

## When to use

- A guide, letter, checklist or form for someone facing a legal process.
- Any change to such a document after it has been reviewed.

## Inputs

- The facts, with the document each one comes from.
- The legal notes or sources behind every rule and deadline.
- Who will read it, and who else might see it: a shared phone, a monitored mailbox, a workplace or school that screens mail.
- The project's private list of names that must not appear, if it keeps one.

## Steps

1. Write one entry document. It is the only thing the reader must read. Everything else is a form or an appendix.
2. Order the entry document like this:
   1. **Today.** One job, with the address, the minutes it takes and the cost. It fits one phone screen.
   2. **This week.** The next two or three jobs, each with how long it takes.
   3. **What happened, in plain words.** The story before any legal term.
   4. **The words you will hear.** One term per line, one sentence each. Every legal term used anywhere is defined here.
   5. **What happens next, and why it takes this long.**
   6. **Who is doing what.** Named commitments, not hopes.
   7. **Dates.** The only dates table in the whole package. Each row has its source.
   8. **Keep this private.** The safety rules, once.
   9. **Later, not now.** One paragraph each.
   10. **Contacts you may use yourself.** One line each, with its source and the date it was checked.
   11. **What we are not sure about.** The last page: every assumption, every record not yet read, every "we think".
3. Match certainty to the source. Run the `check-legal-claim` skill on every rule, deadline and number.
4. Say what each action costs and how long it takes. Define a term the first time it appears.
5. Protect people. Name no one the reader does not need named: use a role, such as "the other party". Never name the person helping the reader. Use one placeholder wherever an address is needed.
6. Treat any channel a third party can read as public. Nothing about facts in dispute, witnesses, money or strategy goes through it.
7. Give files and document metadata neutral names. Never put a person's name in a file name.
8. Hold a budget: about 2,600 words for the entry document, about 7,000 for the whole package.
9. Before delivery, run the `review-legal-document` skill, apply or log every finding, then share through a private channel. Never use a public link.

## Output

- The entry document, in the order above.
- Forms and appendices as separate files.
- A short log: version, date, which reviews ran, what was rejected and why.

## Checks

- The first screen holds one job the reader can do today.
- There is exactly one dates table.
- Every legal term is defined. Every rule, deadline and contact has a source and a date.
- Nothing on the private names list appears anywhere.
- The document says it is legal information, not legal advice, and names who to ask.
