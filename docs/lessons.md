---
kind: lessons
owner: maintainer
status: current
last_verified: 2026-12-18
---

# Lessons

Back to the [hub](HOME.md).

Newest first. A lesson is something learned the hard way: a reviewer finding, a bug that only showed on real hardware or real data, an API that did not behave as documented, a step that cost an hour twice. Each entry names what changed because of it. A lesson that every session must act on also becomes one line in CLAUDE.md.

Entry shape:

```
## YYYY-MM-DD: short title

- **What happened:** the event, in one or two sentences.
- **Lesson:** the general rule, written so it applies next time.
- **Changed:** the spoke, rule, check or test that now carries it, as a link.
```

## 2026-12-18: A plugin change that keeps its version never reaches an installed copy

- **What happened:** fifteen merged commits changed `quality-guardrails` at version 0.1.0. A marketplace update fetched them, but the copy that runs, in `~/.claude/plugins/cache/agentic-toolkit/quality-guardrails/0.1.0`, still had no trust code. Six other plugins were stale the same way.
- **Lesson:** an installed plugin is kept per version. Raise the version in the pull request that changes the plugin.
- **Changed:** [plugins/CONVENTIONS.md](../plugins/CONVENTIONS.md#plugins) now asks for it. The seven changed plugins were raised one minor version.

## 2026-12-16: A pull request that changes how the terms list is read needs the secret changed first

- **What happened:** Pull request #7 made an unprefixed line with regex syntax stop the private-terms check. CI's checks job then ran the pull request's own `pre_push.commands` with the `HARVEST_PRIVATE_TERMS` secret, so the pull request failed until the secret was rewritten in the new format. The plan had been to merge first and update the secret after. Pull request #9 has since taken the secret away from the checks job. Only the scans job gets it now, and that job runs the base branch's scripts.
- **Lesson:** A change to the format a secret is read in meets two readers: the base branch's code while the pull request is open, and the new code once it merges. Rewrite the secret in a form both accept before merging, and check it with the new code locally first.
- **Changed:** The [decision on the terms list](decisions.md#2026-12-16-the-private-terms-list-is-plain-text-by-default-and-reaches-ci-only-as-an-actions-secret), and the format line in [CLAUDE.md's invariants](../CLAUDE.md#invariants--never-do).

## 2026-12-14: A follow-up commit cannot clear the content scan

- **What happened:** A pull request added a README line holding an email address that the same pull request newly allowed. CI's content scan judges each commit of a pull request on its own, with main's rules, so it flagged the line. A second commit that reworded the line still failed, because the first commit was judged alone. The branch could not be rewritten, so the pull request was replaced by a fresh one with clean commits.
- **Lesson:** Before pushing to a pull request, make each commit pass the scan by itself under main's current rules. A rule a pull request adds does not apply to that pull request.
- **Changed:** A [CLAUDE.md gotcha](../CLAUDE.md#gotchas). The rule in the [CI workflow](../.github/workflows/ci-gates.yml) is unchanged: judging each commit alone stops a later commit from hiding an earlier one.

## 2026-12-14: Tests passed on Node 26 and failed on CI's Node 22

- **What happened:** The full suite passed locally on Node 26, but CI on Node 22 failed on every pull request and on `main`. Node 22's `node --test` takes no folder, and a test whose only pending timer was unref'd was cancelled with the three after it.
- **Lesson:** CI's Node version is the one that counts. Name test files by glob, and keep a test's own wait on a ref'd timer.
- **Changed:** The [gate config](../.claude/quality-ci-gates.json) and the [harvest test script](../tools/harvest/package.json) name files by glob. The [e2e driver test](../plugins/quality/quality-e2e-testing/tests/driver.test.mjs) uses a ref'd timer. A [CLAUDE.md gotcha](../CLAUDE.md#gotchas) names CI's version.

## 2026-12-09: A cleared temp folder took ten worktrees with it

- **What happened:** Ten project migrations ran in worktrees inside a session temp folder. The folder was cleared overnight. The branches survived, but git still listed each one as checked out in a missing folder, so none could be checked out again until the records were pruned by hand.
- **Lesson:** A worktree goes under the repo's own `.claude/worktrees/`, never a temp folder. A tool that sweeps worktrees must also clear records of deleted folders.
- **Changed:** [Worktrees](CLAUDE-CODE.md#worktrees) and a CLAUDE.md rule. `gate-worktree sweep` in [quality-ci-gates](../plugins/quality/quality-ci-gates/README.md) now prunes those records and deletes landed session branches.

## 2026-12-09: A trailing slash in .gitignore misses a linked folder

- **What happened:** A worktree linked `node_modules` to the main checkout. `.gitignore` said `node_modules/`, which matches only a folder, so the link showed as untracked.
- **Lesson:** A path a worktree links must be ignored without a trailing slash.
- **Changed:** This repo's `.gitignore`, and `gate-worktree setup` now names a linked path git does not ignore.

## 2026-12-09: A grep for private names missed private details

- **What happened:** before the repo went public, a scan for every private name came back clean across the tree and the history. A full read of all 595 files then found three things it missed. One was a table of private projects under plain-English stand-ins, with their piece counts. Another was example prompts in a plugin that were story beats from a private project, one word changed. The third was a research persona that profiled one specific private product. The history held them too, so the repo went public from a fresh one.
- **Lesson:** a name list only catches names. Private facts also leak as descriptions, counts and examples carried over from a source. Text from a private source needs its own check, and a reader who knows what "private" means here. And a check must run before a commit exists, because a pushed commit is public for good.
- **Changed:** [CLAUDE.md](../CLAUDE.md) invariants and [plugin conventions](../plugins/CONVENTIONS.md#generic-by-default) now forbid stand-ins and borrowed examples. `harvest public` refuses private terms in added lines and commit messages, and prose copied from a private source, at commit, push and in CI. `quality-ci-gates` now reads commit messages too. The push review reads [.claude/quality-code-review.md](../.claude/quality-code-review.md) and no longer skips docs-only pushes.

## 2026-12-06: A project's post-commit hook can push a scratch branch

- **What happened:** A migration agent committed on a scratch branch in a worktree. The project's own post-commit hook scheduled a background push of that branch to its public remote. The agent's attempt to stop it was refused as destructive, so the owner had to stop it by hand.
- **Lesson:** Before committing in someone else's repo, read its `post-commit` hook. A commit is not local-only when a hook pushes.
- **Changed:** The [migrate skill](../plugins/project/project-ai-setup/skills/migrate-claude-folder/SKILL.md) now checks the hook before the first commit.

## 2026-12-06: Running a hook script directly leaves bytecode in the plugin

- **What happened:** A Python guard hook run by hand, not through its `run.sh`, wrote `__pycache__` into the plugin folder. The test that the hooks write nothing there failed.
- **Lesson:** Run a plugin's Python hooks through their launcher or with `python3 -B`. A test failure about stray files points at how something was run, not at the hook code.
- **Changed:** Nothing tracked. The test that caught it stays.

## 2026-12-06: Builders pass their own tests and still ship holes

- **What happened:** Six plugins passed validation and 800 tests, then two read-only security reviews found 19 holes: a pre-push AI reviewer that could be steered into writing files through `git diff --output`, a guard whose own settings folder could be deleted whole, CI skipped for one branch prefix, git argument injection through a settings value, and "never overwrite" promises broken by dangling symlinks.
- **Lesson:** Run an independent adversarial review on every script a plugin runs, before calling it done. Allow-lists of shell commands need the dangerous flags of each command denied too. Every file write checks for a symlink with `lstat` and creates new files exclusively.
- **Changed:** Each fix landed with a test that failed first. [Plugin conventions](../plugins/CONVENTIONS.md) carries the write rules.

## 2026-12-06: zsh does not split an unquoted variable into words

- **What happened:** A load test built `--plugin-dir a --plugin-dir b` in one variable. zsh passed it as a single argument, no plugin loaded, and every piece showed as missing.
- **Lesson:** Build command arguments as an array and pass `"${args[@]}"`. Suspect the test before the thing it tests when everything fails at once.
- **Changed:** Nothing tracked. The load check now uses an array.

## 2026-12-06: "claude" in a plugin name draws a validator warning

- **What happened:** `claude plugin validate` warned that a plugin named `project-claude-setup` "reads as one of Anthropic's own".
- **Lesson:** Keep `claude` and `anthropic` out of plugin names, and check a new name against the official and community marketplaces.
- **Changed:** [Plugin conventions](../plugins/CONVENTIONS.md) and the plugin linter in `tools/harvest/src/lint.mjs`.

## 2026-12-06: git refuses paths that run through a symlink

- **What happened:** The scan asked git whether files were ignored. One folder was a symlink, git exited 128, and the check silently passed, so a gitignored private file was snapshotted.
- **Lesson:** A privacy check must fail loudly when its tool fails. Ask git about the link itself and about the real file it points to.
- **Changed:** `gitIgnored` in `tools/harvest/src/harvest.mjs`, with a regression test.

## 2026-12-06: Settings seeded by a scaffolder can cause the prompts you are trying to avoid

- **What happened:** A scaffolder put `Bash(find:*)` and `Bash(node:*)` in the `ask` list, so every session prompted for the repo's own tools.
- **Lesson:** An `ask` rule beats an `allow` rule, and one matching part of a compound command prompts for all of it. Check the `ask` list first when a prompt surprises you.
- **Changed:** [Governance](ENTERPRISE.md) and this repo's `.claude/settings.json`.

## 2026-12-06: Auto-compact off stalls long sessions

- **What happened:** Long sessions left overnight hit "prompt too long" and stopped doing work until compacted by hand.
- **Lesson:** Keep auto-compact on for long autonomous work. Idle compaction then shrinks a resumed session before its first message.
- **Changed:** The owner's user settings.
