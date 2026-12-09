---
name: set-up-ci-gates
description: Install the git hooks, CI workflow and settings that gate every commit and push - secret scan, forbidden paths, licence headers, message rules, ratchets, mutation checks and an AI review before each push. Never overwrites a file. Use when a project wants commit and push gates, a CI scan of every added line, or asks to set up or refresh its git hooks.
---

# Set up the CI gates

## When to use

- A project has no commit or push gates and wants them.
- A project wants the same scans in CI, or wants green dependency updates merged by CI.
- The plugin was updated and the project's hooks, workflows or vendored scripts should follow.

## Inputs

- The project's checkout. The skill reads its `package.json` scripts, CI config and `CLAUDE.md` for the test, lint and type-check commands.
- The user's answers to the questions in step 3 and step 6. Never assume a yes.

## Steps

1. Run the plan, which changes nothing, from the project's root. The script is `scripts/install.mjs` in this skill's folder:
   `node <this skill's folder>/scripts/install.mjs --hooks --config`
   Add `--ci --vendor` when the project wants CI. Show the user the plan.
2. Read the project's commands. Propose `pre_push.commands` (tests, type checks, lint: the checks a push must pass) and `pre_commit.commands` (only checks that take seconds). Propose `pre_push.commands_when` when the checks only matter for some folders.
3. Ask the user, one question at a time, recommendation first:
   - Which commands go in `pre_push.commands`.
   - Whether the AI review should run on every push (`review.enabled`, default on). Say it uses the claude CLI and the user's plan.
   - Whether to add `--ci --vendor`: CI needs a copy of the scripts in `tools/ci-gates/`, because a GitHub runner has no plugin.
4. Apply: the same command with `--apply`. It creates what is missing. A file that exists and differs keeps its content; the new version lands beside it as `<file>.quality-ci-gates.new`. Show each `.new` file's diff and let the user merge it.
5. Write the agreed settings into `.claude/quality-ci-gates.json`. Every key is in the plugin README. Leave keys at their defaults out.
6. Ask before setting `core.hooksPath`: "Point git at .githooks for this clone? Every commit and push here then runs the gates." Only on a yes, run the install script again with `--hooks-path --apply`. It refuses when `core.hooksPath` already points somewhere else; then show the user the current value and stop.
7. Run `gate-doctor` and show its lines. Fix what it marks MISSING, or say what the user must install.
8. For a ratchet the user wants (function length, type escapes, lint disables), add it to `ratchets`, then run `gate-ratchet --write <name>` once to adopt today's tree as the baseline. Commit the baseline file.
9. Tell the user to commit the new files, and that every other clone needs step 6 once.

## Output

- The install script's lines: `create`, `same`, `differs`, `replace`, `set`, `refused`.
- The settings written, as a short diff.
- `gate-doctor`'s report.
- One line on what runs where: pre-commit (scans on the index), commit-msg (message rules), pre-push (scans, checks, review), CI (scans, checks, dependency merge).

## Checks

- `gate-doctor` prints no `MISSING` line.
- A planted credential is refused. Build the string by joining two halves, so no file ever holds it whole: `printf 'k = "%s%s"\n' AKIA ABCDEFGHIJKLMNOP > probe.txt && git add probe.txt && git commit -m probe` must print `[pre-commit] BLOCKED`. Then `git reset -q probe.txt && rm probe.txt`.
- `gate-scan --tree` runs and names its findings, if any, by file, line and rule.
- When `--vendor` was used, `tools/ci-gates/gate-run` exists and `node tools/ci-gates/gate-run --from pre_push.commands` passes locally.
