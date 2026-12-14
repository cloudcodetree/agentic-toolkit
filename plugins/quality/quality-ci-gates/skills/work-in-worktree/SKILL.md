---
name: work-in-worktree
description: Give a Claude session its own git worktree, set it up to share the main checkout's downloads, and land its commits on main through the push gate, by pull request or locally, then remove it. Use when several sessions work in one repository, when asked to start work in a worktree, or to land or clean up a session worktree.
---

# Work in a session worktree

## When to use

- More than one Claude session edits the same repository, so a half-edited file must never appear in a neighbour's `git status`.
- The user asks to start a task in a worktree, to land a worktree's commits, or to clean worktrees up.

## Inputs

- The repository, with `.claude/quality-ci-gates.json` if it has one. Settings used: `main_branch`, `remote`, `worktree.*`.
- `.claude/settings.json` `worktree.symlinkDirectories` and `.worktreeinclude`, if the project has them.
- For landing by pull request: `gh`, signed in, and the push gate installed (the set-up-ci-gates skill).

## Steps

1. Start. From a terminal: `claude -w <name>`. From a running session: the EnterWorktree tool. Claude Code makes `.claude/worktrees/<name>` on branch `worktree-<name>`. Check `.claude/worktrees/` is gitignored.
2. Set it up: `gate-worktree setup` from inside the worktree. It links each folder in `worktree.symlinkDirectories` and `worktree.link` (dependency folders, caches) to the main checkout's copy, links submodules and marks them skip-worktree, and copies the files `.worktreeinclude` names. An entry that is absolute, has a `..` segment or resolves outside the main checkout is refused and named. With `worktree.session_start` on, the plugin's SessionStart hook does this by itself.
3. Work and commit in the worktree only. Never run a package install in a worktree whose dependency folder is a link: it rewrites the main checkout's copy. Add a dependency in the main checkout, or update only the lockfile here.
4. Land, from inside the worktree, once the work is committed:
   - By pull request: `gate-worktree land`. It rebases onto `<remote>/<main>`, pushes (the push gate judges exactly this branch's commits), opens or finds the pull request, and merges it only when the gate printed `[gate-pre-push] passed for <range>` for this commit. Then it deletes the merged branch from the remote and fast-forwards the main checkout's main.
   - Locally: `gate-worktree land --local`. It rebases onto local main and fast-forwards it. Nothing is pushed: the gate runs when main is pushed.
5. When a landing stops, read its one sentence, fix that, and run the same command again. Every step can run twice.
6. Remove: `gate-worktree remove <path>`. It refuses uncommitted changes and ignored files that may be work, such as an edited `.env` (`--discard` overrides), and keeps a branch main does not hold. `gate-worktree sweep` removes every session worktree whose branch main already holds and that sat idle for `worktree.sweep_idle_hours`. It also clears the record of any worktree whose folder was deleted without git, such as a cleared temp folder, and deletes each session branch with no worktree that main already holds. A branch without `worktree.branch_prefix` is never touched.

## Output

- After setup: one line per shared folder or file, and nothing else to do.
- After landing: the pull request's URL and the count of commits merged, or the one sentence that says why it stopped.
- After removing: what was removed and which branches were kept.

## Checks

- `gate-worktree setup --check` exits 0 in the worktree.
- `git -C <main checkout> log -1` shows the landed commit on main.
- `git worktree list` no longer lists a removed worktree.

## Who owns what

- This plugin owns the worktree's life (setup, land, remove, sweep) and the git-level backstop: with `worktree.main_checkout_commits` set to `"refuse-sessions"`, the pre-commit hook refuses a commit made by a Claude session in the main checkout, which catches an edit no tool-call guard saw (sed, a redirect).
- If the `quality-guardrails` plugin is installed, its `path_guard.main_checkout_read_only` refuses the edit itself, at the tool call, before anything is written. Turn on both for the strongest rule. Without that plugin, the pre-commit refusal is the only guard.
