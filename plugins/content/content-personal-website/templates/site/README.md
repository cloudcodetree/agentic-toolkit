# {{SITE_NAME}}

{{SITE_DESCRIPTION}}

A static personal website: a blog, a portfolio of projects, tutorials, an about page and a resume, all written in Markdown and MDX.

## Run it

```
pnpm install
pnpm run dev
```

## Ship it

```
pnpm run build
```

The site is in `out/`. Upload that folder to any static host. `public/_headers` holds the security headers for hosts that read that file.

## Write

- Posts: write a Markdown draft, then `site-publish drafts/my-post.md`.
- Tutorials: `site-tutorial <slug> --series "Series" --title "Title"`, then write `content/tutorials/<slug>.mdx`.
- Projects: add an entry to `content/projects/manifest.json`, and optionally `content/projects/<slug>.mdx`.

`site-publish`, `site-unpublish`, `site-tutorial`, `site-images` and `site-env` come from the `content-personal-website` Claude Code plugin. See `CLAUDE.md` for the rules the build enforces.
