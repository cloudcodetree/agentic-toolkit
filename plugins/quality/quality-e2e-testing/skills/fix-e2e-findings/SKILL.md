---
name: fix-e2e-findings
description: Read an e2e report and act on each item - certain bugs, scenario errors, the judge's doubts, unjudged rows and an untrusted canary - deciding for each whether the app, the scenario or the judge's house rules are wrong, then rerun only what changed. Use when e2e-report exits 1, the report shows doubts, or the user asks to fix what the e2e run found.
---

# Fix e2e findings

## When to use

- `e2e-report` exited 1, or listed doubts.
- The user hands over an e2e report and asks for fixes.

## Inputs

- The run folder (default `e2e/out/run`): `report.html`, `summary.md`, and per result `result.json`, `verdicts.json`, `check-NN.png`, the video and `trace.zip`.
- `e2e-steps`, which prints each result's steps with FAILED where one failed.

## Steps

1. Read `summary.md` and `e2e-steps`. Work in this order: an untrusted canary, certain bugs, scenario errors, unjudged rows, doubts.
2. Canary untrusted or missing: no verdict this run counts. Missing means the canary did not run or was not judged: rerun with it (`E2E_ONLY=<ids>,judge-canary`). Untrusted means the judge passed a check planted wrong: look at the canary's two screenshots. If the planted fault is not visible, fix `canary.steps` so they reach a page with content. Then judge again.
3. Certain bugs are machine-proved. For each:
   - `step-failed`: watch the video, then open the trace with `npx playwright show-trace <dir>/trace.zip`. A label the screen no longer carries is the scenario's fault only when the screen is right; a control that never appears is the app's.
   - `console-error`, `page-error`, `crash`, `blank`: the app's. Fix the code.
   - `outside-request`: the app called a host that is neither the app nor a stand-in. Add the host to `e2e/standin.mjs` with a fake answer, add it to the target's `allow` if the app owns it, or remove the call.
4. Scenario errors are the scenario's own mistakes: a label that means two things. Make it exact: a fuller label, `"in": "<test id>"` to look inside one region, or `"starts": true` used correctly.
5. Not judged: the judge's reply was unusable twice, or the judge never ran. Rerun `e2e-judge --only <id>`.
6. Doubts: read each `why` in `verdicts.json`, then look at the screenshot yourself. Decide one of three:
   - A real defect: fix the app.
   - A wrong sentence, claiming more than the screen can show at that size: correct the sentence, and add a step that shows the rest (a `swipe`, then a `check`).
   - A design exception the judge does not know: add one line to the "Not breaks, by design" list in `e2e/judge-rules.md`. That list is how the judge learns the app.
   The judge's verdicts vary between passes. A doubt that comes and goes on the same screen usually means a vague sentence: make it exact.
7. Rerun only what changed: build, `E2E_ONLY=<ids> e2e-run --keep`, `e2e-steps`, `e2e-judge --only <ids>`, `e2e-report`.
8. Stop after three rounds on the same item and ask the user one question about it.

## Output

```
<scenario> @<size> <finding or check id>: <kind> -> <fixed in app | sentence corrected | house rule added | scenario fixed> (<file:line>)
...
Rerun: <ids>. Report exit <code>. Canary <state>.
Open: <anything left, one line each>
```

## Checks

- Every certain finding has a code change or a stated reason it is the scenario's fault.
- No doubt was silenced by weakening a sentence until it says nothing.
- The final report's exit code is 0, or every remaining item is listed as open.
