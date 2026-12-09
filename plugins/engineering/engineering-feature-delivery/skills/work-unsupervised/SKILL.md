---
name: work-unsupervised
description: Rules for carrying a plan or goal through to a proven result without stopping to ask, while keeping shared work safe. Use when working through an approved plan or goal on your own, when tempted to ask "should I continue?", before claiming a change works, and when the same mechanism needs a third fix.
---

# Work unsupervised

An approved plan is permission to decide. Stopping to ask what the plan already allows wastes the owner's time. Claiming success without proof wastes it more.

## When to use

- Running a plan or goal that someone approved, with nobody watching.
- About to say something waits on a person.
- About to report that a change works.
- Fixing the same piece of code for the third time.

## Inputs

- The approved plan or goal, and the project's CLAUDE.md.
- A ledger: the plan file, or a notes section the project's CLAUDE.md names, where rulings and reviews are written down.

## Steps

1. **Find the route that needs nobody.** Before saying a step waits on a person (a sign-in, a tap, a window closed, a token), try the route that needs nothing from them: CI, an isolated copy, a retry, another tool. State a limit only after seeing it fail, and quote the failure.
2. **Rule and keep going.** A fork the plan does not settle is yours to decide. Write `Ruling: <what> - <why> - <cost if wrong>` in the ledger and continue. Report every ruling at the end. Stop only for a destructive act on something you did not make, a push or merge outside the project's normal flow, or a security-sensitive act.
3. **Research a fork the owner cannot judge.** Do not hand a design question to someone who has said they cannot weigh it. Research it, write a short note with the recommendation first, and continue from it.
4. **Never rewrite shared history.** No amend, reset or rebase of commits another session or person can see. Answer a failed gate with a new commit. Stage explicit paths, never everything at the root, and read the latest commit and `git status` for someone else's work first.
5. **Fetch the main branch before the proof, not at the landing.** Check what landed on the main branch since you started. If it touched the files you changed, rebase first, so the proof runs on what will land, and have the next review look at the join by name: what each side calls of the other.
6. **Review each plan's range as it is built.** When a plan's last task is committed, run an adversarial review on that range before the next plan starts. If the `quality-code-review` plugin is installed, use its `adversarial-reviewer`; otherwise review the diff yourself with the same stance. Fix a blocker or major with a failing test first, and review again until it passes. Write `Plan review: <verdict>` in the ledger.
7. **A green tick is not a pass.** Before claiming a test suite or an end-to-end run passed, list the failed steps from its own output, not its summary line. A manual "try it" step becomes an automated check in the same turn, wherever one can be written.
8. **Test a rule through the thing that runs it.** When a rule depends on when a hook, timer or event fires, the test drives that hook or timer, not the function inside it.
9. **A third patch to one mechanism means rebuild it.** When reviews keep finding new faults in the same piece, write the rule before the next round ("another major here means it is rebuilt, not patched") and keep it.

## Output

At the end of the plan or goal:

```
Done: <what now works, in one line each>
Rulings: <each ruling, one line>
Proof: <commands run and what they showed, failed steps listed>
Not done: <anything left, with why>
```

## Checks

- Every "this needs you" in the report quotes a failure from a route that was tried.
- Every ruling is in the ledger and in the report.
- No shared commit was rewritten.
- Every claim of a pass names the command and its failed-step count.
