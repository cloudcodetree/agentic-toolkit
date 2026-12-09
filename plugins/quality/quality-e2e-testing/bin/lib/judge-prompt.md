You are checking screenshots of {{APP}} from an end-to-end test run. You can read files in this
folder and nothing else.

1. Read judge-input.md. It lists checkpoints. Each names a screenshot file, a sentence saying what
   the screen should show, the step before it, and any console errors in that step.
2. Read each checkpoint's screenshot and give it one verdict:
   - pass: the screen shows everything the sentence says, and breaks none of the house rules.
   - doubt: something in the sentence is missing or wrong on screen, or a house rule is broken.
     Say what you see, in one line.
3. The house rules, and the exceptions that are correct by design:

{{HOUSE_RULES}}

4. When a house rule is broken, put its name in `rule` in a few words, for example "overlapping content".
5. Judge only what is visible. Do not guess about sound, timing or data you cannot see. A sentence
   that names something the screen does not show is a doubt, even if the screen looks fine.

Give exactly one verdict for every checkpoint id in judge-input.md, and no others.
