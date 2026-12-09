---
description: Report the site's health - content checks, security policy, recent posts, freshness, drafts waiting, images over budget - without changing anything.
---

Report the state of the site. Read only.

1. Find the project root: the folder with `site.config.json`. Without one, use `.claude/content-personal-website.json` for `postsDir` and `indexFile`, and skip the steps that need the starter's scripts.
2. If `.claude/content-personal-website.json` sets `validateCommand`, run it. Otherwise run `pnpm run check` (content and security policy). Without that script, check that the post index parses, that every entry has `id`, `title`, `excerpt`, `date` and `tags`, and that each `<id>.md` exists.
3. List the post count and the 5 newest posts as `date | title`.
4. Freshness: days since the newest post. If `.claude/content-personal-website.json` sets `postCadenceDays` and the gap is more than 1.5 times it, say the cadence slipped.
5. Drafts waiting: files in `draftsDir` (default `drafts`), and lessons in the tutorial manifest with `"draft": true` or a series missing from `releasedSeries`.
6. Run `site-images check`. List only the problems.
7. Show the last 5 commits that touched the content folder, read only.
8. If `out/` exists, run `node scripts/check-build.mjs --expect production` and report the result.
9. Deploys: if the project has CI workflows and the GitHub CLI is signed in, list the last 3 runs on the default branch with `gh run list --branch <branch> --limit 3`. Name any failure and the job that failed. Skip this step quietly without the CLI.
10. Read the project's CLAUDE.md for anything it says about how posts arrive (a scheduled job, a CI step that finishes them). Use it to explain a stale or failed result.

Report:

```
checks: pass | <problems>
posts: <count>, newest <date>
newest 5: <date | title>
freshness: ok | <n> days since the last post
drafts: <n> posts, <n> lessons
images: ok | <problems>
deploys: ok | <failed run and job> | skipped
attention: <only what needs action, or "none">
```

If nothing needs attention, say so and stop.
