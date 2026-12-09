---
name: create-tutorial
description: Create a tutorial lesson, as a new part of a series or the start of one. Scaffolds a draft entry and an MDX stub, then you author tested content, scrub personal data, and hold it as a draft until an explicit release. Use when asked to create, add or write a tutorial or lesson, or to edit files in the tutorials folder.
---

# Create a tutorial

Scaffold the mechanical parts with `site-tutorial`, then write the content yourself. Real output only. Draft until told to release.

## When to use

- Adding a lesson to a series, or starting a series.
- Authoring or revising a lesson and its companion code.

## Inputs

From the person: slug, series, lesson title, type. Ask one question if the type is unclear.

From the project, `.claude/content-personal-website.json`, all optional:

| Key | Meaning | Default |
|---|---|---|
| `tutorialsDir` | Where `<slug>.mdx` lessons live | `content/tutorials` |
| `tutorialManifest` | Lessons, series and `releasedSeries` | `content/tutorials/manifest.json` |

A project not made from the starter site: find its tutorial list and copy the newest sibling lesson instead of running the scaffolder.

## Steps

1. **Pick the type.** `verified`: the code runs locally and is tested, every code block and result comes from a real run, and a companion repository has one git tag per step (`step-01`, `step-02`, ...). `anchored`: the topic cannot run locally, such as GPU or version-bound work. Teach the idea, link the official notebook or doc, and make no "tested locally" claim. Default to `verified`.
2. **Scaffold.**

   ```
   site-tutorial <slug> --series "<Series>" --title "<Lesson title>" --type verified|anchored [--excerpt "..."] [--tags a,b]
   ```

   It adds the lesson as the next part of its series with `"draft": true` and writes an MDX stub full of `TODO` markers. Never hand-write the entry when the scaffolder exists.
3. **Author, verified.** Probe the example until the teaching point reproduces. Run it in a clean environment. Paste the real output and note the command that produced it. If a claim does not reproduce, change the example, never the output. Commit each step of the companion code and tag it.
4. **Author, anchored.** Open every external link and confirm it is live. Keep the warning about hardware or versions. Mark code as illustrative.
5. **Fill every `TODO`.** Promise, steps, a check after each step, sources. A public lesson with a `TODO` fails the content check.
6. **Mind MDX.** A bare `<` before a digit or a space parses as a tag and fails the build: write "under 1%". Fenced code is safe. Components such as `<Callout tone="tip">` need no import.
7. **Scrub personal data.** Real runs leak. Replace hostnames, IP addresses, user names, home paths, emails, handles, device names, tokens and private repository names with placeholders (`my-host`, `100.x.y.z`, `~/`, `you@example.com`). Grep the lesson and the companion code for the author's names and addresses.
8. **Build.** `pnpm run build` must pass. `pnpm run build:preview` shows the draft with a banner; check it at 320 px wide: code may scroll inside its box, the page may not.
9. **Review.** Run the `tutorial-reviewer` agent. Fix every blocker.
10. **Stop.** Commit the draft only when asked.

## Release

Release is a separate decision. Do not release because writing is done. On explicit direction, set `"draft": false` on the lesson. A new series also needs its name in `releasedSeries`, as its own edit: the two gates are independent, so releasing a series alone publishes nothing. Build, then check the lesson URL, `/tutorials/feed.xml` and the sitemap.

## Output

```
lesson: <series>, part <n>: <title>   type: <verified|anchored>   status: draft
files: <manifest>, <lesson.mdx>[, companion repository]
build: pass | <failure>
review: <verdict line>
```

## Checks

1. No `TODO` remains.
2. Every output block came from a run you did, and you can name the command.
3. The scrub grep returns nothing.
4. `pnpm run build` passes and the draft has no page in `out/`.
5. `tutorial-reviewer` returned `VERDICT: pass` or `pass with fixes`, with the fixes applied.
