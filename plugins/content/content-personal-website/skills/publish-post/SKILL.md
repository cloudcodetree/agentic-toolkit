---
name: publish-post
description: Publish a Markdown draft as a blog post through one path - edit, derive metadata, write the post and its index entry newest first, run the site checks, rebuild feeds and search - and unpublish with a recorded reason. Use when asked to publish, post, ingest or remove a blog post, or to publish a folder of drafts.
---

# Publish a blog post

Every post goes through `site-publish`. The index and the post files are never edited by hand.

## When to use

- A draft, or a folder of drafts, is ready to go live.
- A post must come down: `site-unpublish`.
- A published post needs a fix: edit the draft and publish it again under the same id.

## Inputs

From the person: the draft path or folder. Optional overrides: title, id, tags, date, excerpt, image.

From the project, `.claude/content-personal-website.json`, all optional:

| Key | Meaning | Default |
|---|---|---|
| `postsDir` | Folder with `<id>.md` bodies and the index | `content/posts` |
| `indexFile` | Index file inside `postsDir` | `index.json` |
| `afterPublish` | Project scripts run after each change, in order | check-content, build-feeds, build-search under `scripts/` |
| `draftsDir` | Where drafts usually wait | `drafts` |
| `publishCommand` | The project's own publish script, as a list of arguments, used in place of `site-publish` | none |
| `validateCommand` | The project's own index check, as a list of arguments, used in place of the built-in checks | none |

Tag rules come from `tags` in `site.config.json`: `vocabulary`, `requireOneOf`, `retired`.

### A project with its own publishing core

Some sites keep a different index format: bodies inline in the index, another date format, their own tag rules. They set `publishCommand`. Then:

- Run `publishCommand` with the draft path, or with `--intake <folder>`. Read its usage line first and pass only the overrides it lists. Quote every argument. When its usage line accepts it, put `--` before the draft path. Never fall back to `site-publish` or `site-unpublish`: they would write the wrong format.
- After it, run `validateCommand` and show its result.
- Unpublish with the project's own removal script, named in its CLAUDE.md. Without one, stop and ask.
- Steps 1, 5 and 6 below still apply.

## Steps

Every command below gets its arguments from a person or a file name. Quote every argument, put `--` before the draft path, and pass a folder as `--intake "<folder>"`. Refuse a draft path that starts with `-` or holds a shell metacharacter (`;`, `|`, `&`, `$`, a backtick, `<`, `>`, `(`, `)`, `*`, `?`, a quote or a newline). Ask the person to rename the file instead.

1. **Edit.** Run the `blog-editor` agent on the draft. Resolve every fact flag with the person before going on. Apply its title, excerpt and tags as frontmatter or flags.
2. **Preview the entry.**

   ```
   site-publish --dry-run -- "<draft.md>"
   ```

   Check the id, the excerpt and the tags. The id comes from the title. It is the URL `/blog/<id>/` and never changes after publishing.
3. **Publish.**

   ```
   site-publish [--tags "a,b"] [--date "YYYY-MM-DD"] [--image "/images/posts/<id>.jpg"] -- "<draft.md>"
   site-publish --intake "<folder>"
   ```

   It strips frontmatter, drops a first heading that repeats the title, writes `<postsDir>/<id>.md`, puts the entry in the index newest first, then runs the project's scripts. If any script fails, every change is rolled back and the failure is printed. Fix the cause and run it again.
4. **Image, when there is one.** `site-images prepare <original> --post <id>` writes a resized JPEG without location metadata to `public/images/posts/` and sets the entry's `image`.
5. **Show the result.** Print the `published:` and `index:` lines. Say where it will appear: `/blog/<id>/`, the feed, and each tag's topic page.
6. **Commit only when asked.** `--commit` stages the posts folder and the image only. If pushing to the main branch deploys the site, say so before pushing.

## Unpublish

```
site-unpublish <id> --reason "why" [--dry-run]
```

The reason is required. It removes the entry and the body, and records a tombstone in `removed.json`. The content check then fails if the id comes back without `site-publish --restore`. Commit the whole posts folder as one change: half a removal leaves the post live.

## Output

```
published: <id> -> <postsDir>/<id>.md
index:     <entry as JSON>
checks:    pass | <failure, changes rolled back>
```

## Checks

1. The new entry is first in the index for its date, and its body file exists or its body is inline.
2. `public/feed.xml` has the new item, when the project generates feeds.
3. No fact flag from the editor is open, or the person accepted it.
4. `validateCommand` exits 0, when the project sets one.
5. The `validate-post-index` hook stays quiet on the next edit in the posts folder.
