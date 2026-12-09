---
description: Take one feature from approved spec to a measured, flagged release, with a pass-or-fail gate at every handoff.
argument-hint: "<feature name or one-line intent>"
---

Feature: `$ARGUMENTS`. If it is empty, ask for the feature name and a one-line intent, then stop.

Catch problems at the cheapest stage. Gate before you spend. Instrument before you announce.

1. Spec. Find the spec or requirements doc for this feature. If there is none, stop. If the `business-startup-team` plugin is installed, use its `write-prd` skill. Otherwise ask the user for acceptance criteria and a success metric. Flag now any part that touches personal data, payments, user uploads or likeness, so privacy and safety requirements go into the spec. Gate: acceptance criteria and a measurable success metric exist.
2. Design. Ask the `architect` agent for the slice across the stack, the build sequence and a feasibility verdict. Gate: `FEASIBLE`, or `FEASIBLE-WITH-TRADEOFF` with the trade-off accepted by the user.
3. Plan. Run the `plan-spec` workflow, or ask the `planner` agent. Save the plan in the plans folder. Gate: every acceptance criterion maps to at least one task.
4. Build behind a feature flag. Run the `build-plan` workflow, or the `build-next` command once per task. A change to a paid or metered path must keep cost accounting correct. State its cost-per-use impact. Gate: every task verified and the full suite green.
5. Verify. If the `quality-code-review` plugin is installed, run its code, QA and security reviewers on the diff. Otherwise run the `test-writer` agent on the diff, then ask the `debugger` agent to try to refute each acceptance criterion in the running app. For UI, get design sign-off if the project has a designer. Gate: every criterion passes with evidence. The default is fail.
6. Instrument. Wire the events behind the success metric. Confirm they fire in a small internal rollout. Gate: no events, no wider rollout.
7. Release. Roll out internal, then a percentage, then everyone. Watch the metric and the error rate between steps. Write release notes and the rollback command. Gate: metric and errors inside their guardrails at full rollout.

After each stage, report PASS or CHANGES REQUESTED with the named artifact, and wait at a red gate. A red gate loops back to the cheapest stage that fixes it. Never push a known problem toward users.

## Report

```
Feature: <name>
| Stage | Gate | Artifact |
|---|---|---|
| Spec | PASS | <path> |
| Design | PASS | <verdict> |
| Plan | PASS | <path> |
| Build | PASS | <branch or PR> |
| Verify | PASS | <evidence> |
| Instrument | PASS | <events> |
| Release | PASS | <rollout %> |
Metric: <value>   Errors: <value>
Rollback: <command>
Open: <items>, or none
```
