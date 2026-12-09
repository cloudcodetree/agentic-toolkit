# content-personal-website

Build and run a personal website: a blog, a portfolio of projects, tutorials, an about page and a resume, published from Markdown and MDX as a static site that is fast, secure and cheap to host. One command copies a working starter into an empty folder. One command publishes a post: it writes the post, updates the index, checks the whole site and rebuilds the feeds and the search index, or rolls everything back. Deploying is optional, through any static host or the edge host in `deploy-site`.

```
claude plugin install content-personal-website@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `set-up-website` | skill | Ask name, sections and hosting, copy the starter, install, build and test |
| `publish-post` | skill | Edit, publish and unpublish posts through one path |
| `create-tutorial` | skill | Scaffold, author, scrub and hold a lesson as a draft until release |
| `deploy-site` | skill | One hosting option end to end: edge worker, storage, DNS as code, preview, CI deploy, smoke test |
| `blog-editor` | agent | Tighten a draft, flag unverified facts, recommend title, excerpt and tags |
| `tutorial-reviewer` | agent | Test a lesson for truth against the real code, then for learner clarity |
| `/site-status` | command | Content and policy checks, newest posts, freshness, drafts waiting, image budget |
| `validate-post-index` | hook | After an edit in the posts folder, block when the index and the post files disagree |
| `site-init` | bin | Copy the starter site, or the edge hosting layer, into a folder. Never overwrites |
| `site-publish` | bin | Publish drafts: post file, index entry newest first, project checks, rollback on failure |
| `site-unpublish` | bin | Remove a post with a required reason and a tombstone |
| `site-tutorial` | bin | Add a draft lesson as the next part of its series, with an MDX stub |
| `site-images` | bin | Resize to bounded JPEGs without location metadata; check images against a size budget |
| `site-env` | bin | Say which environment names are set, and their lengths, never their values |
| `site-trust` | bin | Show the commands the settings ask the hook to run, and trust them for this project with `--yes` |
| `templates/site` | template | The starter site: Next.js static export, MDX, Tailwind CSS, tokens, feeds, search, checks, tests |
| `templates/hosting-edge` | template | Edge worker, wrangler config, OpenTofu for DNS and storage, CI deploy, image upload |

## The starter site

`site-init <folder> --name "Name" --origin https://example.com [--sections blog,projects,tutorials,resume] [--hosting edge]`

It is a Next.js static export with MDX lessons and Tailwind CSS. Every route is a file in `out/`, so hosting costs close to nothing and there is no server to patch, while React components stay available inside lessons. What it carries:

- Blog with topic pages and per-topic feeds, related posts, projects with optional write-ups, tutorials in series, about and resume pages, a 404 page.
- RSS feeds, sitemap and robots, rebuilt on every build. Browser search over a small generated index.
- `design/tokens.json` for colours, fonts and measure, read by Tailwind, with light and dark sets.
- `public/_headers` with a strict Content-Security-Policy, checked by the build against the built pages.
- Two gates on lessons: a released series and `"draft": false`. Preview builds show drafts with a banner and are never indexed; production builds fail if a draft or the banner is in them.
- `scripts/` with the build-time checks and generators, so CI runs them without this plugin. `tests/` with content tests, build tests and a smoke contract for a live origin.

The first `pnpm install` needs the network.

## Settings

Optional. Put them in `.claude/content-personal-website.json`; the starter ships one.

```json
{
  "postsDir": "content/posts",
  "indexFile": "index.json",
  "requiredFields": ["id", "title", "excerpt", "date", "tags"],
  "forbidFrontmatter": true,
  "draftsDir": "drafts",
  "tutorialsDir": "content/tutorials",
  "tutorialManifest": "content/tutorials/manifest.json",
  "imagesDir": "public/images/posts",
  "afterPublish": ["scripts/check-content.mjs", "scripts/build-feeds.mjs", "scripts/build-search.mjs"],
  "postCadenceDays": 7,
  "env": []
}
```

`publishCommand` and `validateCommand` are for a site that keeps its own publishing core, for example one that holds post bodies inline in the index. Leave them out for the starter. A site with its own core adds them, pointing at its own scripts:

```json
{
  "publishCommand": ["node", "scripts/publish.mjs"],
  "validateCommand": ["node", "scripts/check-posts.mjs"]
}
```

When set, `publish-post` runs the project's command instead of `site-publish`, and the hook and `/site-status` run the project's check instead of the built-in one. Both are lists of arguments and never pass through a shell.

The hook runs `validateCommand` with no permission prompt, and the settings file comes with the repo. So the hook runs it only after you trust it:

1. In the project, run `site-trust`. It prints the command, each project file it names, whether it is trusted, and what else the record covers.
2. Read the command, each file and the files they load. If you would run them yourself, run `site-trust --yes`.

The record is yours, in `~/.claude/content-personal-website.trust.json`: the real project path mapped to a sha256 of the command list and the contents of every project file its arguments name, such as `scripts/validate.mjs`. In a git work tree it also covers every tracked file except data files in `postsDir`, so a module, sourced file, `package.json` or Makefile the command loads is covered too. A data file ends in `.md`, `.mdx`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` or `.svg`, and is never a symlink. The one post index, `postsDir`/`indexFile`, is left out too, so a publish keeps trust. Code, config such as `package.json`, other `.json` files and every other file in `postsDir` stay covered. `site-trust` refuses an `indexFile` that is not a regular `.json` file, or whose name is executable config such as `package.json`, `tsconfig.json`, `*.config.json` or `.*rc.json`. Pointing `indexFile` at another file needs trusting again. A trusted command needs `site-trust --yes` again when its arguments change, even by one, or when any project file it names changes. In a git work tree, any commit, pull, checkout or edit that changes a tracked file other than those data files makes the record stale, so expect to re-trust after each pull. When git is missing or fails in a git work tree, nothing is trusted. The hash reads the git index only, so no filter set in the repo's git config runs. When `postsDir` is the project root, leads outside the project, or names an existing file, `site-trust` refuses with a one-line reason and the hook trusts nothing. Outside a git work tree only the named files are covered, not files they load, and `site-trust` says so. Untracked files are never covered. A file outside the project, or a symlink that leads outside it, is bound by its path, not its contents, so pointing the symlink somewhere else needs trusting again. A command with a character outside printable ASCII, such as an accented letter, a look-alike or an invisible character, cannot be trusted: `site-trust` refuses it and prints it escaped, and the hook never runs it. Until a command is trusted the hook does not run it: it prints one line naming `site-trust` and lets the edit through. The script never writes the record through a symlink, and the hook never reads it through one.

The hook reads `postsDir`, `indexFile`, `requiredFields`, `forbidFrontmatter` and `validateCommand`, needs `python3`, and ignores files outside the posts folder. Site rules such as the tag vocabulary and required CSP origins live in the site's own `site.config.json`.

`site-images prepare` uses `sharp` from the project when installed, else the `sips` tool built into macOS.

## Tests

```
node --test plugins/content/content-personal-website/tests/
```
