# quality-code-review

Independent, adversarial review of a change before it merges, and audits of a whole project. Each reviewer reads the project's own rules, tries to break the change with concrete scenarios, runs real commands instead of guessing, and reports in one shared format: one line per finding, `severity | file:line | what is wrong | fix`, with severities `blocker`, `major` and `minor`, and a last line of `VERDICT: pass`, `VERDICT: pass with fixes` or `VERDICT: fail`. Because every piece uses that format, a script or another agent can merge their reports and parse the verdict.

## Install

```
claude plugin install quality-code-review@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `code-reviewer` | agent | Review a diff for correctness bugs, error handling, async lifetime and broken project rules. |
| `security-reviewer` | agent | Review a diff, or audit a codebase, for secrets, injection, access control, untrusted input, egress and dependencies. |
| `adversarial-reviewer` | agent | Assume the change is wrong and try to break it. Blocks only on a failure that survives its own refutation. |
| `qa-verifier` | agent | Run the tests and gates and refute "it works": clean checkout, tests that can fail, edges, idempotency, silent failures. |
| `frontend-reviewer` | agent | Review UI changes for build-target safety, rendering correctness, accessibility, bundle weight and design rules. |
| `review-change` | skill | One careful reviewer on a diff, inline, with an optional review-and-fix loop that adds a failing test first. |
| `/review-board` | command | Run several reviewers on one diff in parallel and merge them into one ranked report and verdict. |
| `/security-scan` | command | Full-codebase security audit, printed or written to a dated report when unattended. |
| `/audit-dependencies` | command | Dependency audit: advisories, staleness, licence fit, lockfile integrity, upgrade advice. |
| `/ship-check` | command | Pre-merge gate: tests, then lint and types, then the review board, then one verdict. |
| `project-audit` | workflow | Map a project, run every review lens over the whole codebase in parallel, merge into a health report. |
| `verify-change` | workflow | Run clean-checkout, test, lint, drift and regression checks in parallel, then judge each acceptance criterion on the evidence. |

## Setup

Nothing is required. The pieces read what the project already has:

- `CLAUDE.md` and any rules files it points to, for coding rules and invariants.
- The package manifest scripts, task runner file or CI config, for the test, lint, type-check and build commands. A missing test command is reported as a `major` finding.
- The README, for security and privacy promises such as "data never leaves the device".

Optional: add `.claude/quality-code-review.md` to give every reviewer the same project invariants. Plain markdown. Useful sections:

- **Hot paths**: files or functions where nothing may allocate, lock, log or do I/O.
- **Protected paths**: folders that need a stricter review, and why.
- **Boundaries**: what may not import what, and code that must stay in one folder.
- **Settled behavior**: rules a change must not break, one per line.
- **Secrets**: the names of secrets that must never be read, compiled in or logged.
- **Severity overrides**: any rule the project ranks higher than the default.

Reports from unattended `/security-scan` and `/audit-dependencies` runs go to the reports folder named in `CLAUDE.md`, default `docs/reports/`.

`project-audit` takes optional args: `focus`, `lenses` (a subset of `code`, `security`, `qa`, `adversarial`, `frontend`), `skipFrontend`, and `extraLenses`. Each extra lens is `{ key, agent, lens, model }`, with `agent` named `plugin:agent`, for example a product or compliance lens from another plugin. Extra lenses run beside the built-in ones and merge into the same report.

`/review-board` fills architecture, legal and cost seats only when the `engineering-feature-delivery`, `business-legal` or `business-startup-team` plugin is installed. Otherwise it lists those seats as skipped.
