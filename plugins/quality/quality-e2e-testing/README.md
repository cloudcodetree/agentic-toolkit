# quality-e2e-testing

End-to-end tests for a web app, driven in a real browser and judged by Claude. A scenario is a JSON file of steps that act on the screen by the names a screen reader would say, and of `check` sentences that say what the screen should show. The runner plays each scenario at each window size it names against the app's production build, records a video, and takes a screenshot at every check. Claude then judges every screenshot against its sentence and the app's house rules, and one self-contained HTML report plays each video above its judged screenshots. Machine-proved bugs (a failed step, a console error, a request to an unplanned host) are kept apart from the judge's doubts, and a planted canary proves the judge can still say no.

```
claude plugin install quality-e2e-testing@agentic-toolkit
```

## Pieces

| Piece | Layer | Use |
|---|---|---|
| `skills/set-up-e2e` | skill | Copies the templates into a project, fills the settings, house rules and stand-ins, and proves the setup with one judged run. |
| `skills/write-e2e-scenario` | skill | Writes or updates a scenario, and sees it red once before keeping it. |
| `skills/run-e2e` | skill | Builds, runs what the change touches, reads the steps, judges, reports and publishes. |
| `skills/fix-e2e-findings` | skill | Works through a report: canary, certain bugs, scenario errors, unjudged rows, doubts. |
| `bin/e2e-run` | script | Runs the selected scenarios and the canary. Exits 0 whatever the app did; results are data. |
| `bin/e2e-judge` | script | One `claude -p` call per result folder, read-only and schema-bound, writing `verdicts.json`. |
| `bin/e2e-report` | script | Writes `report.html` and `summary.md`, drops clean traces, exits 1 unless the run is clean. |
| `bin/e2e-select` | script | Says which scenarios a change touches. `--check` reads every scenario and fails on stale `covers`. |
| `bin/e2e-steps` | script | One line per result: each step, and FAILED where one failed. |
| `bin/e2e-serve` | script | Serves the build on the configured port, for looking at it by hand. |
| `bin/e2e-issues` | script | Files certain findings as GitHub issues, one per signature, with the `gh` command line. |
| `bin/lib/` | library | The scenario reader, the web driver, findings, judge prompt and schema, report, selection, server. |
| `templates/dot-claude/quality-e2e-testing.json` | template | The project's settings. |
| `templates/e2e/` | template | A first scenario, the judge's house rules, a stand-in module, an init script, and a `.gitignore` for `out/`. |
| `templates/dot-github/workflows/e2e.yml` | template | Weekly full run on CI with the judge, the report as an artifact, and issues. |

## Setup

1. The project needs Node 20 or later and Playwright in its own `node_modules`: `npm install --save-dev @playwright/test`, then `npx playwright install chromium`. The scripts load Playwright from the project and say how to install it when it is missing.
2. The judge needs the `claude` command line on the `PATH`, signed in. `E2E_CLAUDE` names another command.
3. Ask Claude to set up e2e. The `set-up-e2e` skill copies the templates once and never overwrites a file.
4. Outside a Claude Code session, put the plugin's `bin/` folder on the `PATH` to run the scripts by hand. The CI workflow fetches them itself.

What a project gets on day one: `e2e/scenarios/home.json`, which checks the first screen at a phone's size and a desktop's, the canary, and a report with videos. `e2e/out/` holds each run and is ignored by git.

## Settings

`.claude/quality-e2e-testing.json`. A missing key keeps its default. `sizes` and `targets` replace the defaults whole.

| Key | Default | Meaning |
|---|---|---|
| `appName` | `"the app"` | The app's name in the judge's prompt. |
| `dir` | `"e2e"` | The e2e folder: `scenarios/`, `judge-rules.md`, stand-in, init scripts, `out/`. |
| `port` | `4173` | Where the build is served. `E2E_PORT` overrides. A busy port stops the run. |
| `baseRef` | `"origin/main"` | What a change is measured from. `E2E_BASE` overrides. |
| `sourceGlobs` | `["src/**"]` | Source files that should be covered. Changed ones no scenario covers are named at the start of a run. |
| `locale` | `"en-US"` | The browser's language, so scenarios read the same words on every machine. |
| `sizes` | phone, landscape, tablet (touch), medium, wide | Windows by name: `{ "width", "height", "touch" }`. |
| `targets` | `{ "local": { "serve": "dist", "build": "npm run build" } }` | `serve` a built folder, or `baseURL` a deployed app. Optional `start` path and `allow` (host names the page may reach). `E2E_TARGET` picks one. |
| `browserArgs` | `["--mute-audio"]` | Chromium flags, for example fake media devices. |
| `permissions` | `[]` | Browser permissions granted, for example `["microphone"]`. |
| `initScripts` | `[]` | Scripts in the e2e folder run in the page before the app, for fake sign-in state. They read `window.__e2e`. |
| `standin` | `""` | A module in the e2e folder that exports `HOSTS` and `answer()`. Requests to any other outside host are refused and reported. |
| `buildMark` | `null` | `{ "file", "build" }`: the build writes that file, and the run refuses a build without it or of another flavour. |
| `timeoutMs` | `240000` | Longest one scenario at one size may run. |
| `canary.steps` | `[]` | Steps that get past the first screen before the two planted checks. |
| `canary.size` | `phone`, else the first size | The window the canary runs in. |
| `canary.falseSentence` | a red banner sentence | A check that is false on every screen. |
| `canary.rule` | overlap | `{ "sentence", "inject" }`: `overlap` lays a box over text, `divider` draws a grey line. Pick the one your house rules forbid. |
| `judge.model` | `"sonnet"` | The judge's model. `E2E_JUDGE_MODEL` overrides. |
| `judge.jobs` | `4` | Judge calls at once. `E2E_JUDGE_JOBS` overrides. |
| `judge.rules` | `"judge-rules.md"` | The house rules file in the e2e folder. |
| `judge.timeoutMs` | `300000` | Longest one judge call may run. A call is asked at most twice. |

Run switches: `E2E_ONLY=a,b`, `E2E_ALL=1`, `E2E_HEADLESS=1`, `E2E_SLOWMO` (ms per action when headed, default 300), `E2E_WORKERS` (headless, default 2), `E2E_CPU_SLOWDOWN=n`, `E2E_TIMEOUT_MS`, `E2E_OUT`, `E2E_SCENARIO_DIR`. `CI` set means headless.

## How a run is read

- `result.json` per scenario and size holds every step: its verb, label, time, whether it passed, and the console errors, page errors, refused requests and stand-in gaps seen during it. The run stops a scenario at its first failed step.
- Certain findings: `step-failed`, `page-error`, `console-error`, `crash`, `blank` (nothing with a name, role or heading for 5 seconds), `outside-request`. Notes: `scenario-error` (an ambiguous label), `standin-gap`. Doubts come only from the judge.
- The report exits 1 on any certain finding, scenario error or unjudged row, or when the canary is not trusted. Doubts alone exit 0: a person reads them.
- Another driver, such as a phone runner, can write the same `result.json` into `<run>/<id>/<driver>-<size>/`. Set `"skipped": "<why>"` for a size it cannot run, and `"traced": false` when it keeps no trace. The judge and the report read it unchanged.

## CI

The workflow template runs every scenario weekly when main has moved, on demand with chosen scenarios, and on a version tag. It fetches this plugin's marketplace to put `bin/` on the `PATH`: set `E2E_PLUGIN_REPO` in the workflow, and set the repository variable `E2E_PLUGIN_REF` to the full commit SHA to run. The job stops with a clear message when the variable is missing or is not a full SHA, so it never runs unreviewed code while it holds the judge's token and `issues: write`. The checkout does not keep its token (`persist-credentials: false`). Pin each action in the file by full commit SHA too: the template uses tags because a SHA cannot be looked up offline. Add the `CLAUDE_CODE_OAUTH_TOKEN` secret for the judge. The report is the run's `e2e-report` artifact, and certain findings become issues labelled `e2e`.
