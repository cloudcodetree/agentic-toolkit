---
description: Build every lesson in the approved syllabus, in order, by running the lesson pipeline for each.
---

Build the whole course.

1. Read the `run-lesson-pipeline` skill.
2. Require an approved `<courseDir>/syllabus.json`. If missing, tell the user to run `/plan-course` and stop.
3. Order the lessons by syllabus position, then by prerequisites.
4. For each lesson, run the same steps as `/build-lesson`. Skip a lesson whose prerequisite failed. Report it as skipped.
5. Where a review setting is `manual`, stop at that checkpoint and wait for approval before the next stage or lesson.
6. After the last lesson, write `<courseDir>/index.json` with every built lesson and its formats.
7. Run the check (`validateCommand` when set, else `check-artifact.mjs`) over the course once more and confirm every lesson has a `canonical.json`.

Report:

```
built: <n>   skipped: <n>   failed: <n>
failed: <lessonId | stage | first problem>
formats: <format: count>
next: <one action>
```
