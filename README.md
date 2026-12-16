# agentic-toolkit

Agentic tooling in one repository: Claude Code plugins, MCP servers, and the tools that maintain them.

```
plugins/      Claude Code plugins, grouped by domain
  project/      set up and run a project
  engineering/  build software
  quality/      test, review and guard it
  business/     product, legal, money
  content/      writing, sites and media
mcp/          MCP servers, one folder each
tools/        tools that maintain this repo
docs/         the project wiki: guides, decisions, lessons, research
```

`tools/*` and `mcp/*` are pnpm workspace members.

## Plugins

Add the marketplace once, then install what a project needs.

```
claude plugin marketplace add cloudcodetree/agentic-toolkit
claude plugin install project-ai-setup@agentic-toolkit
```

A local clone works too: `claude plugin marketplace add <path to your clone>`.

Then, inside a project, ask Claude to set it up. The `project-ai-setup` plugin writes a short CLAUDE.md and a safe permission policy, and enables the other plugins that fit the project. For a project with a hand-made `.claude/` folder, it plans the move to plugins first.

Add `--scope project` to `install` to enable a plugin in one repository only.

### Find a plugin by what you want to do

| I want to | Install |
|---|---|
| Set up Claude Code in a project, or move a hand-made setup to plugins | `project-ai-setup` |
| Keep one knowledge base for a project: hub, decisions, lessons, research | `project-knowledge-base` |
| Plan, build, debug and test features | `engineering-feature-delivery` |
| Build one app for phones, desktops and the web, and ship it to the stores | `engineering-cross-platform-app` |
| Build, install and debug on a real Android phone | `engineering-android-device` |
| Review audio and music code for real-time safety | `engineering-realtime-audio` |
| Pull data from APIs, feeds and websites, and analyse it | `engineering-data-pipelines` |
| Stop risky actions: secrets, force-pushes, production config, runaway spend | `quality-guardrails` |
| Get a change reviewed before it merges | `quality-code-review` |
| Test my web app end to end, with Claude judging the screenshots | `quality-e2e-testing` |
| Add git hooks and CI checks, an AI review before every push, and a worktree per session | `quality-ci-gates` |
| Get product, design, growth, sales and finance help for a startup or side project | `business-startup-team` |
| Check legal risk, build compliance in, or write legal information accurately | `business-legal` |
| Build and run a personal website: blog, portfolio, tutorials, resume | `content-personal-website` |
| Turn one goal into a course: blog post, video script and talk per lesson | `content-online-course` |
| Make a short film or video with AI image and video generators | `content-ai-video` |

Every plugin sits at `plugins/<domain>/<domain>-<outcome>/`. Its domain is the first word of its name and its `category` in the marketplace. Each plugin's README lists its pieces and any setup it needs.

### Three ways a plugin reaches a project

- **Behavior** loads while the plugin is enabled: agents, skills, commands, workflows and hooks.
- **Scripts** in a plugin's `bin/` folder are on the PATH. They update with the plugin.
- **Templates** are copied into the project once by a set-up skill, which never overwrites a file. The project owns the copy.

Each plugin stands alone. Install only what a project uses: every enabled plugin adds to the context of every session. `claude plugin details <name>` prints the cost.

## Develop

```
pnpm hooks              # once per clone: turn on the commit and push gates in .githooks/
pnpm test               # tools, then plugin tests
pnpm validate:plugins   # conventions lint, then claude plugin validate, on every plugin
pnpm check:public       # private terms and prose copied from a private source, whole tree
pnpm marketplace        # rebuild the plugin list after adding or removing a plugin
```

Every pushed commit of this repo is public for good, its message included. The gates in `.githooks/` run this repo's own `quality-ci-gates` plugin, linked at `tools/ci-gates`: credentials, home paths and email addresses at commit, private terms and copied prose at commit and push, then the tests and an AI review before a push. CI runs the same checks on every pull request.

### Add or change a plugin piece

1. Read `plugins/CONVENTIONS.md`. Every piece follows it.
2. Write the piece in `plugins/<domain>/<plugin>/`.
3. A new plugin goes in an existing domain folder and is named `<domain>-<outcome>`: the words someone would search for. It needs `.claude-plugin/plugin.json` and a `README.md`. Then run `pnpm marketplace`.
4. Run `pnpm test` and `pnpm validate:plugins`.

### Fold in pieces from your own projects

`pnpm scan` reads the `.claude/` folders of your projects, copies their pieces into `tools/harvest/.data/` and reports which ones no plugin accounts for yet. That folder is gitignored, because it names your projects.

1. Create `tools/harvest/.data/config.json`. The scan opens only the projects named under `families`. It never discovers one.

   ```json
   {
     "roots": ["~/Development"],
     "families": { "my-app": { "sources": ["my-app", "my-app-second-checkout"] } },
     "exclude": [{ "project": "private-work", "reason": "client material" }],
     "skip": [{ "match": "my-app:skill/vendor-*", "reason": "third-party" }]
   }
   ```

2. Run `pnpm scan`. Read `CATALOG.md` in that folder for what was found, and `CROSSREF.md` for what is unmapped.
3. Read the unmapped pieces that do the same job side by side. Write one generic piece in the right plugin.
4. Record it in `tools/harvest/.data/crossref/<plugin>.json`: which sources fed the piece, and which were left out and why.
5. Run `pnpm scan` again. It exits non-zero while any source is unmapped or has changed since it was mapped. `pnpm scan --accept` records the current state of every mapped source.

Put names that must never reach this repo in `tools/harvest/.data/banned-terms.txt`, one per line: your project, product and client names. Each line is plain text, matched without regard to case. Start a line with `re:` to write a regular expression, or with `text:` to keep characters such as `+` or `(` literal. A line with regex syntax and neither prefix stops both checks with exit 2 and names only its line number. `pnpm validate:plugins` refuses any plugin file that matches. `harvest public` refuses any file path, added line or commit message that matches, in every commit of the range. CI reads the same list from the `HARVEST_PRIVATE_TERMS` repository secret, and only from there.

The scan never reads:

- a project the config does not name
- a folder that holds a `.no-harvest` file, at any depth. Drop one in any project you want kept out
- a project that carries a `.claude/nda/` folder, or a clone its `client/` folder links to
- a file its source repository gitignores, a file that holds a secret-shaped string, or `.mcp.json`

## Licence

MIT. See [LICENSE](LICENSE).
