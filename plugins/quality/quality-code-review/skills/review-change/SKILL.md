---
name: review-change
description: Review a working-tree diff, commit range or pull request by trying to break it with concrete scenarios, then optionally fix what survives. Use when asked to review, check or prepare a change for merge, or before pushing, and one reviewer is enough.
---

# Review a change

Try to break the change. Findings matter more than a summary.

## When to use

- The user asks to review, check or sanity-test a change.
- Before a push or merge, when one careful reviewer is enough.
- When asked to "review and fix".
- For several reviewers on one diff, use the `/review-board` command instead. For a full pre-merge gate with tests, use `/ship-check`.

## Inputs

- Target: nothing (the working tree), a commit range, a branch or a pull request.
- Mode: review only (default) or review and fix.
- Project rules: `CLAUDE.md`, rules files it points to, and `.claude/quality-code-review.md` if present.

## Steps

1. Get the change. For the working tree run:

   ```bash
   git status --short
   git diff --no-ext-diff
   git diff --cached --no-ext-diff
   ```

   For a range run `git diff <range>` and `git log --oneline <range>`. For a pull request diff its branch against its base.
2. Read the project rules. Note the paths the project marks as hot, protected or high-risk, and any behavior it calls settled. If there are no written rules, use the attack list in the `adversarial-reviewer` agent and the patterns in neighboring code.
3. Read enough surrounding source to trace ownership, threads, callbacks and state changes for each hunk.
4. Attack each hunk. Look hardest at:
   - work on a hot or real-time path
   - publish and retire lifetime across threads
   - async callbacks that land after their owner is gone or after the data changed
   - empty hit rects, gesture shadowing and overlay paint order in UI
   - optional services or callbacks called without a check
   - two kinds of data confused for each other
   - unbounded network or cache data
   - secrets or tokens read, compiled in or logged
   - new source files missing from a build target
   - behavior a fast headless test could cover but no test does
5. Write each candidate as a scenario: inputs or state, then the wrong outcome. Drop it if you cannot.
6. Try to refute each one. Read the guard, the caller, the test. Drop a defect that existed before this change.
7. Run focused checks that confirm or refute a finding: one test, a type check, a grep.
8. Review only: stop here and report. Do not edit code.
9. Review and fix:
   1. For each surviving finding in a layer that can be tested headless, write a test that fails on the current code.
   2. Make the smallest fix that turns it green.
   3. Run the affected tests.
   4. Review the new diff again from step 4.
10. Run inline, or as one `adversarial-reviewer` agent. Pick `opus` when the diff touches a hot path, concurrency or security, `sonnet` otherwise. A panel of reviewers is the `/review-board` command, not this skill.

## Output

Findings first, ordered by severity:

```
severity | file:line | what is wrong. Scenario: inputs or state -> wrong outcome | fix
```

Then:

```
Checks run: <command> -> <result>
Needs device or manual check: <item>, or none
Fixed: <finding> -> <test added>, only in review-and-fix mode
VERDICT: pass | pass with fixes | fail
```

Severities are `blocker`, `major`, `minor`. `fail` means a blocker survived refutation. If nothing survived, say so in one line. Do not invent filler.

## Checks

- Every finding has a file:line, a scenario and a fix.
- No finding blames the change for code it did not touch.
- At least one command was run, or the report says why none could be.
- The last line is a verdict in the exact form above.
- In fix mode, each fix has a test that failed before it and passes after.
