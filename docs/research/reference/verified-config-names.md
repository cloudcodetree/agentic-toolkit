---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: high
attribution: page
sources:
  - https://code.claude.com/docs/en/memory.md
  - https://code.claude.com/docs/en/permissions.md
  - https://code.claude.com/docs/en/sandboxing.md
  - https://code.claude.com/docs/en/settings-reference.md
  - https://code.claude.com/docs/en/hooks.md
---

# Verified Claude Code config names

Back to the [hub](../../HOME.md).

Checked against the official Claude Code docs (code.claude.com/docs) on 2026-12-06 by a docs-lookup
agent that fetched the pages. Each item is marked CONFIRMED, PARTIAL or NOT FOUND. Names change between
versions, so re-check anything here before shipping it. The settings JSON schema at schemastore could
not be read past its first part, so nothing here rests on the schema.

## Project settings and permission rules

CONFIRMED. File: `.claude/settings.json`, committed, shared project scope.

```json
{"permissions":{"allow":["Bash(npm run test *)"],"ask":["Bash(git push *)"],"deny":["Read(./.env)","Read(./.env.*)","Edit(/.claude/hooks/**)"]}}
```

- `Read(./.env)` matches only the file in the working directory. A bare name such as `Read(.env)` is
  gitignore-style and matches at any depth, the same as `Read(**/.env)`.
- A glob such as `**/.env*` is not shown in the docs. Its behavior is inferred. Test it before relying on it.
- `Edit(/.claude/hooks/**)` anchors at the project root in project settings. `Edit(**/.claude/hooks/**)`
  matches at any depth. Deny and ask rules with no leading slash also match at any depth.
- `Bash(git push *)` is the current form. `Bash(git push:*)` is accepted and equivalent only when `:*`
  ends the pattern.
- Rule order: deny, then ask, then allow. First match wins. An allow can't carve an exception out of a deny.
- Source: https://code.claude.com/docs/en/permissions.md

## `permissions.defaultMode`

CONFIRMED. Values: `default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`, `manual`
(alias of `default`). `auto` and `bypassPermissions` do not take effect from project or local settings.
They go in `~/.claude/settings.json`, managed settings, or `--permission-mode`. Before v2.1.257,
`bypassPermissions` worked from any file.

## Sandbox

CONFIRMED keys: `sandbox.enabled`, `sandbox.allowUnsandboxedCommands`, `sandbox.failIfUnavailable`,
`sandbox.credentials`.

```json
{"sandbox":{"enabled":true,"allowUnsandboxedCommands":false,"failIfUnavailable":true,
 "credentials":{"files":[{"path":"~/.aws/credentials","mode":"deny"}],"envVars":[{"name":"GITHUB_TOKEN","mode":"deny"}]},
 "network":{"allowedDomains":["github.com","*.npmjs.org"]},
 "filesystem":{"denyRead":["~/.aws/credentials"],"allowWrite":["~/.kube"]}}}
```

- Credential modes: `deny`, `mask`. `mask` is honored only from user settings, managed settings or `--settings`.
- Other keys: `sandbox.network.deniedDomains`, `strictAllowlist`, `allowManagedDomainsOnly`, `tlsTerminate`.
  `sandbox.filesystem.denyWrite`, `allowRead`, `disabled`. Top-level `sandbox.excludedCommands`.
- Supported: macOS, Linux, WSL2. Native Windows runs commands unsandboxed.
- With `failIfUnavailable: true` on an unsupported system, Claude Code exits at startup. In an
  Anthropic-hosted cloud environment the session starts anyway.
- The sandbox covers Bash and its children. It does not cover the Read, Edit and WebFetch tools, hooks or
  local MCP servers.
- Sources: https://code.claude.com/docs/en/sandboxing.md, https://code.claude.com/docs/en/settings-reference.md

## Hooks

CONFIRMED shape:

```json
{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"${CLAUDE_PROJECT_DIR}/.claude/hooks/guard.sh","timeout":30}]}]}}
```

- `${CLAUDE_PROJECT_DIR}` works in the command string and is exported as an env var. Plugins use
  `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}`.
- `timeout` is in seconds. Default 600 for `command`. Lowered to 30 on `UserPromptSubmit`.
- `if` exists. It takes exactly one permission-rule string, for example `"Bash(git commit *)"` or
  `"Edit(**/*.py)"`. No `&&`, `||` or lists. It is evaluated only on `PreToolUse`, `PostToolUse`,
  `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied` and `PreSkillShellCommand`. The docs call
  it best-effort, not a security boundary.
- `onFailure` exists: `"continue"` or `"block"`. For `command` and `http` it needs v2.1.295. For `mcp_tool`,
  v2.1.328. It does not apply to `Stop`, `SubagentStop`, `TaskCompleted` or `TeammateIdle`.
- Default is fail-open: a hook that crashes, times out or exits with a code other than 0 or 2 lets the
  action proceed.
- Matchers: `"Edit|Write"` and `"Edit, Write"` both work. Otherwise the value is an unanchored JavaScript regex.
- The hooks reference lists 34 events and five handler types: `command`, `http`, `mcp_tool`, `prompt`, `agent`.
- Sources: https://code.claude.com/docs/en/hooks.md, https://code.claude.com/docs/en/hooks-guide.md

### PreToolUse

CONFIRMED.
- stdin: `session_id`, `cwd`, `permission_mode`, `hook_event_name`, `tool_name`, `tool_input`,
  `tool_use_id`, `transcript_path`. For Bash, `tool_input.command`. For Edit and Write, `tool_input.file_path`.
- Exit 2 blocks the call. stderr goes back to Claude.
- JSON form, with exit 0:
  `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}`
- `permissionDecision`: `allow`, `deny`, `ask`, `defer`. `defer` needs `-p`. Across hooks: deny, then defer,
  then ask, then allow. `approve` and `block` are deprecated aliases.
- A deny holds in every permission mode, including `bypassPermissions`. A hook "allow" can't override a
  settings deny rule.

Proven by running, 2026-12-06, in a local session: a `command` hook on the matcher
`Bash|Read|Edit|Write|MultiEdit|NotebookEdit|mcp__.*` that reads `tool_name`, `tool_input.command` and
`tool_input.file_path`, then blocks with exit 2 and a stderr message, or with the JSON form.

### PostToolUse

CONFIRMED.
- stdin adds `tool_response` and `duration_ms`. Edit: `file_path`, `old_string`, `new_string`,
  `replace_all`. Write: `file_path`, `content`.
- Exit 2 shows stderr to Claude, but the tool has already run. JSON `{"decision":"block","reason":"..."}`
  puts the reason next to the tool result. `updatedToolOutput` changes only what Claude sees.
- An `Edit|Write` hook does not fire when Bash or another process rewrites the file.

### Stop

CONFIRMED.
- stdin: `stop_hook_active`, `last_assistant_message`, `background_tasks`, `session_crons`.
- Block with exit 2 and stderr, or JSON `{"decision":"block","reason":"..."}`. Practitioners on Hacker News
  report only exit 2 works. Use exit 2, which both sides accept.
- After 8 consecutive continuations the next block is overridden. The count resets when Claude calls a
  tool. Env var: `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`. Read `stop_hook_active` and exit 0 when it is true.

### SessionStart

CONFIRMED. Plain stdout is added to Claude's context. Exit 2 shows stderr to the user only. Matcher
values: `startup`, `resume`, `clear`, `compact`, `fork`.

## Rule files

CONFIRMED. `.claude/rules/*.md`, with optional frontmatter:

```markdown
---
paths:
  - "app/**/*.py"
  - "**/models.py"
---
Rules for Django models.
```

- `paths` takes a YAML list or a comma-separated string.
- A rule file with no `paths` loads at launch, every session, at the same priority as `.claude/CLAUDE.md`.
- Other frontmatter keys are ignored. If the YAML fails to parse, the file loads as if it had no `paths`.
- Open point: the context-window docs and the memory docs disagree on whether a path-scoped rule survives
  compaction. Keep anything that must hold mid-task in the root file or a hook.
- Source: https://code.claude.com/docs/en/memory.md

## Subagents

CONFIRMED. File: `.claude/agents/<name>.md`.
- Required: `name` (max 256 characters, no colon), `description`.
- Others: `tools`, `disallowedTools`, `model`, `permissionMode`, `maxTurns`, `autoCompactWindow`, `skills`,
  `mcpServers`, `hooks`, `memory` (`user`, `project`, `local`), `background`, `omitClaudeMd`, `effort`,
  `isolation` (`worktree`), `color`, `initialPrompt`, `experimental`.
- `model`: `sonnet`, `opus`, `haiku`, `fable`, a full model id, or `inherit`. An unset model inherits the
  parent's.
- `permissionMode`, `mcpServers` and `hooks` are ignored for plugin subagents.
- The Task tool was renamed Agent in v2.1.63. Permission rules read `Agent(Explore)`.
- Source: https://code.claude.com/docs/en/sub-agents.md

## Skills

CONFIRMED. File: `.claude/skills/<name>/SKILL.md`.
- Fields: `name`, `description`, `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`
  (default false), `user-invocable` (default true), `allowed-tools`, `disallowed-tools`, `model`, `effort`,
  `context` (`fork`), `agent`, `background`, `hooks`, `paths`, `shell`, `metadata`, `license`,
  `compatibility` (max 500 characters).
- `description` plus `when_to_use` is truncated at 1,536 characters in the skill listing. The platform
  docs state 1,024 for `description`. Unresolved. Stay under 1,024.
- Unknown fields are ignored silently.
- NOT FOUND: a maximum length for `name`, and minimum versions for these fields.
- `.claude/commands/` still works and is merged into skills.
- Source: https://code.claude.com/docs/en/skills.md

## Plugins and marketplaces

- CONFIRMED: a plugin is a directory with an optional `.claude-plugin/plugin.json`. Only `name` is
  required in the manifest. Default layout: `skills/<name>/SKILL.md`, `commands/`, `agents/`,
  `hooks/hooks.json`, `.mcp.json`, `.lsp.json`, `output-styles/`, `workflows/`, `themes/`,
  `monitors/monitors.json`, `bin/` (on the Bash PATH), `scripts/`.
- CONFIRMED: a CLAUDE.md in a plugin root is not loaded as context. `claude plugin validate` warns.
- CONFIRMED: namespacing. Skill `review` in plugin `my-plugin` is `/my-plugin:review`. Agents are
  `my-plugin:reviewer`.
- CONFIRMED: a marketplace is a repo or directory with `.claude-plugin/marketplace.json`. Sources: GitHub
  `owner/repo[#ref]`, any git URL `[#ref]`, a local path, a hosted `marketplace.json` URL.
- CONFIRMED: plugin ids are `name@marketplace`. The official marketplace is `claude-plugins-official`.
  `code-review@claude-plugins-official` and `commit-commands@claude-plugins-official` exist.
- PARTIAL: `enabledPlugins` is an object keyed by `plugin@marketplace` with `true` or `false`. The docs
  text fetched did not quote a full example. A working user settings file on this machine has that shape.
- PARTIAL: `extraKnownMarketplaces`. The docs' example settings page gives
  `{"acme-tools": {"source": {"source": "github", "repo": "acme-corp/claude-plugins"}}}`. A working user
  settings file on this machine has the same nested shape. Marketplaces it declares do not load until the
  folder is trusted.
- CONFIRMED: plugin sources `github`, `url` and `git-subdir` accept `ref` and a full 40-character `sha`
  (sha wins). `archive` sources accept `sha256`. A marketplace can be pinned with
  `/plugin marketplace add owner/repo#ref`.
- CONFIRMED: auto-update is on by default for official marketplaces and off for community, third-party and
  local ones.
- CLI: `claude plugin install|enable|disable|uninstall|update|list|details|prune|validate|eval`,
  `claude plugin marketplace add|list|update|remove`, `/plugin`, `/reload-plugins`, `--plugin-dir` (loads a
  plugin for one session), `--plugin-url`. `claude plugin details NAME` prints an always-on token figure.
- NOT FOUND: the `marketplace.json` schema (its fields, `strict`, the per-plugin `source` types). **Fetch the
  marketplace reference page before designing the repo layout.**
- NOT FOUND: `pyright-lsp` as a plugin id in the docs. A plugin's own `settings.json` and which keys it may
  set were not checked.
- Sources: https://code.claude.com/docs/en/discover-plugins.md, https://code.claude.com/docs/en/settings.md,
  https://code.claude.com/docs/en/plugins/manifest-reference, https://code.claude.com/docs/en/plugins/security.md

## MCP

- CONFIRMED: `.mcp.json` at the project root, shape `{"mcpServers":{"name":{"type":"http","url":"..."}}}`.
- CONFIRMED names: `enableAllProjectMcpServers`, `enabledMcpjsonServers`, `disabledMcpjsonServers`. The value
  format of the first was not quoted.
- Tool schemas are deferred by default through MCP tool search (`ENABLE_TOOL_SEARCH`). The section of the
  docs page that explains it was not read.

## GitHub Action

- CONFIRMED: `anthropics/claude-code-action@v1`.
- CONFIRMED inputs: `prompt`, `claude_args`, `anthropic_api_key`, `claude_code_oauth_token`, `github_token`,
  `plugin_marketplaces`, `plugins`, `settings`, `trigger_phrase`, `use_bedrock`, `use_vertex`, `use_foundry`.
  Named in text only: `allowed_bots`, `allowed_non_write_users`.
- NOT FOUND: `track_progress`, `use_sticky_comment`.
- `--max-turns` and `--model` go inside `claude_args`.
- Example from the docs' code-review workflow, with `claude_args` added. Not run by us:

```yaml
name: Code Review
on:
  pull_request:
    types: [opened, synchronize, ready_for_review, reopened]
jobs:
  review:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
      issues: read
      id-token: write
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 1
      - uses: anthropics/claude-code-action@v1
        with:
          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
          plugin_marketplaces: "https://github.com/anthropics/claude-plugins-official.git"
          plugins: "code-review@claude-plugins-official"
          prompt: "/code-review:code-review --comment ${{ github.repository }}/pull/${{ github.event.pull_request.number }}"
          claude_args: '--max-turns 5 --model claude-sonnet-5 --allowedTools "mcp__github_inline_comment__create_inline_comment"'
```

- The managed Code Review check concludes neutral, which GitHub counts as passing. Gating needs a job that
  parses the severity comment and fails on it.
- Source: https://code.claude.com/docs/en/github-actions.md

## CLAUDE.md

CONFIRMED.
- Target under 200 lines per file.
- `@path` imports work, relative to the importing file, up to four hops. Imports inside backticks or code
  blocks are ignored. Imports do not reduce cost: the imported file loads with its parent.
- `AGENTS.md` is read natively from v2.1.277, and only when no CLAUDE.md or CLAUDE.local.md exists in the
  working directory or above. A CLAUDE.md that contains `@AGENTS.md` works in any version.
- Audit command: `/doctor prompt-audit`, needs v2.1.283 or later.
- Source: https://code.claude.com/docs/en/memory.md

## Everything marked NOT FOUND, in one list

- The `marketplace.json` schema
- A quoted `enabledPlugins` example in the docs
- The value format of `enableAllProjectMcpServers`
- `pyright-lsp` as a documented plugin id
- `track_progress` and `use_sticky_comment` on the GitHub Action
- A maximum length for a skill `name`
- A documented `**/.env*` glob in permission rules
- Whether the `sandbox` block applies inside a cloud session
- How an `ask` rule or a hook's `permissionDecision: "ask"` is shown in the web or mobile UI
- The default permission mode of a cloud session
- The git author and committer identity of commits made in a cloud session
