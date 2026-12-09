---
description: Implement the next unchecked task from the active plan, test first, commit it, check it off, then stop.
argument-hint: "[plan path]"
---

Advance the active implementation plan by exactly one task.

1. Find the plan. Use `$ARGUMENTS` if it names a file. Otherwise take the most recent plan with unchecked `- [ ]` steps in the plans folder: `plansDir` in `.claude/engineering-feature-delivery.json`, default `docs/plans/`. If there is none, stop and say so.
2. Pick the first task with unchecked steps whose dependencies are all checked off. If a dependency is still open, take that task instead.
3. Check the branch. If you are on the default branch, create one with `git switch -c feature/<short-task-name>`.
4. Implement the task by following its steps exactly, as the agent the task names: `frontend-engineer`, `backend-engineer`, `platform-engineer`, `ml-engineer` or `test-writer`. For a pipeline stage, connector, provider or repository, follow the `add-pipeline-stage` skill. For UI work, follow the `build-frontend` skill.
5. Work test first, with no shortcuts. Write the failing test. Run it and see it fail for the right reason. Write the minimum code. Run it and see it pass. Do not skip the failing run. Do not batch steps.
6. Run the task's passing condition, then the project's fast checks: tests, typecheck, lint.
7. If a check fails and the cause is unclear, ask the `debugger` agent. Never weaken a test to make it pass.
8. Commit with a message naming the task id and the behavior that now holds. Let the commit hooks run.
9. Check off the task's `- [ ]` boxes in the plan file and include that in the commit.
10. Stop. Do not start the next task. Each run is one review checkpoint.

## Report

```
Task: <id> - <goal>
Branch: <name>
Changed: <files>
Failing test seen: <the failure line>
Checks: <command> -> <result>, one line each
Commit: <short sha> <message>
Next: <next task id and goal>, or plan complete
```
