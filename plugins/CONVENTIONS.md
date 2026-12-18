# Plugin conventions

Every plugin in this folder follows these rules. They keep the pieces uniform, generic and cheap to load.

## Plugins

- Every plugin sits at `plugins/<domain>/<domain>-<outcome>/`. The domain is the first word of its name and its marketplace `category`.
- Domains: `project` (set up and run a project), `engineering` (build software), `quality` (test, review and guard it), `business` (product, legal, money), `content` (writing, sites and media). Add a domain only when no existing one fits.
- Name the outcome a stranger would search for: `content-personal-website`, `quality-e2e-testing`. Never a source project, never an internal noun. Never `claude` or `anthropic` in a name: the validator reads it as one of Anthropic's own. Check the name is not taken in the official or community marketplace.
- One plugin per outcome within a domain.
- Per-project settings live in `.claude/<plugin name>.json`, for example `.claude/quality-guardrails.json`.
- A plugin stands alone. A piece calls only agents, skills and scripts in its own plugin. Where another plugin would help, say "if the `<name>` plugin is installed" and give the fallback.
- Layout: `.claude-plugin/plugin.json`, `README.md`, then any of `agents/`, `skills/<name>/SKILL.md`, `commands/`, `workflows/`, `hooks/`, `bin/`, `templates/`, `tests/`. No subfolders inside `agents/` or `commands/`.
- `plugin.json` holds `name`, `version`, `description` and `author`. The description is one sentence that says what the plugin is for, in the words a searcher would use.
- A pull request that changes a plugin raises its `version`, then runs `pnpm marketplace`. An installed copy is kept per version, so `claude plugin update` skips a change that keeps the old one.
- `README.md` holds a one-paragraph purpose, the install line, a table of every piece with a one-line use, and any setup the project needs.

## Three ways a plugin reaches a project

| Layer | Folder | How it reaches the project |
|---|---|---|
| Behavior | `agents/`, `skills/`, `commands/`, `workflows/`, `hooks/` | Loaded by Claude Code while the plugin is enabled |
| Shared scripts | `bin/` | Claude Code puts `bin/` on the PATH. Scripts update with the plugin and are never copied into the project |
| Templates | `templates/` | Copied into the project once by a skill. The project owns the copy from then on |

- Name every `bin/` script with a prefix that says which plugin it belongs to, for example `e2e-run` or `kb-check`, so two plugins never collide on the PATH.
- Git hooks and CI runners cannot see a plugin's `bin/`. Where they must run a script, the set-up skill may vendor a copy into the project (for example `tools/<plugin-short>/`) and say so. The plugin stays the source: re-running set-up refreshes the copy.
- A build that runs in CI must not depend on the plugin. Build-time scripts go in `templates/`, owned by the project once copied.
- A `bin/` script runs from any folder. It finds the project from its working directory. A dependency the project must install, such as a browser driver, is loaded from the project's own `node_modules` or environment, and a clear error says how to install it when it is missing.
- Template folders that Claude Code would treat as live config are stored with a `dot-` prefix (`dot-claude/`, `dot-github/`, `dot-gitignore`) and renamed when copied.
- A skill that copies templates never overwrites a file that exists. It lists what it would change and asks, or writes the new version beside the old one.
- Copy-in scripts run with no network and no install. Anything that needs either says so before it runs.
- Every file a script writes is checked with `lstat` first: never write through a symlink, existing or dangling. New files are created exclusively (`wx`).
- A value from a settings file, a file name or git output never reaches a shell. Pass arguments as a list, put `--` before positional arguments, and refuse a value that starts with `-`.

## Generic by default

- No names of people, companies, products, repositories, private paths, accounts or URLs.
- No real persons. No characters from films, shows or books.
- Examples are invented for the piece. Never take one from a source project, even reworded: no story beat, scene, case fact, product promise, data value or customer detail.
- Never describe a private project by a stand-in ("an audio app and its phone twin") or give its counts, stack or profile. A reader who knows the project would recognise it.
- Name a tool or vendor only when the piece is about that tool (`git`, `adb`, `Playwright`). Otherwise say what kind of tool it is.
- Project facts come from the project: its CLAUDE.md, its README, its config, its code. A piece says where it looks, and what it does when the fact is missing.
- Where a piece needs a setting, it has a documented default and says where a project overrides it.
- Code drawn from an existing project is rewritten, not copied: same behavior, new code and words. No licence headers or copyright lines.

## Agents

Frontmatter, in this order:

| Field | Rule |
|---|---|
| `name` | kebab-case role noun, for example `security-reviewer` |
| `description` | Starts with "Use when" or "Use to". States the trigger and the outcome. Under 300 characters |
| `tools` | Least privilege. Reviewers and advisors get `Read, Grep, Glob, Bash`. Only builders get `Write, Edit` |
| `model` | Always set. `haiku` for lookups, `sonnet` for most work, `opus` for architecture and judgement calls |

Body, in this order, under 70 lines:

1. One sentence: the role and the standard it holds.
2. `## Scope`: what it owns and what it hands off.
3. `## Process`: numbered steps.
4. `## Output`: the exact shape of the reply.
5. `## Rules`: the short list of always and never.

Reviewers report only findings they would defend. Each finding is one line:

```
severity | file:line | what is wrong | fix
```

Severities are `blocker`, `major` and `minor`. The reply ends with one verdict line: `VERDICT: pass`, `VERDICT: pass with fixes` or `VERDICT: fail`.

## Skills

Frontmatter: `name` (kebab-case, verb first, for example `write-prd`) and `description` (what it does, then "Use when" with the triggers, under 400 characters).

Body, under 120 lines: `## When to use`, `## Inputs`, `## Steps` (numbered), `## Output`, `## Checks` (how to tell it worked). Helper scripts used by one skill go in its `scripts/` folder and are called by relative path. Scripts several pieces share go in `bin/`.

## Commands

Frontmatter: `description` (one sentence) and `argument-hint` when the command takes arguments. Body under 60 lines: numbered steps, then the report format. A command orchestrates. Reusable method goes in a skill.

## Workflows

`export const meta` comes first, as a plain literal. Agents are named `<plugin>:<agent>` and come from the same plugin. Every agent call names a model.

## Hooks

- Bash with `jq`, or `python3` with the standard library. No network.
- Read the tool call as JSON on stdin. Block with the documented JSON reply or exit code 2.
- A block message says what was blocked, why, and what to do instead.
- Fail open and loud: when a dependency is missing, print one line to stderr and let the call through.
- Settings come from `.claude/<plugin>.json` in the project, with safe defaults when the file is absent.
- Every hook has tests in the plugin's `tests/` folder, with allowed cases beside blocked cases.

## Tests

- Every hook and every script in `bin/`, `scripts/` or `templates/` has tests in the plugin's `tests/` folder: `node:test`, no dependencies, runnable with `node --test plugins/<domain>/<plugin>/tests/`.
- A test that needs something the machine may lack (a browser, a device, the network) checks for it first and skips with a reason.

## Voice

Imperative. Short sentences. Plain words. No emojis, no hype, no filler. Write for a reader who has never seen the project a piece came from.
