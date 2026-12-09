# project-ai-setup

Set up Claude Code in a project the way that pays off: a short CLAUDE.md of project facts with the exact commands, a permission policy that fits the stack, and the plugins from this marketplace that fit what the project is. Hooks and agents come from plugins, so nothing is copied into `.claude/`. A project that already has a hand-made `.claude/` folder gets a migration plan that maps each piece to a plugin, keeps today's behavior through plugin settings, and finds every file that depends on the old paths before anything is removed.

```
claude plugin install project-ai-setup@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `set-up-claude-code` | skill | Detect the stack, write CLAUDE.md, merge the permission policy and enable fitting plugins |
| `migrate-claude-folder` | skill | Inventory a hand-made `.claude/`, match each piece to a plugin, plan and run the move one approved step at a time |
| `trim-claude-md` | skill | Sort every CLAUDE.md line into keep, move, harden or delete, and apply the approved diff |
| `ai-setup-detect` | bin | Print a project's stacks, exact commands, permission rules, fitting plugins and MCP servers, and existing setup as JSON |
| `ai-setup-settings` | bin | Merge the policy and plugin switches into `.claude/settings.json` and personal files into `.gitignore`. Dry run unless `--write` |
| `ai-setup-check-md` | bin | Check a CLAUDE.md. One `severity \| file:line \| problem \| fix` line per finding, then a verdict |
| `skills/set-up-claude-code/scripts/render-claude-md.mjs` | script | Fill the CLAUDE.md template with detected commands. Writes only a file that does not exist |
| `skills/migrate-claude-folder/scripts/inventory.mjs` | script | List pieces, candidate matches and dependents of a `.claude/` folder |
| `templates/CLAUDE.md.template` | template | Purpose, Commands, Layout, Invariants, Gotchas, Done means |

## What a project gets

From `set-up-claude-code`, after the user approves each file:

- `CLAUDE.md`, only if none exists. Exact install, build, test, one-test, lint, format, type-check and run commands for each stack found. The other sections hold HTML-comment prompts, which Claude Code strips before reading. With an `AGENTS.md` and no CLAUDE.md, the new file imports it with `@AGENTS.md`.
- `.claude/settings.json`, created or merged. The permission policy below, and `enabledPlugins` for the chosen plugins. No `hooks` key.
- `.gitignore`, in a git repository: `.claude/settings.local.json`, `CLAUDE.local.md` and `.env`, each only if missing.
- `.claude/quality-guardrails.json`, only if the user wants tests run before a session stops and the file is absent: the quality gate with the detected type-check and test commands.
- Suggestions it does not write: an LSP plugin per stack and the MCP servers that fit.

Plugin picks, from evidence in the project:

| Project | Plugins |
|---|---|
| Any code project | `quality-guardrails`, `quality-code-review`, `engineering-feature-delivery` |
| Static site, blog folder or docs site | `content-personal-website` |
| Course or lessons folder | `content-online-course` |
| Android app or React Native | `engineering-android-device` |
| Audio libraries or a plugin framework build | `engineering-realtime-audio` |
| Scrapers, ingestion folders or data tools | `engineering-data-pipelines` |
| Storyboard or keyframe folders | `content-ai-video` |
| PRD or launch folders | `business-startup-team` |
| A legal folder | `business-legal` |

Weaker signals, such as a front-end framework without a content folder, land in a "consider" list. With the marketplace folder found, only plugins it lists are recommended, and any plugin the data does not rate is listed for the user to read.

From `migrate-claude-folder`, one approved step at a time:

1. A plan table: each piece, its plugin match and verdict (`same`, `plugin does more`, `plugin does less`, `no match`), the action, and the files that depend on it.
2. `enabledPlugins` for the plugins that replace copies.
3. Plugin settings files that keep today's behavior, such as `.claude/quality-guardrails.json` with the old hook's toggles.
4. Edits to git hooks, CI, tests and docs that named a `.claude/` path, made before anything is removed.
5. Replaced hook registrations removed from settings, then the replaced files removed with `git rm`, or moved to `claude-migrated/` outside git.

Rules, CLAUDE.md, permission lists, local settings and pieces with no match stay in the project.

## Permission policy

Built from `bin/lib/policy.json` and the stack lists in `bin/lib/stacks.json`.

| List | What goes in it |
|---|---|
| `allow` | Read-only git and shell commands (`git diff` only in fixed forms such as `--stat` and `--staged`; no `rg` and no `cat`, use the Grep and Read tools); the stack's test, lint, build, type-check and format runners. For Node, only package scripts named test, lint, build, typecheck, check or format; a `deploy` script keeps prompting |
| `ask` | Pushes, pull request create and merge, work-loss git commands (`reset --hard`, `clean`, `restore`), deploy tools, package installs, bare interpreters (`node`, `python`, `go run`, `cargo run`), `find` |
| `deny` | `curl` or `wget` piped to a shell, `chmod 777`, reading `.env`, `.env.*` and `*.pem` files, `rg --pre`, `git diff`, `log` and `show` with `--output` or `--ext-diff` (matched by prefix, so `--ou*` and `--ext*`), `cat`, `head`, `tail` and `grep` on `.env*` paths, and for Go the `-exec`, `-toolexec` and `-vettool` flags. Opt-in with `--deny-rm`: `rm -rf` on root, home and parent folders |

Merging never removes or moves a rule. A rule the project already has in another list is reported and left. The older `Bash(cmd:*)` spelling counts as the same rule as `Bash(cmd *)`. A plugin set to `false` stays off.

Known limits:

- Rules match command text. `head`, `tail` and `grep` are allowed, so a path built by the shell, such as `head $(echo .e)nv`, can still read `.env` without a prompt. The `.env*` deny rules catch the plain spellings only. Remove those three from `allow` if reads must be blocked fully.
- `deny` entries such as `curl * | sh` are text matches. An interpreter can fetch and run code another way, which is why interpreters stay in `ask`.
- The grammar has no exceptions: `Read(.env.*)` also covers `.env.example`.
- The wall is on the server: branch protection, required checks and a secret scan in CI.

For a policy users cannot override, put the `deny` list in a managed settings file and distribute it through device management. Project settings then add the team's rules, and `.claude/settings.local.json` stays personal.

## Before enabling an MCP server

The skill names servers and how to run each one safely. It never writes `.mcp.json`, because project servers start without a prompt in headless and cloud sessions.

- Prefer official or well-vetted servers. Check what tools and data each exposes.
- Use least-privilege credentials: a read-only database role, a token scoped to one repository.
- Keep tokens in the environment, never in a committed file.
- Never give one session a server that reads untrusted text, access to private data and a way to write or send, all at once.

## Setup

- Node 22 or later on the PATH. The scripts use the standard library only, never the network, and never run a project command.
- The marketplace folder is found from the plugin's own location or from Claude Code's marketplace record. Pass `--catalog <folder>` to `ai-setup-detect` or the inventory to name it, or `--catalog none` to skip it.
- The marketplace name defaults to the one in `bin/lib/catalog.json`. `ai-setup-settings --marketplace <name>` overrides it.

## What it never does

- Copy hooks, agents, skills or commands into `.claude/`. `quality-guardrails` owns the hooks.
- Overwrite a file. CLAUDE.md is written only when absent. Settings and `.gitignore` gain lines and lose none.
- Get around a guard. When `quality-guardrails` is already on, it refuses tool writes to its own settings file. The skill then stops and gives the user the content to save.
- Install a plugin, or write `.mcp.json`.

## Tests

```
node --test plugins/project/project-ai-setup/tests/
```
