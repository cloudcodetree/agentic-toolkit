---
description: Run the full pre-merge gate in order, tests, then lint and type checks, then the review board, and give one verdict.
argument-hint: "[git ref or range to diff against; default is the working tree]"
---

Run the pre-merge gate. Stop at the first red step. Fix nothing and merge nothing.

1. Find the commands. Read the test, lint and type-check commands from `CLAUDE.md`, the package manifest scripts, the task runner file or the CI config, in that order. If no test command exists, record a `major` finding and go on.
2. Tests: run the test command. If it fails, report the failing tests and stop with `VERDICT: fail`.
3. Lint and types: run each. If one errors, report the errors and stop with `VERDICT: fail`.
4. Review: run the review board on the same diff exactly as the `/review-board` command does, with `$ARGUMENTS` passed through.
5. Verdict: merge the gate results and the board's findings into one verdict.
   - `pass` or `pass with fixes`: tell the user to commit on a feature branch, not the default branch, and open a pull request. Do not merge.
   - `fail`: list exactly what must change, blockers first.

## Report

```
Tests: <command> -> <pass count>/<total>, <skips> skipped | not found
Lint:  <command> -> clean | <n> errors
Types: <command> -> clean | <n> errors | not found
Board: <seat verdicts and skipped seats>

severity | file:line | what is wrong | fix
...

Must fix before merge: <list>, or none
VERDICT: pass | pass with fixes | fail
```
