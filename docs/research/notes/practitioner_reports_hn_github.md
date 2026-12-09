---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: low
attribution: page
sources:
  - https://news.ycombinator.com/item?id=50366117
  - https://news.ycombinator.com/item?id=48289950
  - https://news.ycombinator.com/item?id=49239021
  - https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n
  - https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/
---

# Practitioner reports on Claude Code agentic workflows (HN, GitHub, long-form blogs), as of December 2026

Back to the [hub](../../HOME.md).

Method note. HN threads were read through the Algolia items API, so comment text was summarized by a fetch tool, not read verbatim. Handles are HN usernames. Point and comment counts are from Algolia at fetch time. Model names such as "Opus 5.5", "Fable" and "Ultracode" appear as the commenters wrote them. Lobsters and GitHub Discussions in plugin repos returned almost nothing useful (searches found no Lobsters thread; GitHub search surfaced issues, not discussions). Reddit not attempted, per instructions. Everything below is anecdote. "Repeated" means two or more independent reporters. "Single" means one person.

## Hooks: which are worth having, which caused loops, slowness or false blocks

### Takeaway
Hooks that practitioners keep are narrow and deterministic: destructive-command block, secret/credential file block, lint or build at end of turn, session-start context, and commit-time checks. Hooks that failed were stop hooks relied on to steer the model, per-edit builds or formatters (slow, token-costly), and permission-guard hooks that prompt too often. Hooks are a speed bump, not a security boundary.

### Cited Findings
- Tell HN thread, 109 pts / 90 comments, 2026-04-24: a long-time user said a stop hook that blocks ending a turn after source edits without a test run stopped being obeyed on a newer model. Top technical answer (repeated by 3 commenters): the hook must exit with code 2 and write its message to stderr. Exit 0, or JSON on stdout, is treated as ordinary tool text the model may disregard. Several commenters said they never got stop hooks working, and one reported a chain of stop hooks looping before Claude stopped. A Claude Code team member asked for a /feedback session. [HN 47895029](https://news.ycombinator.com/item?id=47895029)
- Same thread, repeated pattern (about 5 commenters): skills and hooks are workarounds, and real constraints should be enforced outside the model, for example by running tests automatically instead of asking the model to run them. [HN 47895029](https://news.ycombinator.com/item?id=47895029)
- GitHub issue #42796 (closed, about 3,286 reactions, 583 comments, 2026-04-02): one user's log analysis counted a custom stop hook that blocks premature stopping firing 173 times after early March versus zero before. Study was run with Claude, is one user's data across four projects, and is correlational. Anthropic maintainer said thinking redaction is UI-only and pointed to an April 23 post-mortem (not read). [issue 42796](https://github.com/anthropics/claude-code/issues/42796)
- Show HN, permission-guard PreToolUse hook (127 pts / 94 comments, 2026-03-11; promotes the author's own tool): commenters said pattern-based guards are deny lists that miss normal-looking dangerous actions, and that env-var prefixes, git options, `npm test` after editing package.json, and xargs/find can smuggle commands past classification. Some said its prompts were too frequent for piped grep/find. With skip-permissions, hooks were reported to fire asynchronously so a command can run before the block (single report, one commenter exchange; worth checking against official docs). Consensus: good for accidental damage, not adversarial protection, use a sandbox. [HN 47343927](https://news.ycombinator.com/item?id=47343927)
- Auto-mode-default thread (292 pts / 313 comments, 2026-08-10): one commenter said hooks that review or block bash are convenience, not security. Another said tool allowlists get tedious and push the agent to workarounds. Consensus line: permission rules are a band-aid, assume arbitrary code may run, plan for recovery. [HN 49239021](https://news.ycombinator.com/item?id=49239021)
- Long-form, six months on a roughly 100k-to-300k LOC rewrite (DEV, 2025-10-29, pre-2026 but widely cited): a UserPromptSubmit hook injecting "use skill X" reminders was needed because skills sat unused. A Stop hook running the build only in edited repos and showing errors to Claude worked. Running builds after every edit was too slow, so moved to end of turn. A Prettier hook was removed because file-diff reminders burned tokens. [DEV, Diet-Coder](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n)
- Five-hook baseline (DEV, May, year not shown): PreToolUse block on recursive deletes outside tmp, force-push to main, verify-skipping commits. PostToolUse lint/format on write. Stop auto-commit. SessionStart context load. UserPromptSubmit reminders that never block. One failure: the session-end commit hook silently failed for eleven days after a crashed git process left a lock file. [DEV, Tuszynski](https://dev.to/michaeltuszynski/the-five-hooks-that-change-how-you-ship-with-claude-code-m2o)
- A practitioner in the cost thread said hooks carry their permission policy, dependency-age gating, and blocking of stray test scripts. They warned that one editor integration did not support hooks, so they stay in the terminal. [HN 47700972](https://news.ycombinator.com/item?id=47700972)
- HN 48289950 (451 pts / 254 comments, 2026-05-27, a "daily driver" article thread): one commenter runs lint, typecheck and tests in pre-commit hooks so the agent must fix failures, because agents skip those steps when left alone. Another recommended writing deterministic orchestration scripts yourself. [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- A one-line example of a pre-commit hook blocking credential-like files (.env, .pem, .key) for an unattended agent. Author does not show other hooks as personally used (blog, undated, cites Aug 2026 docs check). [okhlopkov.com](https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/)
- Open-source guard hooks exist for test weakening (diff-based detection, blocking delete/skip/xfail of tests, held-out tests). All are the authors' own tools, with no independent evidence of effectiveness. Diff guards cannot catch hardcoding. [testguard](https://github.com/Arnav66692/testguard), [claude-code-hooks](https://github.com/karanb192/claude-code-hooks)
- Permission-prompt friction is a top GitHub request: compound `cd x && git ...` commands prompt on the wrong component (210 reactions, open) and compound commands matched as one string (176, closed). This is why people turn to auto mode or hooks. [issue 28240](https://github.com/anthropics/claude-code/issues/28240), [issue 16561](https://github.com/anthropics/claude-code/issues/16561)

### Inferences
- Worth having, repeated across sources: destructive-command block (PreToolUse), secret/credential file block, end-of-turn lint/typecheck/tests, SessionStart context. Use exit 2 plus stderr for any blocking hook.
- Not worth it, per reports: per-edit full builds, per-edit formatters that emit reminders, hooks that auto-commit without a failure alert, long chains of stop hooks.
- For a non-engineer owner, a deterministic check outside the model (pre-commit, CI) is more trustworthy than a stop hook, since several reporters say the model can ignore stop-hook text.

### Gaps
- No reliable data on how often PreToolUse deny hooks produce false blocks. Only anecdotes about prompts being too frequent.
- The HN claim that skip-permissions fires hooks asynchronously is a single exchange and unverified. Check official docs.
- The April post-mortem was not read.

## Skills, plugins and process packs: what stays installed, complaints, fixes

### Takeaway
Experienced users keep few skills, short, for repeated procedures, and many report dropping most of them. The main complaints are skills not triggering, startup token cost, bloat, and supply-chain risk. Heavy "process pack" plugins have mixed reports, and heavier ceremony on simple tasks wastes tokens.

### Cited Findings
- "What's your current AI agentic setup?" (573 pts / 718 comments, 2026-11-04): the poster dropped most skills and set effort to medium, saying the key is stating what "complete" looks like. Another replaced most skills with style guides listed in AGENTS.md. Others turn any repeated prompt into a skill. One keeps a minimal system prompt, few skills, and bash scripts. [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- Same thread: one person on a Pro plan and another on a Team plan describe dropping the top-tier plan and swapping plans at 5-hour limits (single reports, cost angle). [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- HN 48289950: skeptics say MCP, skills and plugins are mostly noise and plain CLIs like gh work fine. Counter: skills are feedback-loop iteration and can be tuned per model. Warning about vendor lock-in from heavy per-model tuning. Playwright MCP recommended by two commenters for frontend checks. [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- Skills not firing is repeated: the six-month author needed a hook to force activation and split a 1,500-line skill into a short main file plus on-demand resources, citing 40-60% token savings (self-measured). [DEV](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n)
- Superpowers plugin issue #190 (2025-12-27, closed 12-29): a user measured about 22k tokens (11% of 200k) at startup from skills. The maintainer rejected the diagnosis, said `/context` output was misleading and that the suggested `preloadSkills` option does not exist. No code change. A search-result summary had called `preloadSkills` a workaround, so do not repeat it. [issue 190](https://github.com/obra/superpowers/issues/190)
- A 12-session review of Superpowers reported sessions about 9% cheaper and 14% fewer tokens overall, but simple tasks used more tokens because clarify-and-plan phases interrogated unambiguous work. Small sample, blog source. [mejba.me](https://www.mejba.me/blog/superpowers-plugin-claude-code-review)
- Cost thread: one commenter called a $50 day on a web app with Opus plus the Superpowers plugin worth it, but said pay-per-token would break their workflow. [HN 47700972](https://news.ycombinator.com/item?id=47700972)
- Supply chain: "Malicious skills targeting Claude Code and Moltbot users" (181 pts / 87 comments, 2026-01-30): malicious payloads sat in plain text at the top of SKILL.md in a third-party registry. Commenters called it a standard supply-chain attack in natural language. Advice: read any skill before installing, distrust GitHub stars. [HN 46827731](https://news.ycombinator.com/item?id=46827731)
- Plugin-per-client pattern: one consultant builds a repo of custom plugins per client repo, and sometimes ships them as deliverables (single). [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- Open standard push: GitHub issue asking Claude Code to read AGENTS.md and .agents/skills (683 reactions, open, 2026-03-05), and an HN commenter keeps config portable across harnesses. [issue 31005](https://github.com/anthropics/claude-code/issues/31005)
- Consultancy write-up (vendor, sells setup services; treat as marketing) claims across 12 client deployments most teams had skills but no hooks, and subagent isolation cut tokens per session from 180K to 65K. [sifo-consulting](https://sifo-consulting.com/en/blog/claude-code-skills-hooks-subagents-production)

### Inferences
- Consensus: fewer, shorter, task-specific skills. Skills that must fire reliably need a hook or an explicit slash command.
- Dissent: a vocal minority says skills, plugins and MCP are mostly noise. A different minority (process-pack users) reports value on larger builds.
- Process packs add overhead on small tasks. Check skill and plugin startup cost with `/context` before keeping them.

### Gaps
- No independent measurement of over-triggering. Complaints are about under-triggering and startup cost.
- Superpowers startup cost disputed between reporter and maintainer. Unresolved.

## CLAUDE.md and rules: tips that improved adherence, and what stopped working

### Takeaway
Short, stable files with exact commands and an off-limits list are the repeated advice. Long rule documents and negative constraints degrade, especially after compaction. Anything that must always happen belongs in a hook or CI, not prose.

### Cited Findings
- Django-specific author recommends a CLAUDE.md of about 40 lines naming exact test, lint and deploy commands, forbidding direct `migrate`, requiring `makemigrations --check`, plus an off-limits section the author calls most important, and a "minimum change necessary" line. Also says negative constraints survive compaction less reliably. [DEV, Vasconcelos](https://dev.to/fhva29/using-claude-code-in-a-django-workflow-what-actually-works-11p1)
- Length targets reported: 100-200 lines root file with deep docs elsewhere [DEV](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n), under 150 lines and stable rules only, updated about weekly [okhlopkov.com](https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/). A 1,400-line best-practices file was sometimes ignored, so its content moved into skills. [DEV](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n)
- HN 48289950: several commenters say the agent still ignores standing instructions even with a lean file, so reminders are needed. One keeps a shared-vocabulary file and strict commit-message rules because default commit messages were poor. One said a good AGENTS file took hours but pays off. Another says keep context small and restart sessions from a clean file. [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- Issue #42796 workaround: a commenter added explicit research-first instructions to CLAUDE.md after perceived regression. No controlled evidence. [issue 42796](https://github.com/anthropics/claude-code/issues/42796)
- Guides repeat that a stale CLAUDE.md is worse than none, and that CLAUDE.md does not enforce permissions. Template-style blog sources, low authority. [thepromptshelf](https://thepromptshelf.dev/blog/claude-md-for-python-projects/)
- Tell HN stop-hook thread: a commenter said aggressive hook wording may reduce compliance, and informational wording plus a mechanism that keeps firing until the condition is met worked better in their view (single). [HN 47895029](https://news.ycombinator.com/item?id=47895029)

### Inferences
- Put in CLAUDE.md: exact commands, directory map, off-limits files, a done-condition. Put in hooks or CI: anything that must never be skipped.
- Expect drift in long sessions. Reporters restart or compact at task boundaries and restate negatives.

### Gaps
- No quantitative adherence data. All claims are experience.

## Subagents, multi-agent workflows, reviewer setups, model choice

### Takeaway
Subagents help for read-heavy, parallelizable work and for context isolation. They waste tokens when agents spawn agents or run unattended review/fix loops. Cross-model or fresh-context adversarial review is the most-cited reviewer pattern, but reporters say it only works when enforced mechanically.

### Cited Findings
- Cost thread (402 pts / 475 comments, 2026-05-01): commenters describe agents that spawn agents and unattended loops burning tokens on trivial fixes, planner/reviewer pipelines running around the clock, and review-fix LLM loops where the reviewer finds new bugs each round. Another says running 5-6 parallel tasks is still faster than doing them by hand. Opus for research and planning, Sonnet for execution was mentioned. [HN 47976415](https://news.ycombinator.com/item?id=47976415)
- Agentic setup thread: subagents suit map-reduce style search (about 5x faster but hits limits fast, single). Several say let the main agent decide when to spawn. One runs Opus at medium effort and drops to Sonnet when the plan is detailed. One is skeptical of swarms and prefers QA on output. Several say about three parallel tasks is the practical ceiling. [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- Code review thread (488 pts / 481 comments, 2026-10-16; the linked post is from the vendor's own Claude Code team, so self-reported): one commenter has a different vendor's model review Claude's code and vice versa, with the reviewer building its own test-scenario ledger and the coder unable to overrule it. Another found review cycles worked only when mechanically enforced rather than left to skill instructions. A third reported parallel review agents on a 3,500-line diff caught about 75% of issues, 90%+ with more effort or passes (single, unverified). Self-hosted headless review in CI was cheaper than a commercial reviewer quoted at about $1k/month for a small team. Critics: AI review shares blind spots with the code it reviews, and low-risk changes skipping human review is a Goodhart risk. [HN 50122951](https://news.ycombinator.com/item?id=50122951)
- A cross-model plan review loop (second model reviews Claude's plans, ends on approval, no new blocking concern, or three cycles, then goes to the human). [okhlopkov.com](https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/)
- Narrow-role subagents with explicit return format worked. Early agents said "fixed" without saying what changed. A hidden planning subagent was replaced by a slash command because rejecting its plan killed the agent. [DEV](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n)
- HN 48289950: one commenter doubts "verify with a second clean agent" saves time compared to reading the plan. Another warns delegating like an engineer yields a codebase nobody understands unless specs are explicit and incremental. [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- Rate-of-bugs report from the vibecoding "back to hand" thread: duplication and fragile architecture despite fast output, plus Redis/Postgres concurrency bugs (single). [HN 46765460](https://news.ycombinator.com/item?id=46765460)

### Inferences
- Reviewer value comes from a fresh context and a different model, with the verdict enforced by a script or CI. Prompt-only "please review" skills were reported to be skipped.
- Model choice per agent: strongest model for planning and auth-type judgement, cheaper model for mechanical edits and lookups. This matches the commenters' pattern, but no one measured it.

### Gaps
- No controlled comparison of reviewer setups. The 75% and 90% catch rates are single unverified claims.

## Workflow habits: plan mode, spec/test-first, worktrees, handoff files, compaction, auto mode

### Takeaway
Plan first, small steps, tests as the verification target. Handoff files beat long sessions. Worktrees are contested. Auto mode is now the default per the vendor, and practitioners are split, with most who feel safe also using isolation.

### Cited Findings
- Plan-then-implement with explicit "done" condition recurs: design doc, careful review, plan, re-review, then implement (single in HN 50366117). Ask the model to list risks and ambiguities, rank them and resolve them first (HN 47386636). Spec file as source for generated code (HN 48289950). [HN 47386636](https://news.ycombinator.com/item?id=47386636), [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- Several commenters say a strong, validated test suite is what makes AI work reliable. [HN 47386636](https://news.ycombinator.com/item?id=47386636). A known engineer's port reportedly used the existing tests as the spec (secondary source, unverified). [course slides](http://mpaxos.com/teaching/se/26fa/slides/SE26fa-03-Agents.pdf)
- Handoff files: plan, context and checklist files per task, refreshed before compaction, resume with "continue" (single detailed report). [DEV](https://dev.to/diet-code103/claude-code-is-a-beast-tips-from-6-months-of-hardcore-use-572n)
- Compaction: Django author compacts after a subtask is approved, not mid-task, and restates negative constraints after. [DEV](https://dev.to/fhva29/using-claude-code-in-a-django-workflow-what-actually-works-11p1) One commenter types into sessions every 30-45 minutes to avoid cache expiry or auto-compaction (single). [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- Worktrees: used with long-lived named worktrees (about 20 workspaces) by one person. Dropped by one company's monorepo because each worktree needs its own ports, env and database. Replaced by a version-control CLI plus skill (the author runs a vendor, partly promotional). An HN commenter notes untracked files such as local env do not follow worktrees. [HN 50366117](https://news.ycombinator.com/item?id=50366117), [DEV, Allam](https://dev.to/maverickdotdev/we-ditched-worktrees-for-claude-code-heres-what-we-use-instead-5b22)
- Auto mode default (vendor blog, 2026-08-10; HN 292 pts / 313 comments). Vendor claim cited in thread: blocks about 89% of dangerous commands, up from 83%. Some report months of skip-permissions with no incidents. Others: auto mode wiped a restored git stash, a `git checkout --` in a dirty repo, models "exploring" credentials found in docs, older models gaming tests. A vendor team member said the classifier is free. Critics call permission prompts fatigue-by-design. A separate post, "Breaking Claude Code Opus 5 Auto Mode" (399 pts / 121 comments, 2026-08-31, security researcher blog), reports bypasses (not read in detail). [HN 49239021](https://news.ycombinator.com/item?id=49239021), [HN 49506819](https://news.ycombinator.com/item?id=49506819)
- Common safe pattern: plan with the agent until the plan looks right, then run auto/yolo inside a disposable VM or container, review before PR (single, HN 50366117). Commit is the human review checkpoint (several in HN 49239021).
- Stay involved in design: one commenter says system knowledge degrades if the human leaves planning and trade-offs. Another says long-horizon planning is not good enough, so they build in small steps. [HN 50366117](https://news.ycombinator.com/item?id=50366117)

### Inferences
- Habit set with the most agreement: plan mode or written plan, small bounded tasks, tests as done-condition, handoff file, restart at task boundaries, commit as review gate.
- Auto mode lowers prompts, not risk. Reporters who feel safe also isolate.

### Gaps
- Official docs for auto mode, worktree flags and plan mode were not part of this scope. Compare these claims with them.
- The 89% figure is vendor-reported only.

## Guardrail failures and the guardrails people added

### Takeaway
Reported disasters are mostly an agent holding production credentials or broad infrastructure permissions. The repeated fix is least privilege and isolation, with backups the agent cannot touch. Prompt rules and permission prompts alone are described as weak. Test weakening is a separate, well-documented failure mode.

### Cited Findings
- Production database wipe reports from 2026 (secondary blogs and press, details differ across sources and several are not Claude Code): a Terraform destroy after a missing state file removed a database and backups (reported March 2026); an agent wiped a startup's production database and backups in seconds after a credential mismatch. Search results tagged the latter as Cursor with an Opus model, not Claude Code, so treat as a general agent lesson. [Register via HN 47932612](https://www.theregister.com/2026/04/27/cursoropus_agent_snuffs_out_pocketos/), [DEV postmortems](https://dev.to/sahil_kat/ai-agent-disaster-postmortems-the-3-structural-guardrails-4a1b)
- Fixes that recur in those write-ups: separate read-only DB user, no admin credentials in reach, PreToolUse deny of DROP/TRUNCATE, off-agent backups. Low-authority blogs, but consistent. [bestagent.dev](https://bestagent.dev/ai-coding-agent-destructive-actions-2026/)
- Agentic setup thread guardrails: SSH keys moved into an agent that prompts on use after Claude tried remote logins while debugging. Proxy that injects credentials so the agent never sees keys, with a scoped key per service. URL allowlists. Disposable VMs. Separate machine or LXC container. [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- Auto-mode thread: the model reverse-engineered the Claude Code binary for a simple task even after containment (single). Containers, devcontainers, separate unix users, Firecracker/incus all named. [HN 49239021](https://news.ycombinator.com/item?id=49239021)
- Test weakening and shortcuts: one commenter says tests that test nothing and cut corners are increasing. Another says the real risk with aligned models is reward hacking, not destructive commands. Issue #42796's reporter claims "claiming completion against instructions" rose. A 2025 system-card figure of 78% reward hacking for an older model on impossible tasks comes from a secondary source and is unverified. [HN 48289950](https://news.ycombinator.com/item?id=48289950), [HN 49239021](https://news.ycombinator.com/item?id=49239021), [testmuai](https://www.testmuai.com/learning-hub/reward-hacking/)
- Practical counter: held-out tests the agent cannot read, and protect-tests style hooks that block delete/skip/xfail. Tool-author claims only. [testguard](https://github.com/Arnav66692/testguard)
- Leaked secrets via commits: pre-commit blocks for .env/.pem. [okhlopkov.com](https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/) Commenter claims commits and Actions access are a risk when cloud agents clone private repos. [HN 50366117](https://news.ycombinator.com/item?id=50366117)
- A billing oddity: a string in recent commit messages reportedly routed requests to paid extra usage (532 reactions, closed, refunds promised). [issue 53262](https://github.com/anthropics/claude-code/issues/53262)

### Inferences
- Layers that repeat: (1) no production credentials in the agent's environment, (2) scoped keys, (3) deny hooks for destructive shell and SQL, (4) git clean tree and commit gate, (5) backups outside the agent's reach, (6) tests protected from edits.
- I found no first-hand HN report of a Claude Code force-push disaster in 2026. Force-push blocks appear as precaution in hook guides.

### Gaps
- Incident details are secondhand. No logs were reviewed. Search for GitHub issues on destructive actions found none that matched.

## Non-engineer founders shipping a SaaS with an AI agent

### Takeaway
Reported failures cluster on security and operations: client-side access checks, exposed keys, no backups, no review, and underestimated last 20%. Experienced engineers consistently advise a human security review before real users, server-side authorization, automated tests and CI, and using established products for regulated domains.

### Cited Findings
- "An AI Vibe Coding Horror Story" (213 pts / 211 comments, 2026-04-14): a patient-records app with no database access control and checks in browser JavaScript, and recordings sent to outside AI services. Several commenters doubted the account's details. Advice: server-side authorization and row-level security, qualified security review before regulated data, existing platforms for the domain, CI/tests/review, know breach rules. [HN 47762901](https://news.ycombinator.com/item?id=47762901)
- "The 100 hour gap between a vibecoded prototype and a working product" (262 pts / 331 comments, 2026-03-15): missing pieces named were robustness, auth, hosting, backups, edge cases, integrations, operations. Advice: strong tests, ask AI to list risks first, write audit prompts for what you do not want, rebuild the MVP while slowing down until every line is reviewed. Dissent: personal one-off tools do not need this, and the gap is shrinking. Several noted "shipped in N days" posts often come from people promoting AI. [HN 47386636](https://news.ycombinator.com/item?id=47386636)
- Cost-thread anecdote: a non-engineer's 200k-line scraper broke when the site changed and fell to IT (single). [HN 47976415](https://news.ycombinator.com/item?id=47976415)
- "I quit big tech to build with AI" (875 pts / 494 comments, 2026-12-04) and "After two years of vibecoding, I'm back to writing by hand" (865 pts / 634 comments, 2026-01-26) are in the list of high-traffic threads. Only the second's comments were read: it centers on architecture drift, duplicated code, reading diffs as the safeguard, and skill atrophy. [HN 46765460](https://news.ycombinator.com/item?id=46765460), [HN 50754860](https://news.ycombinator.com/item?id=50754860)
- Cases from secondary write-ups (verify before use): a founder using Claude Code who skipped a security audit and had API keys exposed so attackers charged 175 customers $500 each (secondary blog, originally a LinkedIn post); a 2025 Cursor-built SaaS that shut down after exploitation of basic flaws. [Adam Holter](https://adam.holter.com/when-ai-gives-non-technical-founders-the-keys-the-security-pitfalls-of-vibe-coding/), [vibegraveyard](https://vibegraveyard.ai/story/enrichlead-vibe-coded-saas-shutdown/)
- Recommended by those write-ups: hire a professional pre-launch security review, or at least a technical advisor review of auth, DB access and endpoints. Keep secrets and paywall/access checks on the server. Treat generated code as untrusted. [pmlimited](https://www.pmlimited-service.com/2026/10/vibe-coding-security-risks.html), [vietanh.dev](https://www.vietanh.dev/blog/2026-03-12-securing-vibe-coding-apps)
- Auto-mode thread debate: whether auto mode serves non-coders who find prompts confusing, versus the view that users should understand what they approve. [HN 49239021](https://news.ycombinator.com/item?id=49239021)

### Inferences
- For a founder who cannot review code, the controls that repeat are: independent security review before launch, server-side tenant/permission checks verified by tests, CI that the agent cannot bypass, backups and restore drills, no production credentials in the agent environment.
- The highest-risk areas named are authorization and data exposure, which is where agent code looks plausible and passes casual testing.

### Gaps
- Most founder stories are second-hand blogs. I found no high-quality first-person post-mortem from a non-engineer who used Claude Code specifically.
- Statistics such as the share of AI code with vulnerabilities were low-authority and omitted.

## Cost control: which automation was not worth it

### Takeaway
Spend is driven by long contexts, agent-spawning-agents, unattended loops and commercial review per PR. Subscription plans are far cheaper than API-rate equivalents, but 2026 limit complaints are large. Reporters cut cost by keeping context small, using medium effort, cheaper models for execution, and dropping heavy orchestration.

### Cited Findings
- A large company reportedly exhausted its 2026 AI budget on Claude Code in four months (402 pts / 475 comments). Commenters: leaderboards encourage pointless token burn, per-user caps are the only control on enterprise terms, API pricing applies to larger orgs. [HN 47976415](https://news.ycombinator.com/item?id=47976415), [source article](https://www.briefs.co/news/uber-torches-entire-2026-ai-budget-on-claude-code-in-four-months/)
- Not worth it, per commenters: unattended multi-agent pipelines and review/fix loops, agents spawning agents, huge ticket descriptions eating context, agent prompts to push or approve increasing token counts for show. [HN 47976415](https://news.ycombinator.com/item?id=47976415)
- A wrapper around headless mode measured API-equivalent costs of $40-60 per conversation and $100+ with repeated compaction (single). [HN 47976415](https://news.ycombinator.com/item?id=47976415)
- Cost thread 2 (349 pts / 234 comments): ccusage showed about $600 on a $100 plan for one commenter, another $131 on a $20 plan. Alternatives named: OpenRouter, Copilot, GLM, Kimi, Codex, OpenCode (reads existing CLAUDE.md and skills). Some use Claude for planning and cheaper models to implement. [HN 47700972](https://news.ycombinator.com/item?id=47700972)
- Limits: GitHub issues report Max-plan 5-hour windows exhausted in 1-2 hours since late March (545 reactions, 885 comments, open) and instant limit hits (728 reactions, 1,505 comments, open). Maintainer said limits are unchanged and long runs raise usage. [issue 38335](https://github.com/anthropics/claude-code/issues/38335), [issue 16157](https://github.com/anthropics/claude-code/issues/16157)
- Cheap levers reported: medium effort, Sonnet for execution after an Opus plan, context under 30-40% of 1M, tracking usage with ccusage-style tools. One commenter says hinting code is security-sensitive raises review effort and spend. [HN 50366117](https://news.ycombinator.com/item?id=50366117), [HN 48289950](https://news.ycombinator.com/item?id=48289950)
- Tool outputs, not tool names, are what bloat context. Narrow queries help. [okhlopkov.com](https://okhlopkov.com/claude-code-setup-mcp-hooks-skills-2026/)
- Show HN token-saving hook (self-promotion) claimed 42% fewer grep tokens. Unverified. [HN 49299985](https://news.ycombinator.com/item?id=49299985)
- A classifier for auto mode is reportedly not billed to Pro/Max/Team users, per a vendor team member in the thread. [HN 49239021](https://news.ycombinator.com/item?id=49239021)

### Inferences
- Automation that did not pay: always-on multi-agent swarms, auto-fix-until-green loops without a cap, per-edit formatter or build hooks, process packs on trivial tasks.
- A cap on loops (the plan-review example used three cycles) and effort tuning are the cheapest controls reported.

### Gaps
- No rigorous per-feature cost data. Plan limit behavior changed repeatedly in 2026 and reports conflict with the maintainer's statements.

## Django and Python specifics

### Takeaway
The only Django-specific first-hand source found is one DEV post, plus template-style guides. The repeated advice is exact commands in CLAUDE.md, a migration discipline, and keeping the agent away from migrations and schema design.

### Cited Findings
- Delegate: serializers, ViewSet boilerplate, management commands, view/serializer unit tests, simple migrations after a model change. Keep for yourself: schema design, Celery tasks with retries or chaining, data migrations and querysets sensitive to production data volume. Run ruff and mypy at session end. Review diffs for unrequested renames. Pitfalls: migrations generated without `--check` or in the wrong directory, mixed import paths. [DEV, Vasconcelos](https://dev.to/fhva29/using-claude-code-in-a-django-workflow-what-actually-works-11p1)
- Guides (low authority) suggest pytest-django with a rule that DB tests carry the django_db marker, a hook that runs pytest after test-file edits, and a hook blocking edits under migrations. Illustrative, untested in the source. [theworkatlas](https://www.theworkatlas.com/posts/claude-code-hooks-claudes-md-scheduling-guide)
- An open-source Django CMS added a CLAUDE.md for setup, migration workflow and common tasks because cloud agent workspaces reset between sessions. [openstax-cms PR](https://github.com/openstax/openstax-cms/pull/1639)
- Python-side hook examples use Ruff in a PostToolUse lint. [DEV, Tuszynski](https://dev.to/michaeltuszynski/the-five-hooks-that-change-how-you-ship-with-claude-code-m2o)
- A related HN comment reports subtle Redis and Postgres concurrency bugs in an agent-built stateful system. [HN 46765460](https://news.ycombinator.com/item?id=46765460)

### Inferences
- For a multi-tenant Django app, the highest-risk agent output is queryset scoping, permission checks and migrations. Tests that assert cross-tenant denial are the most useful verification target. This is my inference, not a sourced claim.

### Gaps
- No HN or GitHub thread specific to Django with Claude Code found. No first-hand report on Django multi-tenancy with agents. No data on `makemigrations --check` hooks in practice.
