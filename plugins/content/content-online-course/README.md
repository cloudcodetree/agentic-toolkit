# content-online-course

Build a course from a one-line goal. Each lesson is researched once, written once in a format-neutral form, then adapted to a blog post, a video script or a talk deck. Every stage hands the next a JSON artifact, and a checker stops a stage whose input is incomplete or unsourced.

```
claude plugin install content-online-course@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `lesson-researcher` | agent | Gather sourced facts for one lesson and return a research artifact |
| `lesson-author` | agent | Turn research into the canonical, format-neutral lesson artifact |
| `format-adapter` | agent | Adapt the canonical lesson to a video script, blog post or talk deck |
| `run-lesson-pipeline` | skill | Stage rules, artifact contracts and the artifact checker |
| `/plan-course` | command | Write and check a syllabus from a goal |
| `/build-lesson` | command | Run the pipeline for one lesson |
| `/build-course` | command | Run the pipeline for every lesson in order |
| `/verify-deck` | command | Screenshot and critique every step of an animated slide deck |

## Setup

All settings are optional. Put them in `.claude/content-online-course.json` in the project.

```json
{
  "courseDir": "content/my-course",
  "formats": ["blog", "video", "talk"],
  "review": { "syllabus": "manual", "canonical": "manual", "adapt": "auto" },
  "requireCitations": true,
  "researchSources": ["docs", "spec", "repo"]
}
```

A project that already has its own pipeline keeps it. Name its pieces and every stage follows them instead of the defaults:

```json
{
  "validateCommand": "npx tsx scripts/validate.ts {kind} {file}",
  "schemasDir": "schemas",
  "promptsDir": "prompts",
  "contextFiles": ["config/default.json", "docs/style.md"],
  "assembleCommand": "npx tsx scripts/assemble.ts {lessonDir}",
  "formats": ["blog", "youtube", "talk"]
}
```

A format outside `video`, `blog` and `talk` needs a prompt for it, such as `prompts/adapt-youtube.md`.

`/verify-deck` needs a browser tool, such as a browser MCP server.

To publish lessons on a site, pair this plugin with `content-personal-website`.

## Tests

```
node --test plugins/content/content-online-course/tests/
```
