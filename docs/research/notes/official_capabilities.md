---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: high
attribution: page
sources:
  - https://code.claude.com/docs/en/hooks
  - https://code.claude.com/docs/en/memory
  - https://code.claude.com/docs/en/settings
  - https://code.claude.com/docs/en/settings-example
  - https://code.claude.com/docs/en/sub-agents
---

# Official Claude Code repository-level and user-level configuration surfaces (state as of 2026-12-06)

Back to the [hub](../../HOME.md).

Method note. Every claim below was read on 2026-12-06 from the official docs at code.claude.com/docs/en/* (the same content served at docs.claude.com redirects there). The docs themselves are version-stamped ("v2.1.xxx"), and the changelog page shows releases 2.1.334 to 2.1.337 dated 2026-12-01 to 2026-12-04, so the pages reflect early December 2026. The docs carry no per-page publication dates. Version numbers are the only dating signal. No community blog posts were used. Anthropic engineering blog posts and the GitHub anthropics/claude-code release notes were NOT read (see Gaps). Some fetches were truncated by the fetch tool, which is flagged where it matters.

---

## 1. Hooks: events, types, input JSON, decision output, matchers, timeouts, locations

### Takeaway
Hooks are now a 34-event system (the hooks reference table) with five handler types (`command`, `http`, `mcp_tool`, `prompt`, `agent`), configured in any settings file, in plugins, in skill frontmatter or in subagent frontmatter. Hard enforcement goes through `PreToolUse` (`permissionDecision` allow/deny/ask/defer, or exit 2). Older posts list about 8 events and 2 types and miss most of this.

### Cited Findings
**Events (hooks reference table; matcher field in parentheses)** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Session: `SessionStart` (startup|resume|clear|compact|fork), `Setup` (init|maintenance; fires on `--init-only`, or `--init`/`--maintenance` with `-p`), `SessionEnd` (clear|resume|logout|prompt_input_exit|other), `InstructionsLoaded` (session_start|nested_traversal|path_glob_match|include|compact), `ConfigChange` (user_settings|project_settings|local_settings|policy_settings|skills), `CwdChanged`, `DirectoryAdded`, `FileChanged` (matcher = literal filenames such as `.envrc|.env`).
- Prompt: `UserPromptSubmit` (no matcher; can block), `UserPromptExpansion` (matcher = command name; can block), `PreSkillShellCommand` (matcher Bash|PowerShell; fires before a skill's injected `!` shell command; can block).
- Tool: `PreToolUse`, `PermissionRequest`, `PermissionDenied` (auto mode denied a call; can return `retry: true`), `PostToolUse`, `PostToolUseFailure`, `PostToolBatch` (after a whole parallel batch resolves, before next model call; can stop the loop). Matcher = tool name. MCP tools match as `mcp__<server>__<tool>`; use `mcp__memory__.*` (bare `mcp__memory` matches nothing); plugin servers are `mcp__plugin_<plugin>_<server>__<tool>`.
- Agent/task: `SubagentStart`, `SubagentStop` (matcher = agent type, e.g. `Explore`, custom, or `^my-plugin:reviewer$`), `TaskCreated`, `TaskCompleted`, `TeammateIdle`.
- Turn end: `Stop` (can continue the conversation), `StopFailure` (API error; matcher rate_limit|authentication_failed|billing_error|server_error|max_output_tokens|...).
- Context/model: `PreCompact` (manual|auto; can block), `PostCompact`, `PreModelSwitch` (can block), `PostModelSwitch`.
- Other: `Notification` (matchers permission_prompt, idle_prompt, auth_success, elicitation_dialog, agent_needs_input, agent_completed, plugin_notification and more), `MessageDisplay` (display-only), `WorktreeCreate`, `WorktreeRemove`, `Elicitation`, `ElicitationResult` (matcher = MCP server name).
- Changelog adds `Interrupt` (fires when a turn is interrupted; reports person, other session or system) in 2.1.335 (2026-12-03) — [Changelog](https://code.claude.com/docs/en/changelog). It was NOT in the hooks-page event table I read, so treat it as a possible docs lag.
- No matcher support (matcher silently ignored): UserPromptSubmit, PostToolBatch, Stop, TeammateIdle, TaskCreated, TaskCompleted, WorktreeCreate, WorktreeRemove, MessageDisplay, CwdChanged — [Hooks reference](https://code.claude.com/docs/en/hooks)

**Matcher evaluation** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- `"*"`, `""` or omitted = all. Only letters/digits/`_`/`-`/space/`,`/`|` = exact string or list. Any other character = JavaScript regex, unanchored (use `^Edit$`).

**Handler types and fields** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Common: `type`, `if` (one permission-rule string such as `"Bash(git *)"` or `"Edit(*.ts)"`; only evaluated on PreToolUse, PostToolUse, PostToolUseFailure, PermissionRequest, PermissionDenied, PreSkillShellCommand; best-effort, not a security boundary), `timeout` (seconds), `statusMessage`, `once` (only honored in skill frontmatter), `onFailure` ("continue"|"block", v2.1.295+).
- Default timeouts: 600 s for command/http/mcp_tool, 30 s prompt, 60 s agent, 30 s for UserPromptSubmit/PreModelSwitch/PostModelSwitch, 10 s MessageDisplay.
- `command`: `command`, optional `args` array (exec form, no shell), `async` (background, cannot block or decide), `asyncRewake` (background; exit 2 wakes Claude), `shell` ("bash"|"powershell").
- `http`: `url`, `headers` (with `$VAR` only for vars in `allowedEnvVars`), body is the input JSON, response body uses the same output schema. Org controls: `allowedHttpHookUrls`, `httpHookAllowedEnvVars`.
- `mcp_tool`: `server`, `tool`, `input` with `${path}` substitution from hook input (e.g. `${tool_input.file_path}`).
- `prompt`: LLM yes/no check; `prompt` with `$ARGUMENTS`, optional `model`, `timeout`, `continueOnBlock`. Model must return `{"ok": true|false, "reason": "...", "impossible": bool}`. On Stop/SubagentStop `ok:false` feeds the reason back and continues the turn; on PreToolUse `ok:false` denies the call.
- `agent`: same as prompt but spawns a verifier subagent with tools (up to 50 turns) returning `{ok, reason}`; docs mark it experimental; no `continueOnBlock`.
- Events supporting all five types: PermissionDenied, PostToolBatch, PostToolUse, PostToolUseFailure, PreToolUse, Stop, SubagentStop, TaskCompleted, TaskCreated, TeammateIdle, UserPromptExpansion, UserPromptSubmit. PermissionRequest supports all but `agent`. ConfigChange, CwdChanged, DirectoryAdded, Elicitation, ElicitationResult, FileChanged, InstructionsLoaded and others support only command/http/mcp_tool. — [Hooks reference, Prompt-based hooks](https://code.claude.com/docs/en/hooks)
- Matching hooks run in parallel. Identical handlers across settings files run once. More than 12 prompt/agent hooks run 12 at a time.

**Where hooks are configured** — [Hooks reference](https://code.claude.com/docs/en/hooks), [Settings reference](https://code.claude.com/docs/en/settings-reference)
- `~/.claude/settings.json`, `.claude/settings.json`, `.claude/settings.local.json`, managed settings (including server-managed; `hooks` and `statusLine` settable via Enterprise Admin Console from 2.1.336), plugin `hooks/hooks.json` (or manifest `hooks` key), skill frontmatter `hooks:`, subagent frontmatter `hooks:` (a `Stop` there becomes `SubagentStop`). Project-agent frontmatter hooks run only after folder trust.
- Controls: `disableAllHooks`, `allowManagedHooksOnly`. `/hooks` is a read-only browser. Edits to hooks in settings apply to the running session without restart ([Settings](https://code.claude.com/docs/en/settings)).
- Path variables: `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`. After entering a worktree, `${CLAUDE_PROJECT_DIR}` stays at the session-start root and the hook input `cwd` follows Claude ([Worktrees](https://code.claude.com/docs/en/worktrees)).
- Config shape: `{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"\"${CLAUDE_PROJECT_DIR}\"/.claude/hooks/block-rm.sh"}]}]}}` ([Example settings](https://code.claude.com/docs/en/settings-example)).

**Input JSON (stdin for command, body for http)** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Common: `session_id`, `prompt_id`, `transcript_path`, `cwd`, `scratchpad_dir` (v2.1.257+), `permission_mode` (default|plan|acceptEdits|auto|dontAsk|bypassPermissions), `effort.level`, `hook_event_name`, `agent_id`/`agent_type` (inside subagents). Tool events add `tool_name`, `tool_input`, `tool_use_id`; PostToolUse adds `tool_response` and `duration_ms`.
- SessionStart adds `source`, optional `model`, `agent_type`, `session_title`. UserPromptSubmit adds `prompt`. Stop adds `stop_hook_active`, `last_assistant_message`, `background_tasks`, `session_crons`. SubagentStop adds `stop_hook_active`, `agent_id`, `agent_type`, `agent_transcript_path`, `last_assistant_message`. PreCompact adds `trigger`, `custom_instructions`; PostCompact adds `trigger`, `compact_summary`.

**Exit codes** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- 0 = success; stdout parsed as JSON if it is a single JSON object; plain stdout becomes context on UserPromptSubmit, UserPromptExpansion, SessionStart, PostModelSwitch; on PreCompact it becomes compaction instructions.
- 2 = blocking error, stderr is the reason. Exit 2 blocks: PreToolUse, UserPromptSubmit, UserPromptExpansion, PreSkillShellCommand, PreCompact, PreModelSwitch, ConfigChange (except policy_settings), PostToolBatch, Elicitation, ElicitationResult; keeps Claude going on Stop/SubagentStop/TeammateIdle/TaskCompleted; rolls back TaskCreated; fails WorktreeCreate on any non-zero. Exit 2 on PostToolUse only shows stderr to Claude (tool already ran). Exit 2 is NOT a decision on PermissionRequest and has no effect on SessionStart, SubagentStart, Notification, SessionEnd and others.
- Any other code = non-blocking error unless `onFailure: "block"`. On PreToolUse a timeout does not block unless `onFailure:"block"`.

**JSON output** — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Universal: `continue` (false stops Claude; does not block PreToolUse alone), `stopReason`, `suppressOutput`, `systemMessage`, `terminalSequence`. `additionalContext`, `systemMessage` and plain stdout are capped at 10,000 chars.
- PreToolUse (inside `hookSpecificOutput`, with `hookEventName`): `permissionDecision` = allow|deny|ask|defer, `permissionDecisionReason`, `updatedInput` (replaces the entire input object, include unchanged fields), `additionalContext`. Multi-hook precedence deny > defer > ask > allow. `defer` needs `-p`. Top-level `decision`/`reason` is deprecated for this event. `allow` skips the prompt except for actions no mode auto-approves. A hook "allow" cannot override a deny rule or a critical-path `rm` block.
- PostToolUse: `updatedToolOutput` (must match the tool's output shape; `updatedMCPToolOutput` is the older MCP-only form), `decision:"block"`+`reason`, `additionalContext`, `classifierContext` (v2.1.236+).
- SessionStart: `additionalContext`, `initialUserMessage` (-p), `sessionTitle`, `watchPaths`, `reloadSkills`. SessionStart/Setup/CwdChanged/FileChanged hooks may append `export` lines to `$CLAUDE_ENV_FILE` so later Bash commands get env vars.
- UserPromptSubmit: `decision:"block"`+`reason`, `additionalContext`, `sessionTitle`, `suppressOriginalPrompt`.
- Stop/SubagentStop: `decision:"block"`+`reason` (Claude continues), or `hookSpecificOutput.additionalContext` (Claude continues with that text). Check `stop_hook_active` to avoid loops.
- PermissionRequest: `hookSpecificOutput.decision` = `{behavior: allow|deny, updatedInput, updatedPermissions[], message, interrupt}`. `updatedPermissions` entries: addRules, replaceRules, removeRules, setMode, addDirectories, removeDirectories with destination session|localSettings|projectSettings|userSettings.
- Changelog 2.1.334: managed PostToolUse hooks that rewrite output must return the tool's own output shape — [Changelog](https://code.claude.com/docs/en/changelog)

### Inferences
- For a Django repo the high-value pattern is PreToolUse (block `migrate`/destructive `manage.py` against non-local DBs, block edits to `migrations/` applied files, or deny writes to `.env`), PostToolUse on `Edit|Write` (ruff/black, `python -m py_compile`), Stop (run the fast test subset or a `prompt` hook), and SessionStart (print git branch/DB-migration state via `additionalContext`). These follow from the documented decision fields; the docs do not give a Django recipe.
- Permission rules (deny) are a stronger guardrail than `if` filters, because the docs call `if` best-effort and say a PreToolUse "allow" cannot beat deny rules.

### Gaps
- Per-event detail beyond ~character 300,000 of the hooks page was not read (page is 300k chars; I read 0-300k via three fetches, so coverage is near complete but the fetcher summarized rather than quoted). `PostToolBatch`, `Interrupt`, `MessageDisplay` output schemas not verified.
- Whether `Interrupt` is in the live hooks table is unverified (changelog says added 2.1.335).

---

## 2. Settings, permissions, modes, sandboxing, additionalDirectories, env

### Takeaway
Four settings scopes plus `--settings`: managed > command line > `.claude/settings.local.json` > `.claude/settings.json` > `~/.claude/settings.json`. Lists merge. Permission rules evaluate deny, then ask, then allow, first match wins. Auto mode is now the built-in starting mode for interactive sessions (v2.1.283+), and the project file cannot set `auto` or `bypassPermissions` as `defaultMode`.

### Cited Findings
**Files and precedence** — [Settings files and precedence](https://code.claude.com/docs/en/settings)
- User `~/.claude/settings.json`; shared project `.claude/settings.json` (commit it); project local `.claude/settings.local.json` (Claude Code adds it to global git excludes when it writes it; if hand-created, add to `.gitignore`); managed `managed-settings.json`, MDM, or server-managed (claude.ai console). Separate file `~/.claude.json` holds MCP servers, trust decisions, global config keys.
- Precedence, highest first: managed, `--settings`, project local, shared project, user. Environment variables are not a level; pairing is per key (e.g. `ANTHROPIC_MODEL` beats `model`).
- Arrays such as `permissions.allow` merge across files. `fallbackModel`, `modelPicker`, `availableModels`, `modelSettings` have their own rules.
- Local file approvals ("Yes, don't ask again") are written at the git repository root `.claude/settings.local.json`, resolved through worktrees to the main checkout (v2.1.211+).
- Managed exceptions (restrictive values honored from lower scopes): `disableClaudeAiConnectors`, `enableArtifact:false`, `permissions.blockReadsOutsideWorkingDirectories` (v2.1.257+), `permissions.blockWritesOutsideWorkingDirectories` (v2.1.314+), `permissions.denyInsteadOfPrompting` (v2.1.319+, user/`--settings` only), `autoMode.classifyAllShell`, `maxEffortLevel`, and others.
- Keys that never apply from the repo file: `permissions.defaultMode` values `auto` and `bypassPermissions` (since v2.1.257 for bypass); `autoMode`, `permissions.denyInsteadOfPrompting` (User or managed). Telemetry env vars in project `env` are ignored. `permissions.allow` rules, `permissions.additionalDirectories`, `extraKnownMarketplaces` and most `env` values apply only after each teammate trusts the folder; `deny` and `ask` rules apply immediately.
- `$schema`: `https://json.schemastore.org/claude-code-settings.json` (may lag the CLI). Settings are strict JSON (no comments). `claude doctor` lists rejected entries. `/status` shows loaded sources.
- Key index (settings reference): `permissions.{allow,ask,deny,defaultMode,additionalDirectories,disableBypassPermissionsMode,blockReadsOutsideWorkingDirectories,blockWritesOutsideWorkingDirectories,denyInsteadOfPrompting}`, `sandbox.*`, `enabledPlugins`, `extraKnownMarketplaces`, `strictKnownMarketplaces` (managed), `hooks`, `disableAllHooks`, `allowManagedHooksOnly`, `env`, `model`, `agent`, `outputStyle`, `effortLevel`, `modelSettings`, `language`, `apiKeyHelper`, `statusLine`, `autoMode`, `worktree.{baseRef,bgIsolation,sparsePaths,symlinkDirectories}`, `includeGitInstructions`, `attribution.{commit,pr,sessionUrl}`, `cleanupPeriodDays`, `autoMemoryEnabled`, `autoMemoryDirectory`, `claudeMdExcludes`, `skillOverrides`, `disableSkillShellExecution`, `enableAllProjectMcpServers`, `disableWorkflows`, `workflowSizeGuideline`, `plansDirectory` — [Settings reference (index only; page is 475k chars, I read the first 100k)](https://code.claude.com/docs/en/settings-reference), [Example settings](https://code.claude.com/docs/en/settings-example)
- Deprecated or removed keys: `includeCoAuthoredBy` (use `attribution`), `disableArtifact` (use `enableArtifact`), `keybindingFlavor` (no effect), `permissionExplainerEnabled` (removed 2.1.257), `taskOutputMaxChars` (removed 2.1.277), `teammateDefaultModel` (removed 2.1.234) — [Settings reference](https://code.claude.com/docs/en/settings-reference)

**Permission rule syntax** — [Configure permissions](https://code.claude.com/docs/en/permissions)
- Format `Tool` or `Tool(specifier)`. Evaluated deny, then ask, then allow; first match wins; specificity does not matter; an allow rule cannot carve an exception out of a deny. A bare tool name in deny (e.g. `Bash`) removes the tool from Claude's context.
- Bash: `*` wildcard anywhere; `Bash(npm run *)`; trailing ` *` also matches the bare command; `:*` suffix is an equivalent legacy form; put `*` after the subcommand (startup warning for `Bash(git * main)`). Compound commands (`&&`, `||`, `;`, `|`, `|&`, `&`, newline) must each be allowed; deny/ask match any subcommand. Built-in wrapper stripping: `timeout`, `time`, `nice`, `nohup`, `stdbuf`, `command`, `builtin`, `noglob`, bare `xargs`; `npx`, `docker exec`, `direnv exec` etc. are NOT stripped. Rules are not a security boundary (`/usr/bin/curl`, `bash -c`, `git -C . push` bypass `Bash(curl *)`, `Bash(git push *)`); use sandboxing or a PreToolUse hook for that.
- Read/Edit paths: `Read(./.env)`, `Read(./secrets/**)`; per the sandbox page, in Read/Edit rules `//path` is absolute and `/path` is project-relative (differs from sandbox paths). `Edit(*)` allow only pre-approves inside working directories; bare `Edit`/`Read` pre-approves everywhere. Read deny covers file tools and commands Claude Code recognizes such as `cat`, not every Bash read.
- WebFetch: `WebFetch(domain:example.com)`. Skills: `Skill(name)`, `Skill(name *)`; deny `Skill` disables all. Agents: `Agent(Explore)`, `Agent(model:opus)`, `Agent(isolation:worktree)` (parameter-match form `Tool(param:value)` works for deny/ask on built-in tools; not for `command`, `file_path`, `url`). Workflows: `Workflow`, `Workflow(<name>)`.
- MCP: `mcp__server`, `mcp__server__tool`, tool-name globs in deny/ask (`mcp__*`); allow globs only after a literal `mcp__<server>__` prefix. A settings-file `mcp__` rule with parentheses is skipped; use `--disallowedTools` for that.
- Read-only built-in Bash set (ls, cat, echo, pwd, head, tail, grep, find, wc, which, diff, stat, du, cd, read-only git) runs without prompting; not configurable except via ask/deny rules.
- `/permissions` shows rules and source file; changes apply to the next tool call in the same turn (v2.1.234+).

**Modes** — [Permission modes](https://code.claude.com/docs/en/permission-modes), [Configure permissions](https://code.claude.com/docs/en/permissions)
- `permissions.defaultMode` values: `default` (alias `manual`), `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`. Shift+Tab cycles default → acceptEdits → plan; `--permission-mode <mode>` at launch.
- Auto mode: a separate classifier (defaults to Claude Sonnet 5; override `CLAUDE_CODE_AUTO_MODE_MODEL`, v2.1.302+) reviews actions. Available on all plans; models: Opus 4.6+, Sonnet 4.6+, Haiku 5.5 or a Fable model on the Anthropic API (Bedrock/Vertex/Foundry need Sonnet 5+, Opus 4.7+). Built-in starting mode for terminal and VS Code since v2.1.283; `claude -p`/SDK start in Manual since v2.1.302. Broad allow rules (`Bash(*)`, `Bash(python*)`, `Agent`) are dropped on entering auto. Three consecutive or 20 total blocks pause auto and resume prompting. `claude auto-mode defaults` prints rules; `autoMode.{environment,allow,...}` customizes (user/managed only). Admins disable via `permissions.disableAutoMode:"disable"`.
- Plan mode: read-only exploration, plan written, approval offers "Yes, and use auto mode" / manual / keep planning; `/plan`, `--permission-mode plan`; `"defaultMode":"plan"` can be set project-wide.
- acceptEdits auto-approves edits plus `mkdir touch rm rmdir mv cp sed` in the working dir and `additionalDirectories`. dontAsk denies anything that would prompt (explicit allow rules and read-only still run). bypassPermissions: only in isolated environments; deny rules still apply; `permissions.disableBypassPermissionsMode:"disable"` blocks it.
- Protected paths prompt or are denied regardless of allow rules: `.git`, `.vscode`, `.idea`, `.husky`, `.devcontainer`, `.claude` (with exceptions such as `.claude/worktrees/`), `.mcp.json`, `.claude.json`, shell rc files, `.npmrc`, `.pre-commit-config.yaml`, `.gitmodules`. Critical-path `rm` (root, home, cwd and parents) is blocked even by allow rules or hooks.
- `permissions.additionalDirectories` and `/add-dir` / `--add-dir` extend the working directories (read, and edit under acceptEdits). Note `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` is needed to load their CLAUDE.md ([Memory](https://code.claude.com/docs/en/memory)).

**Sandboxing** — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Off by default. macOS Seatbelt, Linux/WSL2 bubblewrap; native Windows unsupported. Enable `sandbox.enabled:true` or `/sandbox`.
- Keys: `sandbox.failIfUnavailable`, `sandbox.allowUnsandboxedCommands` (false disables `dangerouslyDisableSandbox` retry), `sandbox.autoAllowBashIfSandboxed`, `sandbox.excludedCommands`, `sandbox.filesystem.{allowWrite,denyWrite,denyRead,allowRead}`, `sandbox.network.{allowedDomains,deniedDomains,allowManagedDomainsOnly,allowLocalBinding}`, `sandbox.credentials` (deny/mask files and env vars).
- Sandbox covers Bash/PowerShell/Monitor and children, NOT the Read/Edit/WebFetch tools, hooks, local MCP servers, or the status line. Writes under `.claude/settings*.json`, `.claude/hooks`, `.claude/skills`, `.mcp.json`, `.git/hooks`, `.git/config` are denied even in writable dirs.
- Managed `allowUnsandboxedCommands:false` or `allowManagedDomainsOnly:true` makes repo settings that loosen the sandbox ignored (v2.1.285).

**env** — [Settings](https://code.claude.com/docs/en/settings), [Example settings](https://code.claude.com/docs/en/settings-example)
- `env` block in any settings file sets variables for every session; follows normal scope precedence. Project `env` waits for folder trust. Documented variables include `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, `CLAUDE_CODE_DISABLE_WORKFLOWS`, `CLAUDE_CODE_AUTO_MODE_MODEL`.

### Inferences
- A committed `.claude/settings.json` for a Django repo should carry: deny rules (`Read(./.env*)`, `Read(./**/*.pem)`, `Bash(rm -rf *)`, `Bash(python manage.py flush *)`), narrow allow rules (`Bash(pytest *)`, `Bash(ruff *)`, `Bash(python manage.py makemigrations *)`, `Bash(python manage.py test *)`), ask for `Bash(git push *)`, hooks, `enabledPlugins`/`extraKnownMarketplaces`. `defaultMode` for team use should be `acceptEdits` or `plan`, since `auto` cannot be set from the project file.
- Because Bash deny rules are bypassable by alternate invocation, anything truly dangerous (prod DB access) needs the sandbox or a PreToolUse hook that inspects the command.

### Gaps
- The detailed text of the settings-reference page (475k chars) beyond the first 100k, and the permissions page's "Read and Edit" and "working directories" detail sections (only partly read through persisted output), were not fully verified. Path anchor rule `//` vs `/` comes from the sandbox page, not from the permissions page directly.
- `autoAllowBashIfSandboxed` semantics not defined in the portion read.
- Managed settings file locations per OS (managed-settings.md) not fetched. The memory page gives managed CLAUDE.md paths: macOS `/Library/Application Support/ClaudeCode/CLAUDE.md`, Linux/WSL `/etc/claude-code/CLAUDE.md`, Windows `C:\Program Files\ClaudeCode\CLAUDE.md`.

---

## 3. Memory and instructions: CLAUDE.md, rules, CLAUDE.local.md, auto memory, AGENTS.md

### Takeaway
CLAUDE.md files (managed, user, project, local) plus `.claude/rules/*.md` (optionally path-scoped) carry instructions. They are guidance, not enforcement. Claude Code can now read `AGENTS.md` natively (v2.1.277+) when no CLAUDE.md exists. Auto memory is on by default and stores `MEMORY.md` plus topic files under `~/.claude/projects/<project>/memory/`.

### Cited Findings
**CLAUDE.md** — [How Claude remembers your project](https://code.claude.com/docs/en/memory)
- Locations, broadest to most specific: managed policy file (OS paths above), `~/.claude/CLAUDE.md`, project `./CLAUDE.md` or `./.claude/CLAUDE.md`, local `./CLAUDE.local.md` (personal; add to `.gitignore`). Files in ancestor directories load at launch; files in subdirectories load on demand when Claude touches files there.
- `@path` imports: relative paths resolve from the importing file; recursive to a max depth of four hops. First use of external imports from a project shows an approval dialog; user-scope files load imports without it.
- Block-level HTML comments in CLAUDE.md are stripped before injection (free maintainer notes). A CLAUDE.md over 4 MiB is skipped. `/context all` and `/memory` list what loaded.
- `claudeMdExcludes` (glob list, absolute paths, any scope, arrays merge; cannot exclude managed CLAUDE.md). `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` loads CLAUDE.md from `--add-dir` directories.
- `/cd` loads the new folder's CLAUDE.md (changelog 2.1.334).
- CLAUDE.md in a plugin root is NOT loaded as context; `claude plugin validate` warns ([Manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference)).

**Rules** — [Memory](https://code.claude.com/docs/en/memory), [.claude directory](https://code.claude.com/docs/en/claude-directory)
- `.claude/rules/*.md` (recursive) and `~/.claude/rules/`. Rules without `paths:` frontmatter load at session start; with `paths:` (glob list) they load when Claude reads, writes, edits a matching file (also single-file Bash reads such as `cat`). Symlinks supported; targets outside the working directory need external-import approval and load only without a `paths` field. Nested braces in `paths` (e.g. `src/{a,b/{c,d}}/*.ts`) expand since 2.1.334. Rules are excluded if `project` is excluded from `--setting-sources` (v2.1.211+).

**AGENTS.md** — [Memory, AGENTS.md section](https://code.claude.com/docs/en/memory)
- Default (`claude-md-or-agents-md`): Claude reads `AGENTS.md` only if there is no `CLAUDE.md`, `.claude/CLAUDE.md` or `CLAUDE.local.md` in the working directory or any parent. Requires v2.1.277+. Other options: `claude-md-and-agents-md` (both) and `managed-only`. Setting goes under `pluginConfigs` for `cc-plugin-agents-md@builtin` in user, `--settings` or managed settings (ignored in project/local); plugin ID was `agents-md@builtin` before v2.1.285. To share one file with other tools, import it from CLAUDE.md with `@AGENTS.md`. `InstructionsLoaded` hooks do not fire for AGENTS.md read via the setting (they do when CLAUDE.md imports it).

**Auto memory** — [Memory](https://code.claude.com/docs/en/memory)
- Directory `~/.claude/projects/<project>/memory/`, keyed by git repo (worktrees share it). `MEMORY.md` index, first 200 lines or 25KB loaded at session start; topic files read on demand. Toggle in `/memory`; keys `autoMemoryEnabled`, `autoMemoryDirectory` (any scope). Excluded from the `cleanupPeriodDays` sweep (default 30 days, min 1). Subagents can have separate memory (`memory:` frontmatter).
- Docs state CLAUDE.md and auto memory are context, not enforced configuration; use a PreToolUse hook to block actions.

### Inferences
- For a Django SaaS repo, keep root `CLAUDE.md` short (commands, architecture, conventions, how to run tests), move per-area guidance into `.claude/rules/` with `paths:` (e.g. `paths: ["**/migrations/*.py"]`, `["**/models.py"]`, `["**/tests/**"]`), and put personal items in `CLAUDE.local.md`. If other tools already use `AGENTS.md`, either keep only AGENTS.md or add `@AGENTS.md` to CLAUDE.md.

### Gaps
- The CLAUDE.md size guidance (recommended line count) was not captured verbatim. The docs' "claude-ignores-the-end-of-my-subdirectory-claude-md" per-file limit for subdirectory CLAUDE.md and path-scoped rules was referenced but its number was not read.

---

## 4. Skills

### Takeaway
Skills (`.claude/skills/<name>/SKILL.md`) are the single mechanism for reusable prompts and slash commands. `.claude/commands/*.md` still works but is merged into skills. Skills can run in a forked subagent, restrict tools, carry hooks, and be path-scoped.

### Cited Findings
**Locations** — [Skills](https://code.claude.com/docs/en/skills)
- Enterprise (managed settings dir `.claude/skills/`), personal `~/.claude/skills/<name>/SKILL.md`, project `.claude/skills/<name>/SKILL.md`, nested `<subdir>/.claude/skills/` (loads when Claude touches files there), `--add-dir` directories, plugin `skills/` (namespaced `/plugin:skill`), claude.ai synced skills in `~/.claude/skills/synced/` (v2.1.273+, `syncClaudeAiSkills:false` disables). Precedence enterprise > personal > project. In worktrees without `.claude/skills`, the main checkout's skills are used (v2.1.277+). Folder names `synced` and `anthropic-skills` are reserved. Changes are live-detected; `/reload-skills`.

**Frontmatter** — [Skills](https://code.claude.com/docs/en/skills), [.claude directory](https://code.claude.com/docs/en/claude-directory)
- `name`, `description` (+ `when_to_use`; listing truncated at 1,536 chars combined), `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model` (or `inherit`), `effort` (low|medium|high|xhigh|max), `context: fork`, `agent` (Explore|Plan|general-purpose|custom), `background` (with fork; default true; `false` accepted in skill frontmatter per changelog 2.1.337), `hooks`, `paths`, `shell` (bash|powershell), `metadata`, `license`, `compatibility`. Unknown fields silently ignored. YAML must start on line 1. Outside Claude Code (claude.ai upload, Skills API) only name, description, license, compatibility, metadata, allowed-tools are accepted.
- Invocation: default both user and model; `disable-model-invocation: true` = user only and description not in context; `user-invocable: false` = model only. `skillOverrides` setting ("on"|"name-only"|"user-invocable-only"|"off"). Deny rule `Skill(name)`.
- Substitutions: `$ARGUMENTS`, `$ARGUMENTS[N]`/`$N`, `$name`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`.
- Dynamic context: `` !`command` `` or a fenced ```! block runs before the skill reaches Claude; failing command aborts the invocation; `disableSkillShellExecution:true` turns it off; `PreSkillShellCommand` hook can log or block (PreToolUse does not fire for them).
- Bundled supporting files: `SKILL.md` (keep under 500 lines), `reference.md`, `examples.md`, `scripts/` (executed, not loaded). Compaction re-attaches the first 5,000 tokens of each invoked skill, 25,000 combined.
- Forked skill gets the body as its prompt without conversation history; guideline-only skills return empty.
- Bundled skills: `/doctor` (incl. `prompt-audit` v2.1.283+), `/code-review`, `/batch`, `/debug`, `/loop`, `/simplify`, `/init`, `/security-review`, `/run`, `/verify`, `/run-skill-generator`, `/claude-api` (subcommands incl. `harness-audit` v2.1.335+), `/skill-doctor` (v2.1.252+), `/workflow-authoring`. A project/personal skill named `verify` or `simplify` runs before each commit (v2.1.286+). `disableBundledSkills` turns them off.
- MCP servers can provide skills (v2.1.331+); `allowed-tools`, `hooks`, `model`, `paths` ignored for those.
- `allowManagedPermissionRulesOnly` makes project/personal `allowed-tools` ignored (v2.1.282+). `strictPluginOnlyCustomization` can strip `hooks` from personal/project skills.

### Inferences
- Good fits for a Django repo: `/migrate-check` (`disable-model-invocation: true`, `allowed-tools: Bash(python manage.py makemigrations --check *)`), a model-invoked `django-conventions` skill with `paths: ["**/models.py"]`, a `context: fork, agent: Explore` research skill for tracing code, and a `verify` skill (which the commit-time behaviour will run).
- Older posts say "custom slash commands live in .claude/commands". That still works but new work should use skills.

### Gaps
- Last ~12k chars of the skills page (evals section with skill-creator) not read. Description-listing budget across all skills (context cost cap) not captured beyond the 1,536 per-skill figure.

---

## 5. Subagents

### Takeaway
Subagents are Markdown files with YAML frontmatter in `.claude/agents/` or `~/.claude/agents/`. The Task tool was renamed Agent in v2.1.63 (`Task(...)` still works as an alias). Frontmatter now covers tools, model, effort, permissionMode, isolation (worktree), memory, hooks, MCP servers, skills and more.

### Cited Findings
- Locations and priority: managed settings > `--agents` JSON > `.claude/agents/` > `~/.claude/agents/` > plugin `agents/`. Project discovery walks up to the repo root; nearest wins. Recursive scan; identity from `name`. `--agents` accepts a file path in `-p` mode (v2.1.281+). — [Subagents](https://code.claude.com/docs/en/sub-agents)
- Frontmatter (camelCase; only `name` and `description` required): `name`, `description`, `tools`, `disallowedTools`, `model` (sonnet|opus|haiku|fable|full ID|inherit), `permissionMode` (default|acceptEdits|auto|dontAsk|bypassPermissions|plan), `maxTurns`, `autoCompactWindow` (min 100000, v2.1.296+), `skills` (up to 32 preloaded), `mcpServers`, `hooks`, `memory` (user|project|local), `background`, `omitClaudeMd` (v2.1.271+), `effort`, `isolation: worktree`, `color`, `initialPrompt`, `experimental.cacheTtl` (5m|1h, v2.1.248+). Plugin subagents ignore `hooks`, `mcpServers`, `permissionMode`. Debug typos with `claude --debug` and search `does not recognize or apply` (v2.1.296+). — [Subagents](https://code.claude.com/docs/en/sub-agents)
- Built-ins: Explore (read-only, omits CLAUDE.md and git status; Opus/parent's model), Plan, general-purpose, claude (catch-all, default for background sessions), statusline-setup (Sonnet), claude-code-guide (Haiku), web-fetch (Haiku). Disable with `permissions.deny: ["Agent(Explore)"]`, `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` (v2.1.198+), `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS=1`. A user/project agent named `Explore` overrides it. — [Subagents](https://code.claude.com/docs/en/sub-agents)
- Model precedence: per-invocation `model` param, then definition `model`, then `CLAUDE_CODE_SUBAGENT_MODEL`, then parent. `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` (v2.1.257+) overrides all. Effort: Agent tool `effort` param (v2.1.292+), frontmatter, `CLAUDE_CODE_EFFORT_LEVEL` overrides both.
- Restricting tools: `tools` allowlist (inherits all if omitted), `disallowedTools` denylist applied first. A `disallowedTools` entry like `Bash(git push *)` removes the whole Bash tool; use `permissions.deny` for command-level blocks. MCP: `mcp__github__*` in `tools`; `mcp__*` in `disallowedTools`. Restrict which subagents a main-thread agent can spawn with `tools: Agent(worker, researcher)` (only for `claude --agent`; ignored in a subagent definition). Always removed for subagents: AskUserQuestion, EndConversation, EnterPlanMode, ExitPlanMode (unless plan), ScheduleWakeup, Workflow and others.
- Permission modes: if parent is `bypassPermissions`/`acceptEdits`/auto, parent mode wins; if parent is plan, stays plan; in default/dontAsk the subagent's `permissionMode` applies.
- Memory scopes: `user` = `~/.claude/agent-memory/<agent>/`, `project` = `.claude/agent-memory/<agent>/` (recommended), `local` = `.claude/agent-memory-local/<agent>/`; first 200 lines or 25KB of its `MEMORY.md` load; requires auto memory on.
- Worktree isolation (`isolation: worktree`): branches from default branch, auto-removed if unchanged, git redirected into main checkout is blocked.
- Run whole session as an agent: `claude --agent <name>` or `"agent": "<name>"` in settings. Limits: 20 concurrent (`CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`, v2.1.217+), nesting depth 3 (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`). Custom subagents spawned from the main conversation run in the background by default; `CLAUDE_CODE_FORK_SUBAGENT=0` lets Claude wait. Resume via SendMessage. Transcripts under `~/.claude/projects/{project}/{sessionId}/subagents/`.
- Descriptions of all non-built-in subagents should stay under 15,000 tokens (startup warning). Subagent final reports are scanned for imitation system tags.

### Inferences
- A Django-oriented set: `code-reviewer` (tools Read, Grep, Glob, Bash; model sonnet), `migration-auditor` (read-only, checks reversible migrations and tenant scoping), `test-writer` (isolation worktree), `security-reviewer`. Pinning `model` per agent avoids the "everything on Opus" cost default.

### Gaps
- Last ~14k chars of the subagents page (rest of context/startup section) not read. "Fork the current conversation" (CLAUDE_CODE_FORK_SUBAGENT) semantics only seen in passing.

---

## 6. Plugins and marketplaces

### Takeaway
A plugin is a directory with optional `.claude-plugin/plugin.json` plus skills, agents, hooks, MCP/LSP servers, output styles, workflows, themes, monitors, `bin/`. A repo enables plugins for everyone by committing `enabledPlugins` and `extraKnownMarketplaces` in `.claude/settings.json`, but each teammate must still trust the folder and, for external-source plugins, install once. `claude plugin eval` (plugin evals) is a shipped command.

### Cited Findings
- Structure (default layout): `.claude-plugin/plugin.json`, `skills/<name>/SKILL.md`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json`, `.lsp.json`, `output-styles/`, `workflows/`, `themes/`, `monitors/monitors.json`, `bin/` (on Bash PATH), `scripts/`. Only `name` is required in the manifest (kebab-case; names starting `claude-`, `anthropic-`, `cc-plugin-` etc. are reserved). Manifest fields: `displayName`, `version`, `description`, `author`, `license`, `keywords`, `defaultEnabled`, `engines` (`claude-code` semver range, v2.1.323+), `dependencies`, `network.hosts` (v2.1.328+), `userConfig`, `channels`, `skills`, `commands`, `agents`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`, `experimental.{themes,monitors,evals}`. Paths must start with `./` and stay inside the plugin. `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_PLUGIN_DATA}`. Validate with `claude plugin validate [--strict]`. — [Manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference)
- Namespacing: skill `review` in plugin `my-plugin` is `/my-plugin:review`; agents `my-plugin:reviewer`. — [Plugins overview](https://code.claude.com/docs/en/plugins/overview)
- Marketplace = repo or directory with `.claude-plugin/marketplace.json`. Sources: GitHub `owner/repo[#ref]`, any git URL `[#ref]`, local path, hosted `marketplace.json` URL. Anthropic's official marketplace `claude-plugins-official` is auto-added on first interactive terminal start (unless managed policy blocks); a separate community marketplace (`claude-community`) is not auto-added. Auto-update is on by default only for official marketplaces and ones added from claude.ai. — [Install and manage plugins](https://code.claude.com/docs/en/plugins/install), [Plugins overview](https://code.claude.com/docs/en/plugins/overview)
- Scopes: user (`~/.claude/settings.json` `enabledPlugins`), project (`.claude/settings.json`), local (`.claude/settings.local.json`); local overrides project overrides user. Project scope turns it on for collaborators but each runs `claude plugin install <name>@<marketplace> --scope project` once ("Enabled in project settings but not installed"). — [Install and manage plugins](https://code.claude.com/docs/en/plugins/install)
- Team file example (verbatim shape): `"extraKnownMarketplaces": {"acme-tools": {"source": {"source": "github", "repo": "acme-corp/claude-plugins"}}}`, `"enabledPlugins": {"code-formatter@acme-tools": true}`. Allow rules and `extraKnownMarketplaces` take effect after folder trust. — [Example settings](https://code.claude.com/docs/en/settings-example)
- Managed: `strictKnownMarketplaces` allowlist; force-install and pre-install via managed settings ([Manage plugins for your organization](https://code.claude.com/docs/en/plugins/org) is linked; not fetched).
- CLI: `claude plugin install|enable|disable|uninstall|update|list|details|prune|validate|eval`, `claude plugin marketplace add|list|update|remove`, `/plugin`, `/reload-plugins`, `--plugin-dir` (session-only load), `--plugin-url`. `claude plugin install <p> --marketplace <source>` (v2.1.292+ shell; v2.1.275+ in-session). `claude plugin details <name>` shows always-on token cost.
- Cloud sessions do not load plugins from local settings; with several repos only `enabledPlugins` and `extraKnownMarketplaces` are read from each repo's settings and declared marketplaces are still not added in cloud sessions. — [Settings, cloud sessions](https://code.claude.com/docs/en/settings)
- Plugin evals: `claude plugin eval .` runs a suite in `evals/` (each case a directory with `prompt.md` and/or `case.yaml` and `graders/*`). Grader kinds seen: `regex`, `llm` (rubric judged by a second model), `baseline`, and `tool_used: Skill`; "There are no custom-code graders." Each case runs 3 times by default; compares with-plugin against a no-plugin baseline (`--ablation none` to skip); `claude plugin eval init` generates the suite; `--eval-dir` or `experimental.evals` changes the directory; `--judge-model`; report HTML under `evals/results/<timestamp>/`; needs git 2.31+ if git is present; costs real model usage. Separate from skill-creator's `evals/evals.json`. — [Test plugins with evals](https://code.claude.com/docs/en/plugin-evals)
- "Mods": plugins with a JavaScript hooks module that can draw panes and add commands; some are built in. — [Plugins overview](https://code.claude.com/docs/en/plugins/overview)

### Inferences
- A repo-pinned setup is: commit `.claude/settings.json` with `extraKnownMarketplaces` plus `enabledPlugins`, and document `claude plugin install … --scope project` in the README. For a single-repo setup, plain `.claude/skills|agents|hooks` avoids the install step entirely, so plugins pay off only when reused across repos.

### Gaps
- Marketplace reference schema (`marketplace.json` fields, `strict`, `source` types per plugin entry) not fetched. Org plugin controls page not fetched. Exact eval file formats (`case.yaml` keys, grader frontmatter) not captured.
- Which first-party plugins exist in `claude-plugins-official` was not enumerated.

---

## 7. Other surfaces: commands, output styles, status line, MCP, worktrees, background tasks, workflows, scheduled/cloud agents, web, Agent SDK, headless

### Takeaway
All of these are documented and configurable. Notable 2026 changes: dynamic workflows (Workflow tool, `.claude/workflows/*.js`), cloud scheduled tasks (formerly "routines"), `claude -p --bare`, WebSocket MCP and SSE deprecation, `AGENTS.md` support, and the built-in auto mode default.

### Cited Findings
**Commands** — [Skills](https://code.claude.com/docs/en/skills), [.claude directory](https://code.claude.com/docs/en/claude-directory)
- `.claude/commands/*.md` and `~/.claude/commands/` still work; "commands have been merged into skills"; commands accept the skill fields except `name` and `paths`. Plugin manifest `commands` can also be an object map (`source` or `content`).

**Output styles** — [Output styles](https://code.claude.com/docs/en/output-styles)
- Built-in: Default, Proactive, Concise, Explanatory, Learning. Custom: Markdown in `.claude/output-styles/` (also `~/.claude/output-styles/`, managed dir, and nearer `.claude/` dirs win), frontmatter `name`, `description`, `keep-coding-instructions`, `force-for-plugin`. Select with `outputStyle` (case-sensitive) or `/output-style` (works in `-p` since v2.1.269). `/output-style` and `/config` write to `.claude/settings.local.json`. Styles apply to the main conversation and forks, not other subagents. Terminal reads styles at startup. Styles are instructions, not enforcement.

**Status line** — [Status line](https://code.claude.com/docs/en/statusline), [Example settings](https://code.claude.com/docs/en/settings-example)
- `"statusLine": {"type":"command","command":"...","padding":2}`, optional `refreshInterval` (seconds, min 1), `hideVimModeIndicator`. Script gets JSON on stdin including `model.display_name`, `context_window.used_percentage`, `rate_limits.five_hour/seven_day`. `/statusline` command and `statusline-setup` agent create it. Changelog 2.1.336: `used_percentage`/`remaining_percentage` now count against the auto-compact window. `disableAllHooks` also disables the status line.

**MCP** — [MCP](https://code.claude.com/docs/en/mcp) (first 100k of 191k chars read)
- Scopes: local (default, in `~/.claude.json` per project), project (`.mcp.json` at repo root, committed), user (`~/.claude.json`). Precedence local > project > user > plugin > claude.ai connectors; managed `managedMcpServers` (v2.1.259+) ranks above. `.mcp.json` shape: `{"mcpServers": {"name": {"type":"http","url":"...","headers":{...}} | {"type":"stdio","command":"npx","args":[...],"env":{...}}}}`. Types: `http` (recommended), `sse` (deprecated), `stdio`, `ws` (new, no OAuth). `${VAR}` and `${VAR:-default}` expansion in command/args/env/url/headers. Credential-named variables read as empty in remote `url`/`headers`.
- Project servers prompt for approval in interactive sessions (`claude mcp reset-project-choices`); `-p` and SDK load them without a prompt unless `--bare`/`--strict-mcp-config`. Keys: `enableAllProjectMcpServers`, `enabledMcpjsonServers`, `disabledMcpjsonServers` (a disable entry in any file always wins); approvals in a committed settings file are ignored in an untrusted folder. Tool schemas are deferred by default via MCP tool search (`ENABLE_TOOL_SEARCH`). CLI: `claude mcp add --transport http|stdio ...`, `add-json`, `list`, `get`, `remove`, `login`. MCP tasks (v2.1.304+). Managed allow/deny: `allowedMcpServers`, `deniedMcpServers`, `allowManagedMcpServersOnly`.

**Worktrees** — [Worktrees](https://code.claude.com/docs/en/worktrees)
- `claude --worktree <name>` / `-w` creates `.claude/worktrees/<name>/` on branch `worktree-<name>` from the default branch (`worktree.baseRef`: `"fresh"` default or `"head"`). `--worktree "#1234"` branches from a PR. `.worktreeinclude` (gitignore syntax) copies gitignored files such as `.env`. `EnterWorktree`/`ExitWorktree` tools; `isolation: worktree` for subagents; `WorktreeCreate`/`WorktreeRemove` hooks replace git logic (non-git VCS); settings `worktree.{baseRef,bgIsolation,sparsePaths,symlinkDirectories}`. Add `.claude/worktrees/` to `.gitignore`. While isolated, edits, cwd and git redirects into the main checkout are blocked. Project plugins and permission approvals are shared with the main checkout.

**Workflows / multi-agent** — [Dynamic workflows](https://code.claude.com/docs/en/workflows), [Run agents in parallel](https://code.claude.com/docs/en/agents)
- A dynamic workflow is a JavaScript script Claude writes that orchestrates many subagents via `agent()`, `pipeline()`, `parallel()`, `phase()`, `log()`; saved to `.claude/workflows/` (project) or `~/.claude/workflows/` and run as `/<name>`; `/workflows` shows progress. Trigger by asking for a workflow, the keyword `ultracode`, or `/effort ultracode`. Bundled: `/deep-research`. Limits: 16 concurrent agents by default (`CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS` 1-256, v2.1.269+), 4,096 items per `parallel`/`pipeline`, 1,000 `agent()` calls per run. Settings: `disableWorkflows`, `workflowSizeGuideline` (unrestricted|small|medium|large), `subagentPromptCacheTtl`. Allow with `Workflow` or `Workflow(<name>)` rules. Plugins can ship `workflows/`. Available on paid plans, API, Bedrock, Vertex, Foundry.
- Other multi-agent pages in the index (titles only, not read): agent view, agent teams, cross-session messaging, channels, `/goal`, Code Mode, advisor tool, Claude Tag. — [Docs index](https://code.claude.com/docs/llms.txt)

**Background tasks / schedules** — [Scheduled tasks (cloud)](https://code.claude.com/docs/en/routines), [Headless](https://code.claude.com/docs/en/headless)
- Cloud scheduled tasks (formerly routines; research preview): saved prompt + repos + connectors on Anthropic cloud (or self-hosted environments), triggers = schedule (cron, UTC unless `CRON_TZ=`), API (HTTP POST with bearer token), GitHub events. Created at claude.ai/code/routines or `/schedule`. Each repo cloned per run; changes on `claude/`-prefixed branches; skills committed to the repo are available; tasks belong to the individual account. Plans: Pro, Max, Ultra, Team, Enterprise. Local alternatives: `/loop` (scheduled-tasks page) and Desktop scheduled tasks.
- Background sessions via `claude --bg` and agent view (`~/.claude/jobs/`, `daemon/`); `--bg` is rejected with `-p`.

**Claude Code on the web / cloud** — [Settings, cloud sessions](https://code.claude.com/docs/en/settings)
- A cloud session starts on a fresh clone; the committed `.claude/settings.json` applies (single-repo sessions); user and local settings do not; only server-managed settings reach it. CLAUDE.md, skills committed to the repo carry over; cloud environment config is separate (cloud-environments page not fetched).

**Headless / Agent SDK** — [Run Claude Code programmatically](https://code.claude.com/docs/en/headless)
- `claude -p "prompt"` with `--output-format text|json|stream-json`, `--json-schema` (result in `structured_output`), `--allowedTools`, `--permission-mode`, `--permission-prompts none` (v2.1.259+), `--append-system-prompt[-file]`, `--continue`/`--resume`, `--max-budget-usd`, `--no-session-persistence`, `--mcp-config`, `--agents`, `--plugin-dir`. `--bare` skips hooks, skills, commands, subagents, MCP, auto memory and CLAUDE.md for fast scripted runs and "will become the default for -p in a future release". Without `--bare`, `-p` runs the project's `.claude/settings.json` hooks and `.mcp.json` servers even in an untrusted folder. `claude -p`/SDK start in Manual mode since v2.1.302. Changelog 2.1.337: `-p`/SDK runs end with `is_error: true` and exit 1 when auto mode could not check an action (`CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR=1` opts out). Docs call the programmatic interface the Agent SDK (CLI, Python, TypeScript packages), with its own hooks (callbacks), permissions, subagents, skills, plugins and sessions pages. — [Docs index](https://code.claude.com/docs/llms.txt)

### Inferences
- For CI on a Django repo: `claude -p --bare --permission-mode dontAsk --allowedTools "Read,Grep,Bash(pytest *)" --output-format json` plus `--settings` for explicit config gives deterministic behavior, because bare mode ignores repo hooks and CLAUDE.md. If you want repo hooks and CLAUDE.md in CI, omit `--bare`, but then project hooks and MCP servers run without a trust prompt.
- Worktrees plus `.worktreeinclude` (`.env`, local DB config) suit parallel feature work; subagent `isolation: worktree` suits mechanical multi-file refactors.

### Gaps
- Not read: Agent SDK reference pages (TypeScript/Python option names), cloud-environments page (setup scripts, network allowlist), agent teams, agent view, channels, `/goal`, Code Mode, advisor tool, desktop scheduled tasks, GitHub Actions, Claude Code on the web quickstart limits.
- MCP page: tool search details, managed MCP (`managed-mcp.json`) and full permission-rule section were beyond the first 100k chars and not read.
- Exact CLI flag list (`cli-reference`) was not fetched.

---

## 8. What changed in 2026 that older blog posts get wrong

### Takeaway
Hooks grew from ~8 events and 2 types to 34+ events and 5 types; commands merged into skills; Task became Agent; AGENTS.md is natively read; auto mode and the permission-mode set changed; plugins/marketplaces, workflows, worktrees, scheduled tasks and plugin evals are new or renamed. Several settings keys were removed.

### Cited Findings
- Task tool renamed Agent in v2.1.63; `Task(...)` kept as alias — [Subagents](https://code.claude.com/docs/en/sub-agents). Only the version is dated by the docs; I could not confirm the calendar date of v2.1.63 (see Gaps).
- Commands merged into skills; `.claude/commands/` still works — [Skills](https://code.claude.com/docs/en/skills)
- Hooks: new events beyond the classic set include `Setup`, `UserPromptExpansion`, `PreSkillShellCommand`, `PermissionRequest`, `PermissionDenied`, `PostToolUseFailure`, `PostToolBatch`, `MessageDisplay`, `SubagentStart`, `TaskCreated`, `TaskCompleted`, `StopFailure`, `TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `DirectoryAdded`, `FileChanged`, `WorktreeCreate`, `WorktreeRemove`, `PostCompact`, `PreModelSwitch`, `PostModelSwitch`, `Elicitation`, `ElicitationResult`, and `Interrupt` (2.1.335). New hook types: `http`, `mcp_tool`, `prompt`, `agent`. New fields: `if`, `args` exec form, `async`/`asyncRewake`, `onFailure`, `continueOnBlock`. PreToolUse `permissionDecision` gained `defer`; top-level `decision`/`reason` is deprecated for PreToolUse; PostToolUse can rewrite output with `updatedToolOutput` — [Hooks reference](https://code.claude.com/docs/en/hooks), [Changelog](https://code.claude.com/docs/en/changelog). Which of these arrived in 2026 specifically is NOT dated by the docs.
- Permissions: auto mode exists with a classifier; auto became the built-in starting mode in v2.1.283; `dontAsk` mode; `Tool(param:value)` rules; `Bash` wildcard rules are `Bash(cmd *)` with `:*` as a legacy equivalent; project `defaultMode` can no longer be `auto` or `bypassPermissions`; `bypassPermissions` from project/local files stopped working in v2.1.257; `permissions.blockReadsOutsideWorkingDirectories`/`blockWritesOutsideWorkingDirectories` — [Permission modes](https://code.claude.com/docs/en/permission-modes), [Settings](https://code.claude.com/docs/en/settings)
- Memory: `AGENTS.md` direct read (v2.1.277), `.claude/rules/` with `paths:`, `claudeMdExcludes`, auto memory with `autoMemoryEnabled`/`autoMemoryDirectory`, HTML comment stripping — [Memory](https://code.claude.com/docs/en/memory)
- `CLAUDE.local.md` is still documented and loaded (no deprecation seen) — [Memory](https://code.claude.com/docs/en/memory). Contradiction with older claims that it was deprecated: not supported by the 2026 docs I read.
- Plugins: `claude plugin ...` CLI, `plugin eval`, `plugin validate`, `engines`, `dependencies`, `userConfig`, mods, claude.ai synced plugins/skills (v2.1.273+) — [Install and manage plugins](https://code.claude.com/docs/en/plugins/install)
- Renames/removals: routines → cloud scheduled tasks; `claude project purge` → `claude purge` (v2.1.288); `agents-md@builtin` → `cc-plugin-agents-md@builtin` (v2.1.285); `includeCoAuthoredBy` → `attribution`; `disableArtifact` → `enableArtifact`; `modelPricing` keys renamed `cacheWrite5m`, `cacheWrite1h`, `longPrompt` (2.1.334); top-level `themes`/`monitors` manifest keys moved under `experimental`; `TypeScript SDK V2 session API` page is titled "(removed)". — [Scheduled tasks](https://code.claude.com/docs/en/routines), [.claude directory](https://code.claude.com/docs/en/claude-directory), [Memory](https://code.claude.com/docs/en/memory), [Settings reference](https://code.claude.com/docs/en/settings-reference), [Changelog](https://code.claude.com/docs/en/changelog), [Manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference), [Docs index](https://code.claude.com/docs/llms.txt)
- MCP: SSE transport deprecated, `ws` added, `--transport http` falls back to SSE (v2.1.265), MCP client runtime v2 with protocol revision 2026-07-28 default in some sessions from v2.1.274 — [MCP](https://code.claude.com/docs/en/mcp)
- Model and tooling names in the docs now include Sonnet 5, Opus 4.7/4.6, Haiku 5.5 and "Fable"; `effort` levels low|medium|high|xhigh|max plus `ultracode` — [Permission modes](https://code.claude.com/docs/en/permission-modes), [Subagents](https://code.claude.com/docs/en/sub-agents), [Workflows](https://code.claude.com/docs/en/workflows)

### Inferences
- Any guide that tells you to put hooks only in `~/.claude/settings.json` with `command` type, to rely on `bypassPermissions` or `auto` in the project file, or to use `.claude/commands/` as the primary mechanism is outdated against the December 2026 docs.

### Gaps
- No calendar dates were found for most version numbers (only 2.1.334 to 2.1.337 = 2026-12-01 to 2026-12-04, and one example report timestamp 2026-09-10 in the plugin evals page). The GitHub changelog (anthropics/claude-code CHANGELOG.md) was not read, so I cannot say which items landed in 2026 versus late 2025. The in-docs changelog page is 1.58M chars and I only read the newest ~100k.
- Anthropic engineering blog posts on Claude Code best practices were not fetched. The docs index lists a "Best practices for Claude Code" page (https://code.claude.com/docs/en/best-practices) and "Set up Claude Code in a monorepo or large codebase" (https://code.claude.com/docs/en/large-codebases) that I did not read.
- Pages listed in the docs index but not read: features-overview, hooks-guide, debug-your-config, env-vars, cli-reference, tools-reference, managed-settings, plugins/loading, plugins/org, plugins/marketplace-reference, agent-sdk/*.
