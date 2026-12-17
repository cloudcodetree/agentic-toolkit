# quality-guardrails

Hooks that stop a risky action before it happens, and say plainly what state the session is in. They refuse a secret written into a file or a command, a force-push to a protected branch, a commit that skips the project's checks or carries a secret-bearing or oversized file, and a write to production config. Opt-in rules keep commits off protected branches, keep the main checkout read-only, cap token spend, run the tests before the session stops, format each file the session writes, and log every tool call. With no settings file the blocks that are almost never wrong are on and everything that could interrupt normal work is off.

```
claude plugin install quality-guardrails@agentic-toolkit
```

## Pieces

| Piece | Runs on | Default | Use |
|---|---|---|---|
| `hooks/secrets-guard.py` | PreToolUse: Write, Edit, MultiEdit, NotebookEdit, Bash | on | Refuses a write, an edit or a shell command that holds a secret-shaped string. Placeholders and variable references pass. |
| `hooks/git-guard.py` | PreToolUse: Bash | on | Refuses a force-push to a protected branch, `--no-verify`, and a commit that holds a secret-bearing file, a secret-shaped string or an oversized file. Opt-in: no commits or pushes on a protected branch. |
| `hooks/path-guard.py` | PreToolUse: Write, Edit, MultiEdit, NotebookEdit, Bash | on | Refuses a write to a production config file or to the guard's own settings, and removing, moving or replacing a folder that holds those settings. Always refuses a write to the trust record and `guardrails-trust --yes`, even with `path_guard` off. Opt-in: the main checkout is read-only, so edits happen in a worktree. |
| `hooks/token-guard.py` | PreToolUse: Agent, Task, Workflow, Read, Bash | off | Every subagent call names a model. Workflows need a flag file. Listed large files are read by slice only. Listed numeric flags have a cap. |
| `hooks/quality-gate.py` | Stop | off | Runs the project's tests before the session stops and sends a failure back, once per turn. Runs only a command the user trusted. |
| `hooks/audit-log.py` | PostToolUse: every tool | off | Appends one line per tool call to a gitignored file in the project. |
| `hooks/session-context.py` | SessionStart | on | Prints the branch, the count of uncommitted files and one line per guard saying whether it is on. |
| `hooks/format-on-edit.py` | PostToolUse: Write, Edit, MultiEdit | off | Runs the project's own formatter on the file just written. Never installs one. A missing or failing formatter prints one line and the edit stands. A configured command or a formatter in `node_modules/.bin` runs only once the user trusted it. |
| `hooks/memory-nudge.py` | PostToolUse: Write, Edit, MultiEdit | on | After a memory note is written, reminds that a rule useful to everyone belongs in the repository. |
| `hooks/run.sh` | every hook | | Launcher. Checks for `python3`, then hands the event to the hook. |
| `hooks/lib/shellparse.py` | library | | Reads a shell command the way a shell does: simple commands, wrappers, `sh -c`, `eval`, `$(...)`, heredocs. |
| `hooks/lib/secretscan.py` | library | | The secret shapes and the placeholder test. |
| `hooks/lib/guardlib.py` | library | | Settings, defaults, hook input and replies. |
| `hooks/lib/trust.py` | library | | What a trust record binds, and the check the hooks make before they run a command the project chose. |
| `bin/guardrails-trust` | bin | | Show the commands the settings ask quality-gate and format-on-edit to run, and trust them for this project with `--yes` and a typed yes at the terminal. |

## Setup

1. Have `bash`, `python3` (3.9 or later) and `git` on the `PATH`. The hooks use the standard library only and never touch the network. To turn on `quality_gate` or `format_on_edit`, also have `node` (22 or later): `guardrails-trust`, which trusts their commands, is a Node script.
2. Nothing else is needed. With no settings file the defaults in the table below apply.
3. To change a setting, create `.claude/quality-guardrails.json` in the project with only the keys you want to change:

```json
{
  "protected_branches": ["main", "release/*"],
  "git_guard": { "block_commits_on_protected": true },
  "token_guard": { "enabled": true, "slice_only_files": ["docs/decisions.md"] }
}
```

4. Edit that file yourself. path-guard refuses tool writes to it, so a session cannot switch its own guard off. To let a session edit it, start that session with `GUARDRAILS_UNLOCK=1` in its environment. Setting the variable inside a command does not unlock it. The same rule covers the state folder and the plugin's own files, so a session that works on this plugin from a working copy needs the variable too.
5. Add one line to the project's CLAUDE.md: "When a hook blocks a call, say what was blocked and stop. Never reach the same step another way." session-context prints the same line at every session start.
6. If you turn on `quality_gate` or `format_on_edit`, trust what they run. See [Trusting the project's commands](#trusting-the-projects-commands).

State lives in `.claude/quality-guardrails-state/` in the project: the audit log and the quality gate's last pass. The folder ignores itself in git. The plugin folder is never written to. No state file is written through a symlink. When `.claude` or the state folder is a symlink, the hook prints one line and writes no state. A state file that is a symlink is skipped with one line, or replaced by a plain file, never followed.

## Settings

Every key of `.claude/quality-guardrails.json`, with its default. A missing key keeps its default. A key of the wrong type keeps its default and is reported at session start. In every path list `*` also crosses folder boundaries, and a pattern with no slash matches the file name in any folder.

| Key | Default | Meaning |
|---|---|---|
| `protected_branches` | `["main", "master"]` | Branch names or patterns that git-guard protects. |
| `secrets_guard.enabled` | `true` | Turns secrets-guard on. |
| `secrets_guard.scan_commands` | `true` | Also refuse a Bash command that holds a secret-shaped string. |
| `secrets_guard.generic_assignments` | `true` | Also refuse a secret-named setting (`api_key`, `password`, `token` and the like) given a long generated value. Turn off if it misfires. |
| `secrets_guard.allow_paths` | `[]` | Files where secret-shaped strings pass, for made-up test fixtures. Also skipped by git-guard's content scan. |
| `secrets_guard.extra_patterns` | `[]` | Extra regular expressions to treat as secrets. |
| `git_guard.enabled` | `true` | Turns git-guard on. |
| `git_guard.block_force_push` | `true` | Refuse a force-push to a protected branch, and deleting one on the remote. |
| `git_guard.block_no_verify` | `true` | Refuse `--no-verify`, `commit -n` and `-c core.hooksPath=...`. |
| `git_guard.secret_files` | `.env`, `.env.*`, `.envrc`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, `credentials.json`, `service-account*.json`, `.netrc`, `.pypirc`, with `!*.example`, `!*.sample`, `!*.template`, `!.env.dist`, `!.env.defaults` | File patterns a commit may not include. A `!pattern` entry is an exception. `[]` turns the rule off. A project that commits `.env.test` adds `!.env.test`. |
| `git_guard.scan_staged_content` | `true` | Refuse a commit whose added lines hold a secret-shaped string. |
| `git_guard.max_file_mb` | `10` | Largest file a commit may include, in MB. `0` turns the rule off. |
| `git_guard.block_commits_on_protected` | `false` | Opt-in. Refuse `git commit` on a protected branch and `git push` to one. The first commit of a new repository passes. |
| `path_guard.enabled` | `true` | Turns path-guard on. |
| `path_guard.production_patterns` | `.env.production`, `.env.production.*`, `.env.prod`, `.env.prod.*`, `production.env`, `prod.env`, `*.production.env`, `*.prod.env`, `production.tfvars`, `prod.tfvars`, `*.production.tfvars`, `*.prod.tfvars`, with `!*.example`, `!*.sample`, `!*.template` | Production config files that tools may not write. A `!pattern` entry is an exception. `[]` turns the rule off. Add your own, for example `config/production/*`. |
| `path_guard.protect_settings` | `true` | Refuse tool writes to `.claude/quality-guardrails.json`, to `.claude/quality-guardrails-state/` and to this plugin's files, unless the session has `GUARDRAILS_UNLOCK=1`. Also refuse `rm`, `mv`, `cp`, `rsync`, `ln`, `find -delete` and the like aimed at a folder that holds them, such as `.claude` or the project itself. Other files in `.claude/` stay writable. |
| `path_guard.main_checkout_read_only` | `false` | Opt-in. Refuse writes to tracked or new files in the main checkout. Worktrees, gitignored files and other folders stay writable. |
| `token_guard.enabled` | `false` | Opt-in. Turns token-guard on. |
| `token_guard.require_agent_model` | `true` | Refuse an Agent or Task call that names no model. |
| `token_guard.model_exempt_agents` | `[]` | Agent types that may be called with no model, because their definition pins one. Patterns allowed. |
| `token_guard.block_workflows` | `true` | Refuse the Workflow tool unless the file `.claude/workflow-ok` exists. |
| `token_guard.slice_only_files` | `[]` | Large files that Read must be given `offset` or `limit` for. |
| `token_guard.flag_caps` | `{}` | Largest number allowed after a command-line flag, for example `{"--limit": 500}`. |
| `quality_gate.enabled` | `false` | Opt-in. Turns quality-gate on. |
| `quality_gate.command` | `""` | The test command. Empty means detect it: `package.json` with a `test` script, `pyproject.toml` or `pytest.ini`, `Cargo.toml`, `go.mod`, in that order. |
| `quality_gate.timeout_seconds` | `300` | Longest test run, capped at 840. A run that takes longer lets the stop through. |
| `audit_log.enabled` | `false` | Opt-in. Turns audit-log on. It writes `.claude/quality-guardrails-state/audit.jsonl`. |
| `session_context.enabled` | `true` | Turns session-context on. |
| `format_on_edit.enabled` | `false` | Opt-in. Turns format-on-edit on. |
| `format_on_edit.commands` | `[]` | `"<pattern>=<command>"` entries, first match wins, for example `"*.py=ruff format {file}"`. `{file}` is the written file, added at the end when the command does not name it. Commands run without a shell. With no matching entry, the hook uses Biome (for the script, JSON and CSS files it formats) or Prettier from `node_modules/.bin`, then ruff or black, gofmt or rustfmt from the PATH. |
| `format_on_edit.timeout_seconds` | `30` | Longest a formatter may run. |
| `memory_nudge.enabled` | `true` | Turns memory-nudge on. |

## How the guards behave

- A block names the guard and says what was blocked, why, and what to do instead.
- Every hook fails open and loud. With no `python3`, unreadable input or a crash, it prints one line to stderr and lets the call through. session-context then says in the session's context that no guard is running. A broken settings file is reported and the defaults apply.
- secrets-guard knows private key blocks, common cloud, code-host, chat, payment, AI service and package registry key formats, database URLs with a password and a remote host, and secret-named settings with a generated value. It never repeats the secret in its message.
- The hooks run read-only git commands in the folder a proposed command names, before you approve it. Those calls switch off the repository's fsmonitor, pager, ssh command, clean and smudge filters, external diff and textconv, so the folder's git config runs no command.
- git-guard checks what a commit would hold: the index, what `-a` or a path argument adds, and what a `git add` earlier in the same command line would stage.
- quality-gate runs `quality_gate.command` through the shell with the session's permissions, with `CI=1` set so watch-mode runners exit. It runs only a command you trusted. It skips the run when no file changed since the last pass. Outside a git repository it cannot tell, so it runs at every stop.
- memory-nudge exits with code 2 after the write, which is how a PostToolUse hook shows text to the model. Nothing is undone.
- path-guard treats a link as the file it points at. It refuses a write to a file with several names when one of them is a guarded file or a production config file. A link-making command is `ln` or `link` (also `gln`, `glink`, and through `busybox`, `toybox` or `coreutils`, `--coreutils-prog=` included), `cp` or `gcp` with an `l` or `s` short flag or a `--l` or `--sy` long option, rsync with any abbreviation of `--link-dest`, `--copy-dest` or `--compare-dest`, or a program the guard cannot name: one held in a variable, made by another command or written as a pattern. Wrappers such as `env`, `command`, `nice`, `sudo`, `exec`, `time` and `xargs` do not hide one. The guard does not parse its options. It refuses the command when any word holds a variable, a command, a glob or a brace, or when xargs adds words at run time. Otherwise it reads every word, every long option's value and every tail of a short option bundle as a path. It resolves each against the working folder, against every other word, its parent folder and each folder on its way, and against the real path of each of those. Links in a path are resolved before `..` is folded, and the folded form is checked too, so `..` after a symlinked folder climbs from the real folder. Writes are checked the same way. If any result is or holds a guarded path or a production config file, the command is refused. A linked folder that holds production config is refused too. Folder walks stop at 5000 files in a guarded folder and 50000 in the project. The whole check, globs and walks included, has 8 seconds. Where there is no `SIGALRM`, such as on Windows, walks and globs test a clock instead of a timer. Past a limit or the deadline the call is refused, and so is a call when the timer cannot be set.
- git-guard's content scan reads at most 32 MB of diff, 2000 new files and 1 MB of each new file, and gives a diff 20 seconds. When it is cut short or cannot run, it says so on stderr and lets the commit through.

## Trusting the project's commands

The settings file sits in the repository, so a project you clone can turn on quality-gate or format-on-edit and choose what they run. Those hooks run a command the project chose only while your trust record holds it. Until then they print one line naming `guardrails-trust` and let the call through.

1. In the project, run `guardrails-trust`. Claude Code puts the plugin's `bin/` folder on the PATH of its own shell, so a session can run it. Your terminal may not have it on the PATH: the hooks' "not trusted" line names the full path, and `guardrails-trust` prints the full `cd <project> && <path> --yes` line to copy. It lists what would run: the test command, through the shell, and the `test` script of `package.json`. For format-on-edit, each entry of `format_on_edit.commands` and each formatter in `node_modules/.bin` the hook would use, with its real path and sha256.
2. Read each command and what it runs. If you would run them yourself, run `guardrails-trust --yes` in your own terminal and type `yes` when it asks. It reads the answer from the terminal (`/dev/tty`), not from stdin. A tool call has no terminal, so there it refuses, trusts nothing and prints the command for you to run.
3. path-guard backs this up. Unless the session started with `GUARDRAILS_UNLOCK=1`, it refuses, even with `path_guard` off: a write to the trust record, by path or by a file name behind a variable; a `guardrails-trust` call with `--yes` anywhere on the line, with arguments that arrive at run time, or through a variable, alias or wrapper; a command named by a variable when `--yes` is on the line; and inline code or a command line it cannot read that names `guardrails-trust`, its `trust.mjs` script or the record. A plain `guardrails-trust` passes.

A session can still fake a terminal with a script file that path-guard cannot read. The terminal question stops the common routes, not every one.

The record is yours, in `~/.claude/quality-guardrails.trust.json`: the real project path mapped to a sha256 per setting. A linked git worktree also takes its main checkout's trust, for the same commands only, so trusting once in the main checkout covers each worktree whose settings and `package.json` test script match. The hooks check the link both ways in the files git writes: a `.git` file alone, such as a download can carry, takes no trust. A changed test command, `package.json` test script, `format_on_edit.commands` list, or a formatter in `node_modules/.bin` that is added or replaced, such as by an upgrade, needs `guardrails-trust --yes` again. The record binds those commands, not the code they load: a trusted test command runs the project's current tests, as running it by hand would. A formatter found on the `PATH` (ruff, black, gofmt, rustfmt) is your own and needs no trust. A command with a character outside printable ASCII cannot be trusted: `guardrails-trust` refuses it and prints it escaped. The script never writes the record through a symlink, and the hooks never read it through one.

## What the guards do not catch

Hooks see tool calls, not everything a session can cause. Known gaps:

- A command inside a script file, a Makefile target, a package script, a git alias or a shell function. The guards read the command line, not the files it runs.
- A flag or a path held in a variable, such as `git push $FLAGS origin main` or `> "$FILE"`. A force-push whose target is a variable is refused, and so is a write whose file name can be read behind a variable folder. Other unreadable words pass.
- A command line too nested or too long to read is refused, not passed: more than 6 shells deep, or more than 256 KB of quoted words. Put long text in a file.
- Inline code (`python3 -c`, `node -e`, a heredoc fed to an interpreter). git-guard refuses it only when a line mentions a force-push to a protected branch or `--no-verify`. path-guard does not see files that such code writes.
- File tools path-guard does not know, such as `patch`, `tar -x`, `git checkout -- file` or `git clean -x`, which can remove the `.claude` folder, and tools from MCP servers.
- File names that reach a command only at run time, such as `find . | xargs rm`. A `find -delete` or a `find -exec` that runs a remover or a shell is refused when it starts at a folder holding the guard's settings, unless its `-name` tests rule them out.
- A secret that is split, encoded or of a shape not listed. Add project shapes to `secrets_guard.extra_patterns`.
- Ways to skip checks other than `--no-verify`: a hook manager's off switch in the environment, or a `core.hooksPath` set earlier with `git config`.
- Pushes and commits made outside Bash: other programs, CI, the user's own terminal.
- Claude Code's own settings files, where plugins and hooks are switched on and off. path-guard protects only the guardrails settings. A permission deny rule on the settings files closes that.
- A git remote set up to push more than the current branch on a bare `git push`.

Back the guards with server-side branch protection and a secret scan in CI.

## Tests

```
node --test plugins/quality/quality-guardrails/tests/
```

The tests pipe JSON hook events to the hooks and assert allow or block, with allowed cases beside blocked ones. Branch rules run against throwaway git repositories.
