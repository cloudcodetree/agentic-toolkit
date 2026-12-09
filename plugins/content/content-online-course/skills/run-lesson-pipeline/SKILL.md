---
name: run-lesson-pipeline
description: Plan a course and build its lessons through staged artifacts (syllabus, research, canonical lesson, format outputs), each checked before the next stage. Use when planning a course, building one lesson, or building a whole course that ships in several formats from one researched source.
---

# Run the lesson pipeline

A lesson is researched once, written once in a format-neutral form, then adapted to each output format. Each stage hands the next a JSON artifact. A stage starts only when the previous artifact passes its check.

## When to use

- Planning a course from a one-line goal.
- Building one lesson, or every lesson in an approved syllabus.
- Adding a format to lessons that already have a canonical artifact.

## Inputs

Read settings from `.claude/content-online-course.json`. Every key is optional.

| Key | Default | Meaning |
|---|---|---|
| `courseDir` | `content/<course>` | Folder holding `syllabus.json` and one folder per lesson |
| `formats` | `["blog"]` | Formats to build. Built in: `video`, `blog`, `talk`. Any other name needs a prompt for it in `promptsDir` |
| `review` | all `"auto"` | `syllabus`, `canonical`, `adapt`: `manual` means stop for approval |
| `requireCitations` | `true` | Every canonical section and code example must cite sources |
| `researchSources` | `["docs", "spec", "repo"]` | Source kinds the researcher may use |
| `validateCommand` | none | The project's own artifact check, with `{kind}` and `{file}` placeholders. When set, it replaces `check-artifact.mjs` |
| `schemasDir` | none | The project's JSON schemas. When set, artifacts use the project's field names, not the default contracts |
| `promptsDir` | none | The project's stage prompts: `plan.md`, `research.md`, `canonical.md`, `adapt-<format>.md`. Each stage follows its prompt over its own defaults |
| `assembleCommand` | none | The project's own render step, with a `{lessonDir}` placeholder. When set, it replaces the default markdown rendering in step 5 |
| `contextFiles` | `[]` | Files every stage reads first: a world or style guide, a glossary, a config |

Course name and goal come from the user. Ask if either is missing.

A project with its own pipeline sets `validateCommand`, `schemasDir`, `promptsDir` and `contextFiles`. Then the project's contracts, prompts and check win at every stage, and the contracts below are only the default. Pass all four to every agent you dispatch. "Check it" below means: run `validateCommand` when it is set, else `check-artifact.mjs`.

## Steps

1. **Plan.** Follow `<promptsDir>/plan.md` when it exists. Write `<courseDir>/syllabus.json` from the goal: modules, lessons in teaching order, 3 to 5 demonstrable objectives per lesson (verbs like build, debug, compare), prerequisites as lesson ids. Check it. Also write a readable `syllabus.md`. If `review.syllabus` is `manual`, stop for approval.
2. **Research.** Dispatch the `lesson-researcher` agent with the lesson entry and `researchSources`. Save `research.json` in the lesson folder. Check it.
3. **Author.** Dispatch the `lesson-author` agent with the syllabus entry and `research.json`. Save `canonical.json`. Check it against research with `--research` and `--require-citations` when `requireCitations` is true. Fix every problem and re-check. If `review.canonical` is `manual`, stop for approval.
4. **Adapt.** For each format in `formats`, dispatch the `format-adapter` agent with the canonical artifact. Save `<format>.json`. Check it. If `review.adapt` is `manual`, stop for approval.
5. **Assemble.** Render each format artifact to its publishable file in the lesson folder. If `assembleCommand` is set, run it. If not, render markdown yourself: blog body to `blog.md`, video script to `video.md`, slides to `talk.md`.
6. **Index.** Write `<courseDir>/index.json`: `{ "course": "...", "lessons": [{ "lessonId": "...", "formats": ["..."] }] }`.

Build lessons in syllabus order and never before their prerequisites. A lesson that fails a check is reported and skipped. It never blocks the lessons that do not depend on it.

## Artifact contracts

Check any artifact with `node scripts/check-artifact.mjs <kind> <file> [--research research.json] [--require-citations]`. It prints one problem per line or `ok`.

| Kind | Required fields |
|---|---|
| `syllabus` | `course`, `modules[]{id, title, lessons[]{lessonId, title, objectives[], prerequisites[]}}` |
| `research` | `lessonId`, `title`, `sources[]{id, url, kind}`, `facts[]{id, claim, sourceIds[]}`; also `codeExamples[]`, `openQuestions[]` |
| `canonical` | `lessonId`, `title`, `objectives[]`, `sections[]{heading, body, sourceIds[], codeExampleIds[]}`, `codeExamples[]{id, language, code, sourceIds[]}`; also `exercises[]`, `keyTakeaways[]`, `gaps[]` |
| `video` | `title`, `description`, `chapters[]{title, script, onScreen}` |
| `blog` | `title`, `excerpt` (200 characters or fewer), `tags[]`, `body` |
| `talk` | `title`, `slides[]{title, bullets[] (5 or fewer), code, notes}` |

Grounding rule: every `sourceIds` entry in a canonical artifact must exist in the research `sources`. Code examples hold no `TODO`, `FIXME` or `...` placeholders.

## Output

Per lesson: `research.json`, `canonical.json`, one JSON and one rendered file per format. Per course: `syllabus.json`, `syllabus.md`, `index.json`.

## Checks

1. Every artifact printed `ok` from the check script.
2. Every canonical objective appears in each format output.
3. Code in each format matches the canonical code. A diff of one example shows no change beyond trimming.
4. No lesson is built before its prerequisites.
5. If a stage failed, the report names the lesson, the stage and the first problem.
