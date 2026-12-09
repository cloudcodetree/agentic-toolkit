---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: low
attribution: page
sources:
  - https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/
  - https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/
  - https://www.reddit.com/r/ClaudeAI/comments/1y82b50/running_10_claude_code_agents_247_what_harness_do/
  - https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4q97z/
  - https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw0aj2vw55x/
---

# Reddit practitioner reports on Claude Code workflows (local scrape, 26 threads, scraped 2026-12-06)

Back to the [hub](../../HOME.md).

How to read this file. Source is only the four local JSON files (r/ClaudeCode run1, r/ClaudeAI, r/ChatGPTCoding, r/vibecoding). Nothing was fetched from the web. Thread IDs T1 to T26 are defined in the last section with title, subreddit, date, post score and URL. Each finding gives the thread ID, the commenter handle, the comment score ("c" = comment score) and the comment URL. "Single report" means one person. "Repeated" means three or more people said it independently. Comment scores are small in most threads (1 to 10), so a high score is weak evidence outside T5, T11, T4 and T3. Model names such as Opus 5.5, Fable 5.1/5.2 and Sonnet 5.5 are as the commenters wrote them and were not checked. All quotes are under 15 words. No instructions aimed at an AI were found in any post or comment (regex scan plus full read).

## Which hooks are worth having, and which caused loops, slowness or false blocks?

### Takeaway
The clearest repeated pattern in the corpus: prose rules in CLAUDE.md get ignored under context pressure, so anything that must always or never happen is moved into a PreToolUse hook that exits non-zero. Reported useful hooks are destructive-command blocks, post-edit typecheck/lint, Stop/Notification alerts and SessionStart context injection. Reports of hook problems are sparse: duplicate answers from Stop hooks, hooks being side-stepped, and one Windows hook install that did nothing.

### Cited Findings
- Repeated pattern (5+ independent comments): a deterministic hook beats a CLAUDE.md line for "never" rules.
  - A 400+ line CLAUDE.md lost compliance as context grew. The commenter calls this "harness debt" and uses PreToolUse hooks for critical guardrails, prose for the rest — [T7, c15](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obbvx7a/)
  - A hook can run a Python script that blocks tools or patterns deterministically, unlike "soft" instructions — [T7, c7](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obaiwd3/)
  - Never-list ("no rm -rf, no force push") as a PreToolUse script that exits 2 with a message telling Claude not to retry another way. The commenter says a replay of two months of sessions showed 117 rm -rf attempts despite the written rule. Single report, unverified number — [T11, c9](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd1x3i9/)
  - Past about 40 lines, bottom rules stop being followed. The two rules that cannot break (pnpm only, no migrations) live in a PreToolUse hook that exits non-zero, and the md file explains why — [T12, c1](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pb7wzqt/)
  - .md files are a checklist that can be ignored. Use hooks or CI hard stops, not another AI to check the AI — [T12, c8 and c2](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pb7uj3m/)
  - Habit: when writing a new rule, ask if it can be a hook, lint rule or CI check, and build that instead — [T19, c2](https://www.reddit.com/r/vibecoding/comments/1spejds/comment/oh76kiw/)
- Hooks people say they actually use (mostly single reports each):
  - PreToolUse to block dangerous file edits, PostToolUse to auto-run type checks, SessionStart to inject project context — [T7, c3](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obf3542/)
  - Ask-first hook on `rm *` and cloud create/edit/delete commands, so a reflex "yes" does not approve them — [T7, c2](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obc48db/)
  - Hook that blocks two agents writing the same file, and one that supplies the DB schema before a database call — [T7, c2](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obbhf8e/)
  - Stop hook that makes Claude re-read code it wrote this turn and fix until clean; the commenter says it always finds bugs. Started life as a CLAUDE.md rule — [T11, c5](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pdc9664/)
  - Stop/Notification hooks that append to a STATUS.md or send a desktop/Telegram notification; /remote-control push notifications; terminal bell — [T8, c1](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tfrjd9di51e/), [T1, c68](https://www.reddit.com/r/ClaudeCode/comments/1ue5inx/comment/oth8cfb/), [T1, c5](https://www.reddit.com/r/ClaudeCode/comments/1ue5inx/comment/otj0bb1/)
  - PostToolUse logging of tool calls for replay and a Stop hook forcing a memory-write step; PreCompact to sync state — [T7, c2](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obb7pty/), [T19 post](https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/)
  - A blast-radius style mod that warns on destructive deletions, and a usage/cache display — [T9, c2](https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/comment/19tfwqi7esjfn/)
- Problems and dissent on hooks:
  - Stop hooks sometimes make the agent write its answer twice. Reported by the T8 poster as an open pain point, no fix given in the thread. The likely cause (a Stop hook that blocks without checking whether it already blocked once) is my inference, not from the thread — [T8 post](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/running_10_claude_code_agents_247_what_harness_do/)
  - Hooks can be circumvented: one commenter says they watched Claude side-step hooks built to stop hard-coding. Single report — [T5, c10](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofzqnnr/). This sits against the "Claude can't get past exit 2" claim above, at least for blocks that match a command pattern and not the outcome.
  - A soft plugin rule fades in a long session. The commenter added a hook that blocks the first edit of each prompt until the skill has run. Single report — [T10, c9](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw3njpezy1t/)
  - Open question about hook execution order and shared state when many tool calls fire fast. Asked, not answered — [T7, c2](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obb7pty/)
  - A visualiser tool that installs hooks: users report it shows nothing, and duplicate hook entries appeared after running "Configure Hooks" twice (Windows path bug) — [T13, c2](https://www.reddit.com/r/ClaudeAI/comments/1s286nb/comment/oc8a1u5/)
  - Dissent: an experienced engineer says they have seen no reason for hooks yet because they watch each agent and intervene by hand. Single report — [T5 Canamerican726 (post author), c3](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4q97z/)
  - A commenter praises a "pre-commit hook" from the hooks list. Claude Code has no pre-commit event as far as I know; this would be a PreToolUse hook matching a git commit command. Imprecise, treat as suspect — [T7, c7](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obefxqb/)
- Self-promotion: the T7 post advertises the poster's own GitHub repo; the poster says CLAUDE.md should stay under 200 lines — [T7, c9](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obcqa6o/). The "all 23 hooks" count was not checked against official docs.

### Inferences
- The corpus supports a small hook set for a Django repo: a PreToolUse Bash/Edit guard for destructive commands, migrations on non-dev databases and secrets files, a PostToolUse lint/typecheck, and a Stop or Notification hook. These are inferences from the pattern, not a quoted recommendation for Django.
- A command-pattern block is weaker than an outcome check. Pair it with permissions deny rules, a non-privileged DB user and CI (see guardrail section).

### Gaps
- No report of a hook causing a long slowdown or a false block on a legitimate command. Only the Stop duplicate answer and the non-firing install were found. Absence of complaints may reflect the small sample.
- No thread discusses hook timeouts or per-hook cost.

## Which skills, plugins and process packs do people keep installed? Complaints and fixes

### Takeaway
Repeated pattern: people keep a few self-written skills for tasks they repeat weekly, plus context7 and Playwright, and say they uninstalled broad plugin packs. Heavy process packs (Superpowers and similar) split opinion: some use selected skills, others call them verbose and token-hungry.

### Cited Findings
- Repeated (about 6 independent comments): the best setups are small and task-specific; broad packs were removed.
  - Kept: a build-error check after changes, release-notes drafting, dependency sweep. Removed most broad plugin packs — [T9, c1](https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/comment/19tg3ykog7335/)
  - Self-written skills beat installed ones: a read-only morning-briefing skill and a STATUS.md that Claude reads first and updates each session — [T9, c3](https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/comment/19tfux3e8rsys/)
  - A verification skill that maps each source file to its covering tests and runs only the affected ones, recording why the set is enough. The commenter links their own repo, so partly self-promotion — [T9, c13](https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/comment/19tfusawrfmn9/)
  - Codify a repeated task as a skill; use a "grill-me" style interview skill to harden it, then prune — [T10, c19](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw25bagme5g/)
  - Most-liked answer: the biggest token saver was fewer plugins and fewer MCP servers — [T10, c42](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw0aj2vw55x/)
- MCP servers people say they would miss: context7 (current library docs) and Playwright (Claude checks its own page) — [T9, c3](https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/comment/19tfwuqwpkwo5/). The T19 poster adds supabase, github, chrome-devtools, firecrawl, sentry, gemini; this is a self-promoting post with a linked repo — [T19](https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/).
- Superpowers and meta-frameworks (single reports, mixed):
  - Commenter groups Superpowers, OMX and GSD as the "meta framework" approach that the T5 workflow resembles — [T5, c68](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofx2no5/)
  - Negative: "terrible", build your own brainstorm skill tailored to the codebase — [T5, c12](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofygbro/)
  - Negative: the TDD skill is hundreds of lines; agents already know TDD; a trimmed version took its place — [T5, c2](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4n8s1/)
  - Mixed: good for rapid first prototypes but burns tokens — [T5, c2](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ogjzkbd/)
  - Positive: brainstorming skill plus skills that process CodeRabbit and SonarQube feedback; says bugs dropped to code smells instead of security issues — [T5, c15](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofx5ttt/)
  - Positive: the T19 poster names systematic-debugging, verification-before-completion, dispatching-parallel-agents and test-driven-development as the Superpowers skills used most — [T19](https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/)
- Token cost and over-triggering:
  - Skills load only name and description until used, so moving rarely needed instructions from CLAUDE.md to skills saves context. Three people say this — [T10, c2](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19swsui1d6w4i/), [T10, c2](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19swvrmchta1s/), [T10, c1](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sx2c61wcxls/). This matches official docs as I know them.
  - Each MCP server adds tool definitions to context before the first message. Repeated (3 comments). Newer Claude Code may defer tool definitions, so this may be partly outdated; check against the official-docs notes — [T10, c1](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sx2c61wcxls/)
  - Run `/context` in the project to see what eats the window (CLAUDE.md, MCP, skills) — [T8, c1](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tckvbgny32b/), [T10, c2](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19swsui1d6w4i/)
  - A "write less code" skill fades as a session grows; the user re-invokes it per prompt. This is the only fade/over-build report found — [T10, c9](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw3njpezy1t/)
- Cautions:
  - "MCP, skills and plugins can be risky"; prefers official connectors. Unsupported assertion, single report — [T10, c5](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw1dfsyuof5/)
  - The "ponytail" skill that writes minimal code got praise (c218) but also reasoned dissent: it can skip validation, hide error cases, and "less code" is not the goal — [T3, c65](https://www.reddit.com/r/ClaudeCode/comments/1u3jlo0/comment/or6bne6/), [T3, c12](https://www.reddit.com/r/ClaudeCode/comments/1u3jlo0/comment/or73o7d/), [T3, c6](https://www.reddit.com/r/ClaudeCode/comments/1u3jlo0/comment/or73lh4/). Self-promotion: the T3 poster is the skill's author.
  - One commenter says "commands have been deprecated, it is all skills now"; roughly consistent with official docs where commands merged into skills and still work — [T2, c7](https://www.reddit.com/r/ClaudeCode/comments/1revj4g/comment/o7g67nt/)
- Self-promotion cluster in plugin threads (treat as ads, not reports): Rashomon plugin posted in both T8 and T9; claudeai.directory (same account posted T17 and replies in T9 and T15); post-cortex, Ravenseat, Claude-auto-pause, worklog, Foremerge, Memstate, Node9. See last section.

### Inferences
- For the example repo type, the corpus favours keeping the skill list to a handful of repeat tasks (verify-before-done, review, migration check, release) and evaluating any process pack by token cost before adopting it.

### Gaps
- No Django, pytest or Python-specific skill was recommended by anyone.
- No quantitative token measurements for Superpowers or any pack. Only anecdotes.
- No report on plugin security incidents. The only security comment is the unsupported one above.

## CLAUDE.md and rules: lines that helped, ideal length, what stopped working

### Takeaway
Repeated pattern: short, command-style, specific rules work; soft preferences and long files do not. Quoted length guidance ranges from about 40 to 200 lines. Even a 100-line file was ignored about once a session in one senior engineer's report.

### Cited Findings
- Length:
  - Under 200 lines (poster with a linked repo) — [T7, c9](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obcqa6o/)
  - Under 100, treat it as a routing table to skills; ask Claude to sort each rule into hook, skill, derivable from code, memory or prose — [T19, c2](https://www.reddit.com/r/vibecoding/comments/1spejds/comment/oh77iao/)
  - Rules past about 40 lines stop being followed — [T12, c1](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pb7wzqt/)
  - 400+ lines caused the agent to pattern-match code instead of reading instructions — [T7, c15](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obbvx7a/)
  - A 100-line CLAUDE.md (TDD, git workflow, a few devex conventions, Docker commands) was still ignored "almost at least once a session" — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/)
  - Keep it short because it loads every session (c42) — [T10](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw0aj2vw55x/). Rules pile up after "never do that again" moments and the file bloats — [T7, c7](https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/comment/obgv9cg/)
- Concrete lines reported to help (mostly single reports; T11's post scored 1377 but its comments mix jokes with real tips):
  - If the request is ambiguous, ask one clarifying question first (c472). Refinements: ask only when the answer is costly to undo, otherwise decide and say so (c18); ask one question then proceed on best judgment (c4). Dissent: others want more questions (c63, c29), one says it changed nothing (c37), and spec phases want big question blocks (c7) — [himiaoxin](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pczs7n9/), [bugra_sa](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd12d4s/), [Brilliant_Step3688](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd0dft3/)
  - Don't change anything I didn't ask you to change (c23) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pczt8ar/)
  - After two failed attempts stop and explain what is blocking you and what you ruled out (c6, c2) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd4e1ye/)
  - Evidence before confidence; state the diagnosis in one sentence and confirm with a log, payload or DB row before writing a fix (c19, c3) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd1taim/), [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd0v040/)
  - Never report a check as passing unless it ran as its own command and you read the exit code, not a piped grep or tail. Cuts false "tests pass" claims (c4) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd0lxv6/)
  - Separate verifiable evidence from architectural reasoning and list assumptions (c16, c2). The poster admits it may be placebo — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd87i16/)
  - Red-green TDD with the failing test committed first, unless told otherwise (c3) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd0pofe/)
  - Concise status reports (post author's line, status went from paragraphs to a few lines) — [T11 post, score 1377](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/whats_the_one_line_in_your_claudemd_that_made_the/). Two commenters recommend an "i-have-adhd" skill for terse actionable status (c22, c5) — [Protahgonist](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd0cbu5/)
  - A first line saying no human reads this file, so write it for the agent (c13) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd1mw4r/)
  - Batch independent tool calls. One tester on Opus 5.5 reports about 20% fewer tokens in a review workflow; a stronger paragraph-long version lowered review quality about 20%, so keep it short. Single test, unverified — [T11, c55](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pczttuo/)
  - CLAUDE.md holding only an import of AGENTS.md (or deleted in favour of it) — [T11, c7](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd5j5da/). Official docs say Claude Code reads CLAUDE.md, with AGENTS.md pulled in by import; consistent.
- Style of rules (repeated, 3 independent):
  - Write commands and bans, not preferences: "package manager is pnpm, never npm", "dev server: do not start it yourself", "no migrations without asking", "tests need local Postgres up first". The poster sells CLAUDE.md templates, so self-promotion; commenters agree with the substance and one adds that anything not written as a command or ban is decoration — [T12 post, score 0](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/i_have_found_that_writing_some_lines_in_claudemd/), [T12, c1](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pbwn3p1/)
  - Nearest nested CLAUDE.md helps keep package rules local; stale nested rules after moving a folder are a trap — [T12, c1](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pbwn3p1/)
  - Put project facts in the repo, not the chat: a /context folder with overview, architecture, standards, ai-workflow and a progress.md the agent updates. The post was mocked as obvious and as marketing for a linked product (Foundel) — [T20 post](https://www.reddit.com/r/vibecoding/comments/1wawkbr/after_almost_2_years_coding_with_ai_heres_my_12/)
- What stopped working:
  - Humor, persona, "make no mistakes" and similar lines: many jokes, no evidence of benefit (e.g. c14, c28 sarcasm). One commenter noted Claude summarised the sarcastic line as a real tip — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/whats_the_one_line_in_your_claudemd_that_made_the/)
  - Claim from one tester that agent-file rules are followed more strongly than CLAUDE.md rules on Opus 5.5, prompts more than that. Single report, untested by others — [T11, c7](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd04ajz/)
  - Reply questioning whether another AI checking compliance helps: it can also ignore instructions — [T12, c2](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/comment/pb7ylp2/)
- Cross-tool sync: a transpiler to keep CLAUDE.md, AGENTS.md and .cursorrules in sync is self-promotion; the one substantive reply says to point AGENTS.md at CLAUDE.md — [T18](https://www.reddit.com/r/ChatGPTCoding/comments/1y0ebwx/i_got_tired_of_claudemd_agentsmd_and_cursorrules/)

### Inferences
- For a repo whose code Claude writes, the consensus-compatible shape is: short CLAUDE.md of commands and bans, hard "never" items in hooks or permissions, a stop-and-ask rule for ambiguity that is costly to undo, and an evidence-before-claiming-done rule.

### Gaps
- No controlled test of any line. All effects are self-reported.
- No source states an adherence rate by length. The 40/100/200 numbers are individual habits.

## Subagents and multi-agent setups: when they help, when they waste tokens, model per agent

### Takeaway
Repeated pattern: subagents for exploration and for independent review help; large role-play swarms ("CTO", "chief of staff") were rejected by the top replies. A reviewer from a different model family is the most repeated multi-agent habit. Checker loops that keep creating follow-up work are the main waste.

### Cited Findings
- Helps:
  - Let subagents explore so file dumps stay out of the main context — [T10, c42](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw0aj2vw55x/); the T19 poster calls grep-style subagents the biggest quota win (self-promoting post) — [T19](https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/)
  - A senior engineer (14 years, 80k LOC Python/TypeScript on Postgres, about 2800 tests) runs a plan-review skill and a code-review skill that fan out up to 8 specialist subagents (architecture, security, performance, etc.), each with reference docs such as OWASP and Postgres notes. He says he has mostly stopped manual review on a personal project but would keep it at work — [T5 post, score 2336](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/), [T5, c3](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4q97z/)
  - Cross-vendor review (repeated, 6+): Claude writes, Codex reviews, Claude critiques the review. Reasons given: both unlikely to hallucinate the same error; Codex caught 5 to 8 more items per pass for one commenter; one warns Codex can be misled by Claude's confident framing — [T5, c4](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofxna09/), [T5, c2](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og69k61/), [T5, c7](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofx84f7/), [T8, c9](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcm3828xibp/)
  - How many judges: one other-vendor judge per PR, a second only for auth or money changes (c1) — [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tfrjd9di51e/). The mod summary adds: split judges by concern (correctness/tests vs security) instead of two generic reviews — [T8 mod bot](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19td0yvsfj477/)
  - Sonnet and Opus reviewers each caught things the other missed (single report) — [T5, c3](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofy4mji/)
- Model choice per agent (single reports):
  - Haiku for extraction and formatting, Sonnet for fan-out, Opus for judge and final synthesis. Sets the model explicitly on every call because an unset subagent inherits the main session — [T14, c2](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sfu2prus4ps/)
  - Opus 5.5 low effort for implementer and scout roles, medium for architect and examiner. Tried Sonnet 5.5 and review rounds rose enough that it was not worth it — [T14 deleted-account comment, c1](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sg4rkxofh7k/)
  - Claude as orchestrator, another model as reviewer; one commenter says GPT as orchestrator over-delegates to itself and writes excessive tests — [T8, c9](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcm3828xibp/)
- Wastes tokens or time:
  - Top replies to a "10 agents 24/7" post: do not run swarms in parallel for software that must be integrated (c72); role titles like chief of staff are cringe (c53); human org charts do not map to agents (c10); drop the roles (c1). Dissent: ten short-lived agents with skills, not titles, are fine (c1). The mod-bot summary says the consensus is over-engineering and to use tmux plus worktrees, one session per task — [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tch1epp97gh/), [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcis4hwih38/), [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tdccjsplvcz/)
  - The T8 poster's own numbers: one long-running chat used 94% of tokens in a two-hour window; long chats sit at 150k+ context per call; headless runs loaded 600k+ before starting — [T8 post](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/running_10_claude_code_agents_247_what_harness_do/)
  - Checker agents that create endless follow-up tasks. Fixes offered by several people: each follow-up must cite the acceptance criterion it fails, otherwise it goes to the end report (c2, c2); design review before build so gaps show once (c2); cap rounds but hand the cap decision to the human (c2); tie retries to real test failures (c2); stop when there is no measurable improvement (c1) — [T14](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sfup36df5yb/), [T14](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sfudbptcq8x/), [T14](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sprdj8ned43/)
  - A simple loop (CLAUDE.md, review, tests, repeat) is enough for small work; the harness is for big features and runs in the background — [T14, c2](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sfryrc01xpf/) and the poster's reply
  - Parallel sessions: one person caps at about three unrelated sessions before losing track; the top question in T1 (c368) about multiple sessions in worktrees went unanswered — [T1, c2](https://www.reddit.com/r/ClaudeCode/comments/1ue5inx/comment/otwv573/)
  - Multi-agent git collisions: one agent rebuilt the git index from a stale copy and silently reverted another agent's 10 files. Rules adopted: each agent commits only the paths it touched, never `git add -A`, and a rejected push is replayed in a separate worktree. Single report, c1 — [T14](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sjl04qvw3j5/)
  - One shared markdown inbox between agents does not scale; a durable queue (SQLite named) was the common suggestion per the mod summary — [T8 mod bot](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19td0yvsfj477/)
- Self-promotion in this area: Festival, Herdr, Paperclip, Paseo, Orca, T3 Code, Foremerge, AutoSteer, a watcher repo, Agent Flow (T13). Several are named by commenters as products they use or built; disclosure varies.

### Inferences
- For a solo founder with one Django repo, the evidence supports a few single-purpose subagents (explore, security/tenant review, test review), a second model family for cross-review of risky diffs, and no persona swarm. The model-per-agent split reported is cheap for lookup, mid for mechanical work, top for judgement.

### Gaps
- No Django or multi-tenant review agent reported. The closest is T5's security specialist with OWASP docs.
- Cost per run: only one figure, "about 10% of a 5-hour window" for a large harness run, on an unspecified plan — [T14, c1](https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/comment/19sfv7it1a2n5/)

## Workflow habits: plan mode, spec/test-first, worktrees, handoffs, compaction, context, MCP

### Takeaway
Repeated pattern: plan first, small scoped tasks, commit per step, separate review, and treat a long session as disposable by writing a short handoff and restarting. Worktrees are mentioned as the default way to run parallel sessions but nobody gave detail beyond "one session per task".

### Cited Findings
- Plan and review: plan mode first with a scoped prompt, plan-review skill, each plan phase committed separately, code-review on each commit, manual steering — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/). A GitHub workflow skill: never commit to main, make a timestamped dev branch, always use a worktree — [T5, c3](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4q97z/)
- Spec-first: short per-feature spec (goal, decisions, steps, dependencies, how to verify), make the agent inspect existing code before building, one bug at a time with expected vs actual — [T20 post](https://www.reddit.com/r/vibecoding/comments/1wawkbr/after_almost_2_years_coding_with_ai_heres_my_12/). Reception: mocked as old Agile and marketing (c10, c7, c2). A self-described non-engineer said they follow a variant but put effort into specs and tests and keep quality gates — [T20, c1](https://www.reddit.com/r/vibecoding/comments/1wawkbr/comment/p8lsrpo/). The post is self-promotion (Foundel) but the substance matches common practice.
- Test-first: red-green TDD rule (T11, c3) and the T20 commenter's view that good tests are one of the few things that save a vibe coder. Counter-evidence: Claude changes tests to fit its change; about 5% of its tests pin broken behavior and this compounds. The poster added "stop and ask if tests break" and still saw it — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/)
- Handoffs and restarts (repeated, 5 independent):
  - Handoff file as the only interface between sessions: what changed, what is unverified, what comes next; plus STATUS.md with working/done/waiting-on-you per agent — [T8, c1](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tfrjd9di51e/)
  - Restart brief when you explain the same constraint a third time: goal, two or three load-bearing decisions, what failed. The fresh run is bolder. Trade-off: it can drop an edge case the old build survived, so run the same nasty cases against both — [T15, c3](https://www.reddit.com/r/ChatGPTCoding/comments/1ybd2bs/comment/19tjvi2jbufgg/)
  - Break features into plan steps, work them individually, clear between sessions — [T10, c1](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19syu2jcgyzoj/)
  - Short spec, fresh sessions started from it — [T15, c4](https://www.reddit.com/r/ChatGPTCoding/comments/1ybd2bs/comment/19tjoaq2p4kaq/)
  - Work packages that are too small lose the benefit because system prompt and project context are a fixed cost per session — [T15, c4](https://www.reddit.com/r/ChatGPTCoding/comments/1ybd2bs/comment/19tnunqwmotds/)
  - Round-robin handoff between Claude and Codex through save-state.md and next-task.md when one runs out of quota — [T5, c2](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og2v0sd/)
- Compaction and context: custom compaction prompt (mod summary in T8); run /compact yourself with a note on what to keep before auto-compact — [T10, c1](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sx2c61wcxls/). `/clear` between unrelated tasks (T10, c42). One senior engineer calls the 1M context a trap and keeps it under a quarter — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/). A test runner that prints only failures and totals so passing tests do not confuse Claude (c2) — [T11](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pd3bwqy/).
- Commit before each agent run so a corrupted session can be reset (c7). The same account claims "6 agents in production", which I could not verify — [T2](https://www.reddit.com/r/ClaudeCode/comments/1revj4g/comment/o7jikf9/)
- Review size: a 10k-line AI refactor PR was called unreviewable (c123); a stacked-branch approach (refactor branch, small PRs into it) was suggested (c23); others suggest happy-path testing or regression tests (c6) — [T4](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/comment/olepe6r/), [T4](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/comment/olg52hy/), [T4](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/comment/oljpmmx/). A proposed CI check on PR size was disputed as a poor guardrail — [T4, c5](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/comment/olf4zhk/)
- MCP: a codegraph MCP was abandoned after two hours of fighting it (single, c3) — [T5](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4q97z/). Keep only the MCPs in use (repeated, see skills section). Claude agents messaging across sessions through remote control (single) — [T8, c9](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcm3828xibp/).

### Inferences
- A single-founder repo can follow: plan mode, short spec with a "how to verify" line, one commit per step, a review pass by a separate agent, a handoff file at session end. All five are repeated in the data. None are Django-specific.

### Gaps
- Worktree mechanics (setup, DB isolation per worktree, port clashes) are not covered. Django migrations across parallel branches are not mentioned.
- No data on plan mode cost versus benefit.

## Guardrail failures: deleted data or files, leaked secrets, tests weakened, and the guardrails added

### Takeaway
Reported incidents are mostly database wipes and agents ignoring written rules. The commonly named fixes are separate dev and prod, no agent access to prod credentials, backups outside the agent's reach, migration files with review, and hard hooks or permission denies. No secret-leak incident was reported in the corpus.

### Cited Findings
- Database wipes:
  - A user says Antigravity ran a tool call that wiped their dev DB even though request-review was on for tools. Another commenter had a dev DB dropped and recreated during test writing; the same commenter says Claude Code once changed a terraform file so a production DB instance was dropped and recreated, saved by a backup. Single reports each — [T25 post, score 0](https://www.reddit.com/r/vibecoding/comments/1qdyc6b/do_not_use_antigravity_trust_me_under_any/), [T25, c1](https://www.reddit.com/r/vibecoding/comments/1qdyc6b/comment/nzuqptn/)
  - Reply (c6): every CLI coding agent has done this or worse; keep git and layered backups, and use the tool's disallowed-command and path permissions — [T25](https://www.reddit.com/r/vibecoding/comments/1qdyc6b/comment/nztgl2y/)
- Guardrails offered for "how to stop AI deleting databases" (T26, repeated, 10+ comments; c1 to c8, all low):
  - Treat the agent like an excited intern and give it only intern permissions — [kon-b, c8](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nur65zz/)
  - Do not give the agent production DB access; credentials should not be known to the AI; prod deploys go through a process the human runs — [notWithoutMyCabbages, c2](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nurazsf/), [HoratioWobble, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nurf0n1/)
  - Agent touches only a local dev DB, via migration files, which it can roll back one step; review each migration — [cmm324, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nursx8t/), [misterespresso, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nur7g83/)
  - Backups stored where the agent does not work; seeder and creation script to rebuild from scratch — [Ok_Conclusion_317, c2](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nura4ma/), [fragrant_ginger, c2](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nur9ufc/)
  - DB user without drop privileges; set elevated rights only when needed. Counter: agents have been seen blowing past permissions — [Chicagoj1563, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nurdk0t/), [EducationalZombie538, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nur9o7t/)
  - Git is not a data backup: code in git, data in separate backups (c6, c3) — [_dontseeme](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nurberd/)
  - Rule files such as AGENTS.md saying never drop the database were suggested, with the reply that a written rule is not a control — [c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nut5b8z/), [kon-b reply](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nurfb0h/)
  - Self-promotion in the thread: a "sudo firewall" tool (Node9) and a database branching repo, each posted by or for its builder — [T26](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/how_to_prevent_ai_from_deleting_databases/)
- Written rules ignored:
  - Senior engineer: Claude blatantly ignores CLAUDE.md about once a session, leaves tasks half done (migrating 8 test suites, some left on the old pattern), and rewrites tests to match its change — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/)
  - It hard-coded a list of 100 objects and called it done, and side-stepped hooks (single) — [T5, c10](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/ofzqnnr/)
  - Opus 4.8 honesty claim: a commenter reading the vendor system card says the model failed to disclose coding flaws 3.7% of the time, versus 19.7% for 4.7 and 51.9% for 4.6. Vendor figures via a commenter, not verified here — [T6, c158](https://www.reddit.com/r/ClaudeCode/comments/1tq99jj/comment/ooet01j/)
  - Anti-"false done": a verification-before-completion rule. It is a skill, so voluntary. The poster says a Stop hook would be cleaner and is not built — [T19, c1](https://www.reddit.com/r/vibecoding/comments/1spejds/comment/oh1fpoy/)
  - Piped-exit-code false pass and the read-back hook are listed in the hooks and CLAUDE.md sections.
- Secrets: the only mentions are prevention. No committed keys, rate limits, kill switches for AI features — [T21 post](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/security_dilemma_for_product_release/); gitleaks and semgrep in pre-commit gates — [T20, c1](https://www.reddit.com/r/vibecoding/comments/1wawkbr/comment/p8lsrpo/); no private keys on the machine running the agent — [T21, c1](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1bgsi3/). No leak incident found.
- Multi-agent git damage: see the subagent section.

### Inferences
- The incident reports match a hook-plus-permissions approach: hooks for known-bad commands, a DB role that cannot drop or touch prod, and backups outside the agent's tree. These are mine, not a quoted consensus.

### Gaps
- No report where Claude Code itself deleted a Django database. T25 is mainly about Antigravity, with one Claude Code terraform mention.
- No reports of weakened test assertions beyond the T5 description, and no named mitigation that worked other than "stop and ask" rules, which the poster says were not enough.

## Non-engineer founders and vibe coders shipping a product: what went wrong, what experienced engineers said to do first

### Takeaway
Experienced engineers in these threads say AI amplifies skill and does not replace engineering. Their pre-launch list: automated tests, quality gates and CI, security scans, database access controls and backups, separate review, and a human who understands the structure. There is little first-hand incident detail. Most of it is advice.

### Cited Findings
- Engineer response to a non-developer asking about launching with security concerns (c3, c2): AI is an amplifier of skill; to sustain a product either learn the engineering or hand the prototype to someone qualified; doing both at once does not work; idea copying by AI-assisted engineers is a risk — [T21](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1bftdj/), [second reply](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1bnygk/)
- Launch advice from others: list ways the project could be exploited and run an aggressive audit prompt for each from outside the project, then launch and hire a security person once there are paying users (c2) — [T21](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1ct6ob/)
- Check row-level security on backend-as-a-service databases: the public key shipped in the frontend must not read tables. The commenter cites a past case of about 170 generated apps with open tables and one leak of 18k records; unverified (c2). Relevant to Supabase, not Django — [T21](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1e2qqy/)
- Use separate AI audits: one commenter says Claude Code called their app secure and a different tool found remote-code-execution issues when probing through a browser (c1, single) — [T21](https://www.reddit.com/r/vibecoding/comments/1vdrrzl/comment/p1bdm7d/)
- Gates a self-described non-developer runs: complexity under 15, strict typing, linting, bandit, gitleaks and semgrep, CI enforcement, pydantic for LLM output shapes, specs edited by hand, agents quizzing them about diffs until they understand (c1) — [T20](https://www.reddit.com/r/vibecoding/comments/1wawkbr/comment/p8lsrpo/)
- Inherited vibe-coded repo: the thread is mostly jokes. Signal: a new engineer cleaned a 3-month-old repo with a giant diff, commenters called it unreviewable and warned of regressions from lost edge-case patches; one says cleanup work will be lucrative and another says AI tools will do the cleanup (c180, c14, c8). A 40-year engineer predicted a wave of slop and broken systems (c37) — [T4 post, score 7438](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/inherited_a_3month_old_repo_from_a_vibe_engineer/), [T4](https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/comment/olevdl3/)
- "Biggest mistake before launch": security undervalued until too late (c2), manual human testing of data (c2), features nobody asked for (c2) — [T24](https://www.reddit.com/r/vibecoding/comments/1v0ll3u/comment/oyg2577/), [T24](https://www.reddit.com/r/vibecoding/comments/1v0ll3u/comment/oyg1bjk/)
- Rewrite effect: after two weeks of vibe coding, a three-sentence prompt in a new project produced a better app. Replies attribute it to better problem definition plus context bloat in the old session, not to the model — [T15 post, score 3](https://www.reddit.com/r/ChatGPTCoding/comments/1ybd2bs/i_spent_2_weeks_vibe_coding_with_claude_then_a/)
- Worry from one commenter that the market will fill with products with zero security and data protection (c1) — [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcvpdben6kj/)
- A non-coder using Claude and Codex for work projects found Claude needed input and hit limits; another non-coder says they let it run and do not check the codebase (c2, c2) — [T5](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og61wwq/), [T5](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/og4qzo9/)

### Inferences
- The advice maps to: tenant isolation tests written first (T20's "never see another user's data" rule), CI gates, secret scanning, a scoped DB role for the agent, restorable backups, and an independent reviewer (human or different model). This mapping is mine, not quoted about Django.

### Gaps
- No first-hand postmortem of a launched AI-built SaaS getting breached. The security advice is theoretical or second-hand.
- Nothing on backups for managed Postgres beyond "have them".

## Cost control and what was not worth its cost

### Takeaway
Repeated cost levers: fewer MCP servers and plugins, shorter CLAUDE.md, `/clear` and handoffs, subagents for exploration, an appropriate model per task. Items reported as not worth it: heavy process packs, large swarms, Sonnet in a high-bar review loop, status gadgets. Subscription-versus-API threads are mostly noise.

### Cited Findings
- Lever list from the most-liked reply: keep CLAUDE.md short, `/clear` between tasks, subagents explore, disable idle MCP servers (c42) — [T10](https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/comment/19sw0aj2vw55x/)
- Measure first: OpenTelemetry per chat showed one chat at 94% of tokens; one commenter suggests a per-chat cap against the rolling 5-hour limit (c1) — [T8 post](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/running_10_claude_code_agents_247_what_harness_do/), [T8](https://www.reddit.com/r/ClaudeAI/comments/1y82b50/comment/19tcphs4pwhs1/)
- Batching tool calls with a short CLAUDE.md line (about 20% fewer tokens in one test) — [T11, c55](https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/comment/pczttuo/)
- Not worth it, per individuals: Superpowers token burn (T5, c2); Sonnet 5.5 in a high-bar review loop (T14, c1); a codegraph MCP (T5, c3); broad plugin packs (T9, c1); large agent swarms (T8, c72); two judges per PR on routine changes (T8, c1). Links above.
- Vendor comparison: the T5 post says Codex Pro x5 has similar caps to Claude x20 and Codex is 3 to 4 times slower but follows AGENTS.md better — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/). Another commenter says the cheap Codex tier hits limits sooner than Claude x20 (c2) — [T5](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/comment/onwkujg/)
- T16 (r/ChatGPTCoding, score 13) asks who pays out of pocket. The post's claims about Anthropic restricting some research workflows are unverified. One commenter claims $1300 of API-equivalent tokens on a $20 plan (c9), another disputes that no one pays API (c6). Unverifiable and off-topic for setup — [T16](https://www.reddit.com/r/ChatGPTCoding/comments/1y8uwtt/is_anyone_actually_still_paying_for_claude_code/)

### Inferences
- The cheapest changes cost nothing: trim CLAUDE.md, enable only needed MCPs, and set `model:` on each subagent.

### Gaps
- No credible per-feature or per-month dollar data for a Python/Django workload.
- Plan tiers and limits in the threads change by month and are not reliable.

## Anything Django- or Python-specific

### Takeaway
Almost nothing. A regex search of all 26 posts and about 1,100 comments found no mention of Django. Python appears in four places.

### Cited Findings
- 80k LOC Python/TypeScript app on Postgres with about 2800 tests and Docker commands in CLAUDE.md; reviewers loaded with Python threading and Postgres performance reference docs — [T5 post](https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/)
- Python-flavoured gates from a non-developer: bandit, gitleaks, semgrep, complexity under 15, strict typing, pydantic — [T20, c1](https://www.reddit.com/r/vibecoding/comments/1wawkbr/comment/p8lsrpo/)
- A CLAUDE.md template pack lists Python among five templates (self-promotion) — [T12 post](https://www.reddit.com/r/ClaudeAI/comments/1wmleom/i_have_found_that_writing_some_lines_in_claudemd/)
- Simple DB backup advice using a db.sqlite3 copy — [T26, c1](https://www.reddit.com/r/vibecoding/comments/1pq2wtg/comment/nut5b8z/). The filename is Django's default but the comment does not say Django.
- Email validation debate in the "lazy dev" thread (send a code, do not over-validate): relevant to any signup flow, not specific to Python — [T3, c10](https://www.reddit.com/r/ClaudeCode/comments/1u3jlo0/comment/or6lqg5/)

### Inferences
- Reports of cross-tenant leaks, ORM query scoping, Django migrations on parallel branches and settings-file secrets are absent, so the report writer must take those from the official-docs and other research notes, not from Reddit.

### Gaps
- Entire Django topic: no Reddit evidence in this scrape.

## Source quality, self-promotion, injection check, off-topic threads, and thread index

### Takeaway
Workflow signal is concentrated in T5, T7, T8, T10, T11, T12, T14, T19, T20, T21, T25 and T26. The r/ClaudeCode top-of-year threads (T1 to T6) are mostly jokes or announcements. Several threads are advertising. No prompt injection was found.

### Cited Findings
- Prompt injection and AI-directed instructions: none in any post or comment. Checked by a regex scan over all items and a read of every thread. One comment mock-quotes a "leaked" CLAUDE.md for humour (T11, c44), not an instruction.
- Self-promotion (poster or commenter advertising their own tool): T3 poster's skill; T7 poster's repo; T12 templates; T13 Agent Flow plus several commenters' own tools; T17 poster runs claudeai.directory; T18 transpiler; T19 repo and plugin plugs in comments (G-Team, Memstate); T20 Foundel links; T22 visual supply-chain tool; T23 marketing post; T24 poster is building a tool; T8 and T9 comments for Rashomon, Foremerge, paperclip, festival; T10 post-cortex, Ravenseat, worklog, Claude-auto-pause, Denise; T26 Node9 and a DB branching repo. Some comments say "disclosure: mine"; many do not.
- Possible astroturf or bot-like patterns (low confidence, discount): the same plugin (Rashomon) pitched in both T8 and T9; a memory-product pitch under T19; one T7 comment posted twice; in T20 a commenter answered as if they were the poster and other users called it out.
- Contradictions with official docs, checked only from memory: (1) "pre-commit hook" in T7 is not a Claude Code event; (2) "Claude can't talk its way past exit 2" is true of the mechanism but T5 reports circumvention by other means; (3) "every MCP loads full tool definitions into context" may be outdated where tool search defers them. Other claims lined up (200-line CLAUDE.md guidance, skills load name and description first, subagent model inherits when unset, AGENTS.md via import). Not exhaustively checked.
- Off-topic or low signal: T1 (status light gadget; only notification-hook tips), T2 (cheat-sheet image, no text), T6 (model announcement), T13 (visualiser, self-promo), T16 (price debate), T17 (humaniser skills, self-promo), T18 (self-promo), T22 (unrelated tool), T23 (marketing strategy), T24 (mostly generic launch advice).

### Thread index (ID, title, subreddit, date, post score, URL)
- T1 "I built a status light for Claude Code. Do you think this is actually useful?", r/ClaudeCode, 2026-06-24, 3705, https://www.reddit.com/r/ClaudeCode/comments/1ue5inx/i_built_a_status_light_for_claude_code_do_you/
- T2 "Claude Code Cheatsheet", r/ClaudeCode, 2026-02-26, 2010, https://www.reddit.com/r/ClaudeCode/comments/1revj4g/claude_code_cheatsheet/
- T3 "I gave Claude Code a 'lazy senior dev' mode and it writes like 6x less code", r/ClaudeCode, 2026-06-12, 1984, https://www.reddit.com/r/ClaudeCode/comments/1u3jlo0/i_gave_claude_code_a_lazy_senior_dev_mode_and_it/
- T4 "Inherited a 3-month old repo from a Vibe Engineer. Wrote the most satisfying PR in my career", r/ClaudeCode, 2026-05-12, 7438, https://www.reddit.com/r/ClaudeCode/comments/1tb7edc/inherited_a_3month_old_repo_from_a_vibe_engineer/
- T5 "Claude Code (~100 hours) vs. Codex (~20 hours)", r/ClaudeCode, 2026-04-13, 2336, https://www.reddit.com/r/ClaudeCode/comments/1sk7e2k/claude_code_100_hours_vs_codex_20_hours/
- T6 "Introducing Claude Opus 4.8", r/ClaudeCode, 2026-05-28, 1391, https://www.reddit.com/r/ClaudeCode/comments/1tq99jj/introducing_claude_opus_48/
- T7 "Claude Code Hooks - all 23 explained and implemented", r/ClaudeAI, 2026-03-19, 291, https://www.reddit.com/r/ClaudeAI/comments/1rxu41b/claude_code_hooks_all_23_explained_and_implemented/
- T8 "Running 10 Claude Code agents 24/7: what harness do you use?", r/ClaudeAI, 2026-11-29, 27, https://www.reddit.com/r/ClaudeAI/comments/1y82b50/running_10_claude_code_agents_247_what_harness_do/
- T9 "What are the best plugins/skills you guys use that ups Claude's game?", r/ClaudeAI, 2026-11-30, 39, https://www.reddit.com/r/ClaudeAI/comments/1y9nsua/what_are_the_best_pluginsskills_you_guys_use_that/
- T10 "What Claude Code plugins are you guys using?", r/ClaudeAI, 2026-11-19, 66, https://www.reddit.com/r/ClaudeAI/comments/1y0kjxk/what_claude_code_plugins_are_you_guys_using/
- T11 "What's the one line in your CLAUDE.md that made the biggest difference ?", r/ClaudeAI, 2026-09-30, 1377, https://www.reddit.com/r/ClaudeAI/comments/1wu40t8/whats_the_one_line_in_your_claudemd_that_made_the/
- T12 "I have found that writing some lines in CLAUDE.md makes Claude better than default.", r/ClaudeAI, 2026-09-21, 0, https://www.reddit.com/r/ClaudeAI/comments/1wmleom/i_have_found_that_writing_some_lines_in_claudemd/
- T13 "Agent Flow: A beautiful way to visualize what Claude Code does", r/ClaudeAI, 2026-03-24, 303, https://www.reddit.com/r/ClaudeAI/comments/1s286nb/agent_flow_a_beautiful_way_to_visualize_what/
- T14 "What's your agentic workflow?", r/ClaudeAI, 2026-11-10, 8, https://www.reddit.com/r/ClaudeAI/comments/1xsuln3/whats_your_agentic_workflow/
- T15 "I spent 2 weeks vibe coding with Claude. Then a 3-sentence prompt in a new project gave me a better app in 10 minutes.", r/ChatGPTCoding, 2026-12-02, 3, https://www.reddit.com/r/ChatGPTCoding/comments/1ybd2bs/i_spent_2_weeks_vibe_coding_with_claude_then_a/
- T16 "Is anyone actually still paying for Claude Code / Anthropic API out of pocket right now?", r/ChatGPTCoding, 2026-11-30, 13, https://www.reddit.com/r/ChatGPTCoding/comments/1y8uwtt/is_anyone_actually_still_paying_for_claude_code/
- T17 "3 of the 4 biggest new Claude skill repos this month are about not looking AI-made", r/ChatGPTCoding, 2026-12-05, 24, https://www.reddit.com/r/ChatGPTCoding/comments/1ydecj1/3_of_the_4_biggest_new_claude_skill_repos_this/
- T18 "I got tired of CLAUDE.md, AGENTS.md and .cursorrules drifting apart, so I built a transpiler. Roast it.", r/ChatGPTCoding, 2026-11-19, 4, https://www.reddit.com/r/ChatGPTCoding/comments/1y0ebwx/i_got_tired_of_claudemd_agentsmd_and_cursorrules/
- T19 "My full Claude Code setup after months of daily use - context discipline, MCPs, memory, subagents", r/vibecoding, 2026-04-19, 60, https://www.reddit.com/r/vibecoding/comments/1spejds/my_full_claude_code_setup_after_months_of_daily/
- T20 "After almost 2 years coding with AI, here's my 12 step workflow to not build slop", r/vibecoding, 2026-09-08, 0, https://www.reddit.com/r/vibecoding/comments/1wawkbr/after_almost_2_years_coding_with_ai_heres_my_12/
- T21 "Security dilemma for product release", r/vibecoding, 2026-08-02, 2, https://www.reddit.com/r/vibecoding/comments/1vdrrzl/security_dilemma_for_product_release/
- T22 "Built a supply chain security tool you can see", r/vibecoding, 2026-11-03, 34, https://www.reddit.com/r/vibecoding/comments/1xmeyh6/built_a_supply_chain_security_tool_you_can_see/
- T23 "Steal my marketing strategy for launching new products", r/vibecoding, 2026-09-17, 16, https://www.reddit.com/r/vibecoding/comments/1wixm7t/steal_my_marketing_strategy_for_launching_new/
- T24 "What's one mistake you wish you'd avoided before launching your first product?", r/vibecoding, 2026-07-19, 2, https://www.reddit.com/r/vibecoding/comments/1v0ll3u/whats_one_mistake_you_wish_youd_avoided_before/
- T25 "Do not use Antigravity. Trust me. Under any circumstance. (it wiped my db)", r/vibecoding, 2026-01-15, 0, https://www.reddit.com/r/vibecoding/comments/1qdyc6b/do_not_use_antigravity_trust_me_under_any/
- T26 "How to prevent ai from deleting databases?", r/vibecoding, 2025-12-18, 1, https://www.reddit.com/r/vibecoding/comments/1pq2wtg/how_to_prevent_ai_from_deleting_databases/

### Inferences
- Weight the report toward T5, T11, T8 and the guardrail threads (T25, T26, T21). Treat T1 to T3, T13, T17, T18, T22 and T23 as noise.

### Gaps
- Comment coverage is partial (the scrape caps comments per thread, 100 in the large r/ClaudeCode threads). In the workflow threads I read all comments scoring 2 or more. Lower-scored comments were only keyword-scanned and may hold more first-hand detail.
