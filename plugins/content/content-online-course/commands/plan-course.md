---
description: Plan a course syllabus from a one-line goal, the first stage of the lesson pipeline.
argument-hint: "<goal>"
---

Plan a course syllabus. Goal: `$ARGUMENTS`

1. Read the `run-lesson-pipeline` skill. It holds the syllabus contract and the settings.
2. If the goal is empty, ask for it. Ask for the course name if the project has none.
3. Write `<courseDir>/syllabus.json`: modules, lessons in teaching order, 3 to 5 demonstrable objectives per lesson, prerequisites as lesson ids.
4. Check it with the project's `validateCommand` when set, else `node ${CLAUDE_PLUGIN_ROOT}/skills/run-lesson-pipeline/scripts/check-artifact.mjs syllabus <courseDir>/syllabus.json`. Fix every problem.
5. Write `<courseDir>/syllabus.md`, a readable outline of modules and lessons.
6. If `review.syllabus` is `manual`, show the outline and stop for approval.

Report:

```
course: <name>   modules: <n>   lessons: <n>
check: ok
next: /build-lesson <first lessonId>
```
