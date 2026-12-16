# quality-ci-gates

Git hooks and CI checks that stop a bad commit or push before it leaves the machine: a credential, a private file, a missing licence header, a change that skips its review trailer, a function that grew too long, a test that can no longer fail, and an AI review of every push. Every blocking check runs on a worktree of the pushed commit, so the gate judges what is pushed, never the working tree. It also gives each Claude session its own git worktree and lands its commits through the same gate. It works at the git and CI level, outside Claude's tool calls: a commit from any terminal or tool passes through it.

```
claude plugin install quality-ci-gates@agentic-toolkit
```

## Pieces

| Piece | Layer | Use |
|---|---|---|
| `set-up-ci-gates` | skill | Copy the hooks, settings and CI workflow into a project, never overwriting, and set `core.hooksPath` only on a yes. |
| `work-in-worktree` | skill | Start, set up, land and remove a per-session worktree. |
| `hooks/worktree-start.sh` | hook, SessionStart | Opt-in. Sets up a session worktree, sweeps landed ones, says when main changed the project's rules. |
| `gate-scan` | bin | Credentials, forbidden paths, line rules, licence headers and message rules on what a change adds (`--staged`, `--tree` or a range, each commit read on its own). |
| `gate-pre-commit` | bin | The pre-commit step: main-checkout rule, scans on the index, quick checks. |
| `gate-message` | bin | The commit-msg step: optional attribution stripping, private facts and denylist entries in the message, trailer and change-together rules. |
| `gate-pre-push` | bin | The push gate: range, worktree at the pushed commit, scans, project checks (remembered per commits, settings and denylist), AI review, one pass line. |
| `gate-review` | bin | The headless AI review of a range with the claude CLI; the verdict is the last verdict line. |
| `gate-run` | bin | Run many checks side by side and name the failures; `--from pre_push.commands` for CI, which fails on a list that is unset or empty unless `--allow-empty` is given. |
| `gate-ratchet` | bin | Baselines that may only shrink: function length (TypeScript, JavaScript, Python) and pattern counts. |
| `gate-mutation` | bin | Every documented `NAME_MUTATION=value` switch still turns its test red, on an assertion. |
| `gate-licences` | bin | Dependency licences against an allowlist; writes and checks a third-party notices file. |
| `gate-dep-merge` | bin | Whether CI may merge a green Dependabot update. |
| `gate-autopush` | bin | Opt-in batched autopush through the gate after each commit. |
| `gate-status` | bin | The gate's last outcomes and skipped reviews; `--flush` pushes now. |
| `gate-worktree` | bin | `setup`, `land`, `land --local`, `remove`, `sweep` for session worktrees. `land` deletes the merged remote branch unless it moved after the merge. `remove` and `sweep` count a branch as landed once the remote main, as last fetched, holds it. `sweep` also clears records of deleted worktree folders and deletes landed session branches. |
| `gate-doctor` | bin | Whether this checkout can run its gates. Installs nothing. |
| `gate-ci-pause` | bin | Turn the repository's workflows off for a while and back on exactly as they were. |
| `templates/dot-githooks/` | template | `pre-commit`, `commit-msg`, `pre-push`, `post-commit`, `post-merge` and `find-gates`, which locates the scripts. |
| `templates/dot-github/` | template | `workflows/ci-gates.yml` (scans, checks, dependency merge), `workflows/claude-mention.yml`, `dependabot.yml`. |
| `templates/dot-claude/quality-ci-gates.json` | template | The settings file with the common keys. |

## Setup

1. Run the `set-up-ci-gates` skill, or by hand from the project's root: `node <plugin folder>/skills/set-up-ci-gates/scripts/install.mjs --hooks --config --apply --hooks-path`. Without `--apply` it only prints the plan.
2. Have `git` and `node` 18 or later on the `PATH` git sees. The review needs the `claude` CLI; the worktree hook needs `jq`; `gate-worktree land` needs `gh`, signed in.
3. git runs hooks outside Claude Code, where `bin/` is not on the `PATH`. `find-gates` looks in `QUALITY_CI_GATES_BIN`, then `tools/ci-gates/` in the repository, then the `PATH`, then the newest copy in Claude Code's plugin cache. When it finds none, the hook blocks and says so.
4. For CI, add `--ci --vendor`: a runner has no plugin, so the scripts are copied into `tools/ci-gates/`, which the project owns. Refresh it after a plugin update with `--vendor --refresh --apply`.
5. Each clone sets `core.hooksPath` once. `gate-doctor` says whether it is set.

Every gate that cannot run blocks: a missing script, an unreadable rule, a range git cannot list. `git commit --no-verify` and `git push --no-verify` are the only ways past the scans. `SKIP_REVIEW=1 git push` skips the project checks and the review, never the scans, and is written to `<git common dir>/quality-ci-gates/skips.log`.

## Settings

`.claude/quality-ci-gates.json`, read from the commit being judged. A missing key keeps its default. A file that is empty, is not valid JSON or holds a value of the wrong type stops every gate with exit 2: the defaults run no checks, so a broken file must not pass for them. In every path list `*` crosses folders, a pattern with no slash matches the file name in any folder, and `!pattern` is an exception.

| Key | Default | Meaning |
|---|---|---|
| `main_branch`, `remote` | `main`, `origin` | What a new branch is judged against and lands on. |
| `secrets.enabled` | `true` | The credential scan. |
| `secrets.extra_patterns` | `[]` | More shapes, `"name\|regex"`. |
| `secrets.allow_paths` | `[]` | Files never scanned for credentials, for made-up fixtures. |
| `secrets.allow` | `[]` | `{"shape", "paths", "line"}`: one shape allowed in some files, on lines matching `line`. |
| `content.forbidden_paths` | `CLAUDE.local.md`, `.claude/settings.local.json` | Paths a change may not add or change. |
| `content.rules` | `[]` | `{"name", "pattern", "paths", "skip_paths", "allow"}`: an added line matching `pattern` blocks. |
| `content.presets` | `[]` | `"private-facts"`: home folder paths and email addresses. Commit messages are read for them too. A `noreply@` address, an `example.com`, `.org` or `.net` address, a `git@host:` remote and GitHub's support address, which Dependabot signs with, pass. |
| `content.skip_paths` | `[]` | Paths the line rules never read. |
| `content.denylist_file` | `""` | An untracked file of one entry a line: `re:<regex>` is the regex after the prefix, `text:<text>` is that text taken literally, and a line with no prefix is one whole regex (a `\|` in it is part of the regex). `#` starts a comment, and CRLF is fine. Entries are matched whatever the case, on added lines and on commit messages; a finding says `denylist entry (line N)`, never the text. A relative path is read from the main checkout's folder, so worktrees share it. A file that is not there adds no rule, so CI runs without it. A line that is not a valid pattern, or that matches an empty line, stops the scan. The push gate checks again when the file changes. |
| `content.denylist_allow` | `[]` | `{"paths", "line"}`: added lines in `paths` matching `line` that the denylist skips, for attribution such as a manifest's author name. `line` is required, matched whatever the case, and may not match an empty line. `paths` defaults to every path. An entry that would exempt every line stops the scan. |
| `message.strip_ai_attribution` | `false` | Remove AI co-author trailers and "generated with" lines from commit messages. |
| `message.require_trailer` | `[]` | `{"trailer", "paths", "hint"}`: a commit touching `paths` needs a `Trailer: text` line. |
| `message.together` | `[]` | `{"group", "paths"}`: files that change together, unless the message says `Together-exempt: <group>: <why>`. |
| `headers.text` | `""` | Text every new source file carries in its first `headers.lines` (5) lines, for example `SPDX-License-Identifier: MIT`. Empty turns it off. |
| `headers.extensions`, `headers.skip_paths` | common source types; vendored folders | What counts as a source file. |
| `licences.allow` | permissive licences | SPDX identifiers dependencies may carry. An expression passes when some OR branch has every AND term listed (parentheses group, AND binds tighter, `X WITH Y` passes when the pair or `X` is listed). A malformed one fails. |
| `licences.exceptions` | `{}` | Package pattern to the reason it may ship anyway. |
| `licences.include_dev` | `false` | Judge dev-only packages too. |
| `ratchets` | `[]` | `{"name", "kind": "function-length" or "pattern", "limit", "pattern", "include", "exclude"}`. |
| `ratchet_dir` | `.claude/ratchets` | Where baselines live. |
| `mutation.tests` | `test-*.mjs`, `*.test.mjs`, `test-*.sh` | Which tracked files are tests to read switches from. |
| `mutation.shared` | `package-lock.json` | A change here runs every switch under `--since`. |
| `mutation.timeout_seconds` | `180` | Longest single test run. |
| `pre_commit.commands` | `[]` | Quick checks at commit, side by side. |
| `pre_push.commands` | `[]` | Checks the push gate runs on the pushed commit, with `GATE_SINCE` set to the range. CI runs the same list. |
| `pre_push.commands_when` | `[]` | Run the checks only when the push touches these paths. Empty: always. |
| `pre_push.link_dirs` | `node_modules` | Folders linked from the checkout into the review worktree. |
| `pre_push.jobs` | `4` | Checks run at once. |
| `review.enabled` | `true` | The AI review of every push. |
| `review.model`, `review.strong_model`, `review.strong_paths` | `sonnet`, `opus`, `[]` | The stronger model when the push touches `strong_paths`. |
| `review.prompt_file` | `""` | The project's own reviewer prompt, read from the pushed commit. Empty: the plugin's. |
| `review.skip_docs_only` | `true` | A push of `.md` files only skips the review. |
| `review.governance_paths` | `CLAUDE.md`, `AGENTS.md`, `.claude/*`, `.githooks/*`, `.github/*` | Files that are never prose: they feed the gate. |
| `review.block_on` | `["fail"]` | Verdicts that refuse the push. Add `"pass with fixes"` for a stricter gate. |
| `review.max_diff_chars`, `review.timeout_minutes` | `200000`, `20` | Inline diff cap, longest review. |
| `autopush.enabled`, `autopush.delay_minutes` | `false`, `15` | Push each commit after a quiet spell. |
| `worktree.session_start` | `false` | Turn on the SessionStart hook. |
| `worktree.main_checkout_commits` | `"allow"` | `"refuse-sessions"`: a Claude session (`CLAUDECODE=1`) may not commit in the main checkout. |
| `worktree.link` | `[]` | Folders to share besides `.claude/settings.json` `worktree.symlinkDirectories`. |
| `worktree.branch_prefix`, `worktree.folder` | `worktree-`, `.claude/worktrees` | How session worktrees are named and where they live. |
| `worktree.sweep_idle_hours` | `12` | Hours with no checkout or commit before `sweep` removes a landed worktree. One holding ignored work is kept. |
| `worktree.clear_after_land` | `[]` | Ignored folders (`build-*`) cleared from a worktree after it lands. |
| `worktree.watch_paths` | `CLAUDE.md`, `.claude/*`, `.githooks/*` | Changes on main the session hook announces. |
| `dep_merge.ecosystems`, `dep_merge.groups` | `npm_and_yarn`, `npm-minor-and-patch` | What may merge itself. |
| `dep_merge.hold_packages`, `dep_merge.hold_install_scripts` | `[]`, `true` | Packages and new install scripts that wait for a person. |
| `doctor.tools`, `doctor.claude_version_file` | `[]`, `""` | Extra tools to check, `{"cmd", "min", "why", "required"}`; a file pinning the claude CLI version. |
| `ci_pause.keep` | `[]` | Workflows `gate-ci-pause` never turns off. |

## The review

The pre-push review runs `claude -p` with the plugin's reviewer prompt (`bin/lib/review-prompt.md`) as the system prompt. The reviewer gets `Read`, `Grep` and `Glob` only: no shell, no MCP servers, no skills or commands, and user settings only. It runs from a temp folder of its own with the review worktree added for reading, so the pushed commit's `CLAUDE.md` and `.claude/` settings and hooks never load as its configuration. The changed files, log and diff go in the message, marked as untrusted data. A diff over `review.max_diff_chars` goes in a file in the reviewer's folder instead. Findings use the same format as the `quality-code-review` plugin's `adversarial-reviewer`, `severity | file:line | what is wrong. Scenario: ... | fix`, and the reply ends with `VERDICT: pass`, `VERDICT: pass with fixes` or `VERDICT: fail`. If that plugin is installed, use its `/review-board` for a deeper review before landing; the push gate stays the per-push blocker.

## Who owns what

- `quality-guardrails`, if installed, guards Claude's tool calls: it refuses a secret written into a file, `--no-verify`, a force-push, and with `path_guard.main_checkout_read_only` an edit in the main checkout. This plugin guards git itself: a commit or push from any tool or terminal. Run both; neither replaces the other.
- The main-checkout rule has two halves: guardrails refuses the edit at the tool call, `worktree.main_checkout_commits: "refuse-sessions"` here refuses the commit, which catches an edit made by a shell redirect.

## What the gate does not catch

- git runs the hook file on disk, never the committed one. An uncommitted edit to `.githooks/` governs the push it is part of, and anyone with a shell can edit it, unset `core.hooksPath`, or put another `claude` first on the `PATH`. The local gate stops mistakes, not a determined bypass.
- The settings are read from the pushed commit, so a commit can widen its own skip or allow lists. The scan prints a note when a change edits them, and the review reads that diff.
- A pass says nothing about uncommitted work. The gate prints a note when the tree is dirty.
- Back the local gate with the CI workflow (which judges a pull request by the base branch's scripts and settings) and with branch protection that requires it. Its `scans` and `checks` jobs run on every pull request, a session worktree's branch included: CI cannot tell a gated push from a `--no-verify` one. Where they are required, `gate-worktree land` cannot merge until they pass: run it again once they are green.

## Not included

- Project-specific scans, such as an allowlist or a folder that must never reach a public repo: write them as `content.rules`, `content.forbidden_paths` and `message.together`.
- C++ formatting, device and desktop build stages: add them to `pre_push.commands`.
- A contributor licence agreement bot: it needs its own signing logic and legal text.

## Tests

```
node --test plugins/quality/quality-ci-gates/tests/
```

The tests build throwaway repositories, install the hook templates with the set-up script, and commit and push through them: a planted credential is refused and a clean commit passes. The review runs a stand-in `claude` first on the `PATH`, landing a stand-in `gh`. The TypeScript function-length test skips where `typescript` is not installed.
