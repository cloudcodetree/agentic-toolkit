---
name: write-e2e-scenario
description: Write or update an end-to-end scenario file - steps that act on the screen by accessible names, and check sentences the screenshot judge holds each screen to - and see it red once before keeping it. Use when a user-visible change needs e2e coverage, a scenario's labels or sentences went stale, or the user asks for a new e2e test.
---

# Write an e2e scenario

## When to use

- A change alters what a user sees or does. Add or update its scenario in the same change.
- A run failed because a label or a check sentence no longer matches a correct screen.

## Inputs

- The change: the files it touches and what the user now sees.
- `e2e/scenarios/*.json` and `.claude/quality-e2e-testing.json` (sizes, targets).
- The screen's accessible names: the words a screen reader says for each control.

## Steps

1. Look for an existing scenario that drives the same screens (`grep -l` the old labels and words in `e2e/scenarios/`). Extend it, or add a file `e2e/scenarios/<id>.json` whose `id` is the file name.
2. Write the fields:

   | Field | Rule |
   |---|---|
   | `id` | the file name, lower-case letters, digits, dashes |
   | `title` | one sentence: what the scenario proves |
   | `sizes` | windows from the settings. A flow that differs on a wide window gets its own file |
   | `targets` | optional, default `["local"]` |
   | `covers` | globs of the source files the scenario drives. `*` stays in a folder, `**` crosses folders. Leave out files every screen uses, such as the theme |
   | `standin` | optional switches for the stand-in, such as `{ "fail": "status" }` |
   | `flags` | optional values `e2e/init.js` reads as `window.__e2e.flags` |
   | `steps` | the steps, at least one `check` |

3. Write the steps. Each has exactly one verb:

   | Verb | Value | Does |
   |---|---|---|
   | `tap`, `hold`, `drag` | label | click; press and hold `ms`; drag `to` a label or `by` pixels |
   | `type` | label | fill `text` into the field the label means (a select picks the option) |
   | `expect`, `gone` | label | wait until the label shows, or until no visible match remains |
   | `check` | sentence | settle 700 ms, screenshot for the judge |
   | `open`, `address` | `/path` | `open` goes to a path starting with one `/`, or a full URL on the app's origin; `address` waits until the path matches (`*` is one segment) |
   | `reload`, `back` | `true` | reload; browser back |
   | `title` | text | wait for the tab title |
   | `key` | key name | press a key, such as `Control+z` (Control, not Meta, so CI matches a Mac) |
   | `swipe` | up, down, left, right | wheel half a window; `up` moves the content up |
   | `size` | size name | reshape the window mid-run |
   | `still` | label | the label stays where it first stood |
   | `focusIn`, `focused` | test id; label | keyboard focus is inside that element; on that control |
   | `announced` | text | a live region holds the text |
   | `offline` | `true` or `false` | cut or restore the network |

   Modifiers: `starts` (the label is a prefix), `timeoutMs` (default 10000), `pauseMs`, `at` (0 to 1 across a tap or down a swipe), `twice` (double tap), `in` (a test id the label must sit inside), `files` (paths in `e2e/` a tap's file chooser receives).
4. Use labels a screen reader would say. The driver prefers a control by role and name, then a label, then visible text, and takes the match a finger would hit.
5. Put `"starts": true` on every `expect` or `gone` whose label is only the start of a longer name. Without it the match is exact, and a `gone` on part of a name passes on nothing.
6. Write each `check` as a full sentence of what the screen shows at that moment, only what is visible at that size. Do not claim rows the window cannot hold, or sound and timing.
7. Run `e2e-select --check`.
8. See it red: break one label, run `E2E_ONLY=<id> E2E_HEADLESS=1 e2e-run`, and confirm `e2e-steps` shows the step FAILED. Restore the label and run it green. Keep the scenario only after both.
9. When a change renames words on screen, `grep` the old words across `e2e/scenarios/`: scenarios that never named the file in `covers` break too.

## Output

```
Scenario <id>: <n> steps, <n> checks, sizes <list>, covers <globs>
Seen red: step <n> FAILED with the label broken. Green after restoring.
```

## Checks

- `e2e-select --check` exits 0.
- The scenario was seen failing with a broken label, then passing.
- Every check sentence has at least four words and describes only what is visible.
