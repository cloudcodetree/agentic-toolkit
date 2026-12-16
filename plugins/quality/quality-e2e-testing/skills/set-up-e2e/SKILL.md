---
name: set-up-e2e
description: Set up browser end-to-end tests with an AI judge in a web project - settings, first scenarios, house rules for the judge, stand-ins for third-party hosts, and an optional CI workflow - then prove it with one judged run. Use when a project has no e2e folder yet, or asks to "add e2e tests", "test the app in a real browser", or "set up the screenshot judge".
---

# Set up e2e

## When to use

- The project builds a web app and has no `.claude/quality-e2e-testing.json` or `e2e/` folder.
- The user asks for end-to-end tests that drive the real built app and judge screenshots.

Not for unit tests, and not for a dev server: the run serves the production build.

## Inputs

- The project's CLAUDE.md, README, `package.json` and build config.
- The design rules, wherever the project keeps them (CLAUDE.md, a design or style doc).
- The source, to find every third-party host the app calls and where it keeps sign-in state.

## Steps

1. Read the project. Write down: the build command and its output folder, the dev and preview ports already in use, the default branch, every third-party host the app calls (search the source for `fetch(`, `https://` and API client setup), how sign-in state is stored, and any test tooling already present.
2. Check that Playwright is in the project: look for `@playwright/test` or `playwright` in `package.json`. If it is missing, say that installing needs the network, then run `npm install --save-dev @playwright/test` and `npx playwright install chromium`. Never install anything into the plugin.
3. Copy the templates. Run `node <this skill's folder>/scripts/copy-templates.mjs --dry-run` from the project root and show the list. Add `--no-ci` when the project does not use GitHub Actions. Then run it without `--dry-run`. It never overwrites a file: an existing one is kept, or written beside as `<name>.new` with `--beside`. It never writes through a symlink: such a file is listed as refused and the script exits 1.
4. Fill `.claude/quality-e2e-testing.json` (keys in the plugin README):
   - `appName`, `baseRef` (`origin/<default branch>`), `sourceGlobs` (the app's source folders).
   - `targets.local.serve`: the build output folder. `targets.local.build`: the build command.
   - `port`: a fixed port that no dev server or preview uses.
   - `sizes`: the windows the app is designed for. Mark phone and tablet sizes `"touch": true`.
   - `canary.steps`: the one to three steps that get past the app's first screen to its main page, if any.
   - `permissions` and `browserArgs` for what the app needs, for example `["microphone"]` with `--use-fake-device-for-media-stream`.
5. Write `e2e/judge-rules.md`: the house rules the design holds on every screen, then a "Not breaks, by design" list. Take them from the project's design rules. Keep the three generic rules unless the design contradicts them.
6. Write `e2e/standin.mjs`: list every third-party host in `HOSTS` and answer the requests the main flows make, from made-up data. Hosts the app owns on a deployed target go in `targets.<name>.allow` instead. Leave `"standin": ""` if the app calls no third party.
7. Write `e2e/init.js`: put fake signed-in state where the app keeps it, with a far expiry, so no scenario signs in through a real third party. Delete the example lines you do not use.
8. Write two or three scenarios for the app's main flows with the `write-e2e-scenario` skill. Fix `home.json`'s `covers`, or delete it.
9. If the workflow was copied: set `E2E_PLUGIN_REPO` to the marketplace's git URL (`claude plugin marketplace list` shows it), set the build step to the project's build, and tell the user to add the `CLAUDE_CODE_OAUTH_TOKEN` secret, add the repository variable `E2E_PLUGIN_REF` (the full commit SHA of the marketplace to run), and pin each action by full commit SHA.
10. Prove it, in this order:
    1. Build the app. Run `e2e-select --check`: every file reads and every `covers` glob matches a tracked file.
    2. `E2E_ONLY=<first scenario> e2e-run`, then `e2e-steps`, `e2e-judge`, `e2e-report`. The canary must be `trusted` and the checks must pass.
    3. Break one label in that scenario and run it again: the report lists a certain `step-failed` and exits 1. Restore the label.
    4. Make one `check` sentence false and judge again: that check becomes a doubt with a one-line why. Restore it.
11. Run `git status`: nothing under `e2e/out/` may be staged. `e2e/.gitignore` keeps it out.

## Output

```
e2e set up: <n> scenarios, sizes <list>, target local serves <folder> on port <n>
Created: <files>   Kept: <files that existed>
Proof: canary trusted | broken label -> step-failed, exit 1 | false sentence -> doubt
Report: <path or link>
Next: <one action for the user, for example add the CI secret>
```

## Checks

- `e2e-select --check` exits 0.
- The proof run's report says "The judge doubted both canaries: its verdicts count."
- The broken label and the false sentence each turned red, and both were restored.
- No file the project had before was overwritten.
