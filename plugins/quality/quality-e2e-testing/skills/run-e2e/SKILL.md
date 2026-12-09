---
name: run-e2e
description: Run the project's end-to-end scenarios in a real browser, have Claude judge every checkpoint screenshot, and publish one HTML report with a video of each run. Use when a user-visible change is ready to show, or when asked to "run e2e", "show me it working", or verify UI behaviour before calling it done.
---

# Run e2e

## When to use

- A change alters what a user sees or does, and it is ready to show.
- The user asks to run the e2e tests, see the app working, or get the report.

If the project has no `.claude/quality-e2e-testing.json`, use the `set-up-e2e` skill first.

## Inputs

- The change, and the scenarios that cover it (`e2e-select` lists them).
- `.claude/quality-e2e-testing.json`: the build command (`targets.local.build`) and its folder.

## Steps

1. Scenarios first. If the change alters what a user sees, its scenario is added or updated in the same change with the `write-e2e-scenario` skill. Update any `check` sentence the change makes untrue.
2. Build the app with the project's build command. Build again after every app change: the run serves the build, not the source.
3. Run `e2e-select` and read which scenarios the change touches, and which changed files no scenario covers. Name scenarios with `E2E_ONLY=a,b`. Use `E2E_ALL=1` only when the user asks for a full run.
4. Run `e2e-run` in the background, writing its log to a new file. Locally it is headed: a visible window, one scenario at a time, slowed by `E2E_SLOWMO` ms per action (default 300), opened behind the app in front on a Mac. `E2E_HEADLESS=1` matches a CI runner's timing. The run folder is emptied first; `--keep` keeps other scenarios' results.
5. A finished run is not a pass. Run `e2e-steps`. A step marked FAILED is a failure whatever the runner printed. A scenario that fails at its first step in under a second, or screenshots that do not match the change, mean another server holds the port: rerun with `E2E_PORT=<free port>`. Do not change code for that.
6. Judge once per batch of changes, not after every edit, because it costs tokens: `e2e-judge`. `E2E_JUDGE_MODEL` overrides the model; `--only a,b` judges named scenarios.
7. Report: `e2e-report`. Quote its count table. Exit 1 means certain bugs, scenario errors, unjudged rows or an untrusted canary. Say so, and do not call the run clean.
8. Publish. If the session has a tool that publishes a page from files on disk, publish the run folder: `report.html` as `index.html`, plus every screenshot and `.webm` video it links by relative path. Leave `trace.zip` out. Otherwise give the path to `report.html`.
9. For anything that is not a pass, use the `fix-e2e-findings` skill.

## Output

```
| e2e | count |
|---|---|
| certain bugs | n |
| doubts | n |
| passed | n |
| not judged | n |
| scenario errors | n |
| judge | trusted, untrusted or missing |

Doubts:
- <scenario> @<size> <check id>: <why>. Related to this change: yes or no.
Report: <link or path>
```

## Checks

- `e2e-steps` was read before the judge ran.
- The canary line says the judge's verdicts count. If it does not, no verdict from this run is trusted.
- The run is never called passing on a finished runner alone, only on the report's exit code 0.
