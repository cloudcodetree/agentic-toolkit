---
name: set-up-website
description: Create a personal website from an empty folder - blog, projects, tutorials, about and resume - as a fast static site built from Markdown and MDX, then build and test it. Asks for the name, the sections and the hosting. Use when someone wants to start a personal site, portfolio, blog or resume site, or add this plugin's site to a folder.
---

# Set up a personal website

Copy the starter site, shape it to the person, and prove it builds before handing it over.

## When to use

- An empty or new folder should become a personal site, blog, portfolio or resume site.
- An existing folder made from this starter needs a section or the hosting files added.

Not for an existing site built another way. For that, use the `publish-post` skill and `/site-status` on its own content folders, with settings in `.claude/content-personal-website.json`.

## Inputs

Ask these, one at a time, with the recommendation first. Skip any the person already gave.

| Question | Options | Default |
|---|---|---|
| Site name | free text | none, required |
| Public address | `https://name.example` | `https://example.com`, set later |
| Sections | `blog`, `projects`, `tutorials`, `resume` (about is always on) | all four |
| Hosting | any static host (default), or the edge host in `deploy-site` | any static host |

Also take the author name (defaults to the site name) and a one-line description.

## Steps

1. Check the folder. If it holds files, run `site-init <folder> ... --dry-run` first and show the list. `site-init` never overwrites: a file that differs gets the template version beside it as `<name>.new`, and a `<name>.new` that exists is kept.
2. Copy the starter:

   ```
   site-init <folder> --name "<name>" --origin <url> --author "<author>" --description "<line>" --sections <list> [--hosting edge]
   ```

3. Install. This needs the network the first time:

   ```
   cd <folder> && pnpm install
   ```

   If it cannot install, say so, and run what needs no dependencies: `pnpm run check` and `node --test tests/content.test.mjs`.
4. Build and test:

   ```
   pnpm run build
   pnpm test
   ```

   The build checks content, writes feeds, the sitemap and the search index, exports to `out/`, scans the built pages against the security policy, and refuses a preview or a draft in a production build.
5. Personalise with the person, one file at a time: `content/about.md`, `content/resume.md`, `content/projects/manifest.json`, `design/tokens.json` for colours and fonts. Replace or remove the starter post with `site-unpublish hello-world --reason "starter content"`.
6. If they chose the edge host, hand over to the `deploy-site` skill. Otherwise tell them `out/` can go to any static host, and that `public/_headers` carries the security headers for hosts that read it.
7. Offer to commit. Do not commit without a yes.

## Output

```
site: <folder>   sections: <list>   hosting: <static|edge>
install: done | not possible (<reason>)
build: pass | <first failure>
tests: <n> passed, <n> skipped
next: <one action for the person>
```

## Checks

1. `pnpm run build` ends with `built a production site in out/`.
2. `pnpm test` passes with no build test skipped.
3. `site.config.json` holds the real name and address, not a placeholder.
4. No file was overwritten: any `.new` files are listed for the person to merge.
