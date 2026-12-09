---
description: Run several independent reviewers on one diff in parallel and merge their findings into one ranked report with one verdict.
argument-hint: "[git ref or range to diff against; default is the working tree]"
---

Convene the review board on the current change. Review only. Fix nothing.

1. Get the diff. With no argument run `git diff HEAD` and `git diff HEAD --stat`. With an argument run `git diff $ARGUMENTS` and `git diff $ARGUMENTS --stat`. If the diff is empty, say so and stop.
2. Pick the seats from the changed paths. This plugin's agents are dispatched as `quality-code-review:<agent>`.
   - `code-reviewer`: always.
   - `security-reviewer`: always.
   - `qa-verifier`: always. It runs the tests.
   - `adversarial-reviewer`: always.
   - `frontend-reviewer`: only if UI files changed.
   - Architecture: if the `engineering-feature-delivery` plugin is installed, its architecture reviewer, for new modules, new dependencies or changed boundaries. Otherwise skip.
   - Legal: if the `business-legal` plugin is installed, its legal reviewer, when the diff touches data collection, scraping, personal data, licences or terms. Otherwise skip.
   - Cost: if the `business-startup-team` plugin is installed, its cost or budget reviewer, when the diff adds or changes paid API calls, model calls or infrastructure. Otherwise skip.
3. Dispatch every chosen seat in one message, in parallel. Give each the diff, the list of changed files, and this instruction: review only your area, use the finding format and verdict line from your own definition.
4. Collect the replies. Drop exact duplicates. When two seats report the same defect, keep the clearer one and list both seats.
5. Rank: blockers first, then majors, then minors.
6. Set the board verdict: `fail` if any seat reported a blocker that stands, `pass with fixes` if only majors or minors remain, `pass` if no findings.

## Report

```
Seats: <seat> <verdict>, ... | skipped: <seat> (<reason>), ...

[seat] severity | file:line | what is wrong | fix
...

Checks run: <seat>: <command> -> <result>
VERDICT: pass | pass with fixes | fail
```

List every skipped seat with its reason: "plugin not installed" or "not relevant to this diff".
