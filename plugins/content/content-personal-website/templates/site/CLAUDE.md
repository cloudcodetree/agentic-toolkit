# CLAUDE.md

A personal website: blog, projects, tutorials, about and resume. Next.js static export with MDX and Tailwind CSS. Every route is a file in `out/`, so any static host serves it.

## Commands

```
pnpm install
pnpm run dev              # local server; regenerates feeds and search first
pnpm run build            # check content, feeds, search, export, CSP check, variant check
pnpm run build:preview    # drafts visible, preview banner, noindex everywhere
pnpm test                 # content tests; build tests too once out/ exists
pnpm run check            # content and CSP checks only
pnpm run smoke -- --origin https://example.com [--sweep]
```

## Where things live

| Path | Holds |
|---|---|
| `site.config.json` | Name, origin, author, sections, tag rules, required CSP origins |
| `content/posts/index.json` | Post metadata, newest first. Bodies are `content/posts/<id>.md` |
| `content/posts/removed.json` | Tombstones for unpublished posts, with the reason |
| `content/tutorials/manifest.json` | Lessons, series, and the `releasedSeries` list |
| `content/tutorials/<slug>.mdx` | Lesson bodies |
| `content/projects/manifest.json` | Project cards. `content/projects/<slug>.mdx` adds a page |
| `content/about.md`, `content/resume.md` | The about and resume pages |
| `design/tokens.json` | Colours, fonts, radius and measure. Tailwind reads it |
| `public/_headers` | Content-Security-Policy and other response headers |
| `scripts/` | Build-time checks and generators. CI runs them, so they live here |

## Hard rules

- Never hand-edit `content/posts/index.json`. Publish with `site-publish <draft.md>` and remove with `site-unpublish <id> --reason "..."`. Both come from the `content-personal-website` plugin. Without it, copy an existing entry exactly and run `pnpm run check`.
- Post bodies carry no frontmatter. Metadata lives in the index. Dates are `YYYY-MM-DD`.
- A lesson is public only when its series is in `releasedSeries` and its own `draft` is `false`. `draft` is required on every lesson. Releasing a series publishes nothing on its own.
- Generated files (`public/feed.xml`, `public/sitemap.xml`, `public/search-index.json`, `public/related.json`, topic feeds, `robots.txt`) are gitignored and rebuilt on every build. Do not commit or edit them.
- Internal links end with a slash: `/blog/`, not `/blog`. The real page is `/blog/index.html`, and a bare link costs a redirect.
- When the site starts loading a third-party origin, add it to `public/_headers` and to `csp.required` in `site.config.json`. A blocked origin gives a blank page with a 200 status.
- Deploy only what `pnpm run build` produced. It fails if a draft page or the preview banner is in `out/`.
- In MDX, a bare `<` before a digit or a space parses as a tag and fails the build. Write "under 1%".
- Images go through `site-images prepare` so they are resized before they are committed.
- Secrets live in `.env`, which is gitignored and denied to Claude in `.claude/settings.json`. Check its shape with `site-env`, which never prints values.
