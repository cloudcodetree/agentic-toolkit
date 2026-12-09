---
description: Build one lesson end to end: research, canonical lesson, format outputs, assembly.
argument-hint: "<lessonId>"
---

Build one lesson. Lesson id: `$ARGUMENTS`

1. Read the `run-lesson-pipeline` skill. If the id is empty, list the lessons in `syllabus.json` and ask which.
2. Require an approved syllabus. If it is missing, tell the user to run `/plan-course` and stop.
3. Find the lesson and its prerequisites. Stop if a prerequisite has no `canonical.json`.
4. Run the skill's steps 2 to 5 for this lesson: research with `lesson-researcher`, author with `lesson-author`, adapt with `format-adapter` for each configured format, then assemble. Check every artifact before the next stage: the project's `validateCommand` when set, else `check-artifact.mjs`.
5. Honour `review.canonical` and `review.adapt`: stop for approval where set to `manual`.
6. If the project defines a visual deck for lessons, run `/verify-deck` on it. A deck is not done until every step has been seen.
7. If any check fails, stop at that stage, report the problems, and write nothing downstream.

Dry run: if `$ARGUMENTS` contains `--dry-run`, skip the agent calls. Use the fixture artifacts the project keeps for tests, if any, to exercise check and assemble.

Report:

```
lesson: <id>
stages: research ok | canonical ok | <format> ok ...
files: <paths>
stopped at: <stage and first problem, or "none">
```
