---
kind: topic
owner: maintainer
status: current
last_verified: 2026-12-06
sources: []
---

# Lessons from building and reviewing hooks

Back to the [hub](../../HOME.md).

Know-how from writing a set of PreToolUse hooks and putting them through three independent review rounds
on 2026-12-06. Every lesson is general. Each review round found real ways past the hooks, so the first
lesson is to budget for a fresh-context review of any hook before trusting it.

## Reading a command

1. **A regex over the raw command text is not enough.** Reviews got past regexes with `git -C dir commit`,
   `commit -am`, a path argument on commit, a tool called by its full path, wrappers (`sudo -n`, `env`,
   `timeout 60`, `xargs`), `bash -c "..."`, `eval`, a quoted `$(...)`, backticks, and a heredoc fed to a
   shell or an interpreter.
2. **Read the command the way a shell would.** Split it into simple commands on `;`, `|`, `&` and newlines,
   outside quotes. Split each into words with `shlex`. Drop leading `VAR=value` assignments and wrapper
   commands with their options. Then look at the real command name and its arguments.
3. **Look inside.** Recurse into `sh -c` and `bash -c` strings, `eval`, `$(...)`, backticks and heredoc
   bodies given to a shell. Cap the depth and refuse anything deeper.
4. **Check every segment.** Never exit early with "allowed" because the first segment looked harmless.
5. **Match hosts exactly.** Parse the URL, take the host name, and compare it to the allowlist. A substring
   match lets `allowed.example.com.evil.net` through.
6. **Resolve paths first.** Use the real path before any path check, so a symlink can't step around it.
7. **Cover every writing tool.** `Write`, `Edit`, `MultiEdit` and `NotebookEdit`, plus Bash redirects such
   as `> file`. A PostToolUse hook on `Edit|Write` does not fire when Bash rewrites the file.

## Failing

8. **Decide per rule whether it fails open or closed.** Where a miss is costly, refuse anything the parser
   can't classify. One hook I built refuses any command that names a scanner unless the parser reported
   either "targets checked" or "only mentioned as text". The same rule covers a missing `python3`.
9. **A guard in someone's working repo should fail open and loud.** A crash that blocks all work gets the
   guard deleted. Print a clear error, let the call through, and prove at session start that the guard
   runs (see `where-things-load.md`).
10. **Only allow the commit forms you can check.** If a hook scans what is staged, then `commit -a`, a path
    argument, `--amend` and `--no-verify` each commit something the scan never saw. Refuse them and name
    the form to use.

## Messages

11. **A block says what was blocked, why in plain words, and what to do instead.** "Create a work branch
    first (git switch -c name)" gets followed. "Denied" gets worked around.
12. **Tell Claude, in CLAUDE.md, to stop when blocked.** One line: say what was blocked and stop, never find
    another route to the same step.

## Protecting the guard

13. **The guard's own files are on its block list.** Editing them needs an environment variable set where
    the session starts. The hook reads its own process environment, so an inline `VAR=1 command` inside a
    Bash call does not unlock it.
14. **Keep sign-off with a person.** A label that only the owner may add, enforced by the guard and read by
    a CI check, turns "the owner agreed" into something a check can see.
15. **Merge on green without branch protection.** Before `gh pr merge`, run `gh pr checks`. Exit 0 means all
    passed, 8 means still running, anything else means not green. Refuse `--admin` always.

## Testing

16. **One harness, one line per case.** Pipe a JSON tool call to the hook and assert allow, block or ask.
    Keep allowed cases beside blocked ones, so a rule that blocks too much fails a test.
17. **Build throwaway projects for branch rules.** One temp git project on `main`, one on a work branch.
18. **Stand in for outside commands.** Put a fake `gh` first on `PATH` that exits with a code from an env var.
19. **Keep real secret shapes out of test files.** A secret-blocking hook will refuse to write its own test
    file. Build fixtures by joining strings, and use URLs with no password.
20. **Test the missing-interpreter case.** Run the hook with a `PATH` that has no `python3`.
21. **Probe against a real tree.** After the temp tests pass, run the guard read-only against a real project's
    file names. It catches globs that match nothing.

## Living with your own hooks

22. **They will block your own work.** A heredoc that mentions an upload tool, or a test script with
    `git commit -am` inside it, trips the same rules. Put such text in a file with the Write tool and run
    the file.
23. **Keep the allow list narrow.** A review flagged broad allow rules as a way around the hooks.
24. **Name staged config folders `dot-claude`, not `.claude`.** A nested `.claude` folder or CLAUDE.md inside
    a repo is picked up as live config when Claude reads files near it.

## Patterns worth packaging

- A session-start status hook: prints the project's status table, open actions and any overdue check.
- A token guard: every subagent call must name a model, and multi-agent workflows are refused unless a
  flag file exists.
- A secrets block on writes: private keys, cloud and API key shapes, database URLs with passwords.
  Placeholders such as `<REDACTED>` and `${VAR}` pass.
- A confidentiality hook: a list of terms that may never go to web search, other AI tools, other sessions
  or mail recipients outside an allowlist.
- A repo guard driven by a small JSON settings file: protected branches, merge on green, hosted-database
  block, frozen files, key files, self-protection.
- CI scripts that take their path lists from env vars, so the scripts stay generic: frozen files, tests
  not loosened, a notice on sensitive paths.
- An installer that never overwrites, commits or pushes, and runs the tests at the end.
