---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: medium
attribution: page
sources:
  - https://code.claude.com/docs/en/best-practices#keep-claude-md-short
  - https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing
  - https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif
  - https://code.claude.com/docs/en/memory#write-effective-instructions
  - https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
---

# Best practices for Claude Code project instruction files (CLAUDE.md, .claude/rules/, AGENTS.md), as of December 2026

Back to the [hub](../../HOME.md).

Source tiers used below: OFFICIAL = Anthropic docs or Anthropic blog/engineering posts. STUDY = arXiv or peer-reviewed. COMMUNITY = blogs, practitioner posts, secondary summaries (unverified unless noted). Dates are given where the page showed one. All Anthropic docs pages were fetched on 2026-12-06 and reflect the docs at that date (they mention Claude Code v2.1.277 to v2.1.309, Opus 5.5, Sonnet 5.5).

## 1. What Anthropic recommends for CLAUDE.md content, length and tone, and what degrades adherence

### Takeaway
Anthropic says: target under 200 lines per CLAUDE.md, write only what Claude cannot learn by reading the repo, make every line concrete enough to verify, and treat the file as advisory context, not enforcement. Caps and shouting are explicitly discouraged for current models. Anthropic also says architecture and file-layout descriptions are now mostly unnecessary.

### Cited Findings
**Length and structure (OFFICIAL)**
- "Target under 200 lines per CLAUDE.md file. Longer files consume more context and reduce adherence." Move part-of-codebase instructions into path-scoped rules. — [Memory docs, "Write effective instructions"](https://code.claude.com/docs/en/memory#write-effective-instructions)
- Claude Code shows a startup warning and a `/status` warning if one instruction file is over the recommended length, and another if files that are each within it add up past a combined limit. Each CLAUDE.md, rules file and `@path` import counts as a separate file. — [Memory docs, "My CLAUDE.md is too large"](https://code.claude.com/docs/en/memory#my-claude-md-is-too-large)
- Hard limit: Claude Code skips a CLAUDE.md over 4 MiB. — [Memory docs](https://code.claude.com/docs/en/memory#how-it-works)
- Group related instructions under markdown headers and bullets; "Organized sections are easier for Claude to follow than dense paragraphs." — [Memory docs](https://code.claude.com/docs/en/memory#write-effective-instructions)
- Anthropic blog (June 18, 2026): "Keep CLAUDE.md under 200 lines, give it an owner, and review changes to it like code." "Procedures belong in skills. CLAUDE.md is for facts Claude should hold all the time." — [Claude blog, Steering Claude Code](https://claude.com/blog/steering-claude-code-skills-hooks-rules-subagents-and-more)
- Anthropic blog (May 14, 2026): "The root file should be pointers and critical gotchas only; everything else drifts into noise." — [Claude blog, Claude Code in large codebases](https://claude.com/blog/how-claude-code-works-in-large-codebases-best-practices-and-where-to-start)

**What to include (OFFICIAL)**
- Test before writing a line: "1. Could it find this by reading the code? 2. Would it actually go and look? If both are yes, leave it out." — [Best practices, "Tell Claude what it can't see"](https://code.claude.com/docs/en/best-practices#tell-claude-what-it-cant-see)
- The best-practices page lists four things that belong: (a) exact test, typecheck and lint commands and how to run a single test file; (b) places where the code is misleading (an old pattern everywhere that new code must not copy, a directory that looks unused but is live); (c) decisions that are not in the repo (which error helper, how deploys work, what needs migration review); (d) anything corrected twice already. — [Best practices, "Keep CLAUDE.md short"](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)
- Anthropic's example CLAUDE.md on that page is about 10 lines with three headers: Commands, Conventions, Gotchas. — [Best practices](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)
- Add to CLAUDE.md when: Claude repeats a mistake a second time; a code review catches something Claude should have known; you type the same correction as last session; a new teammate would need the same context. — [Memory docs, "When to add to CLAUDE.md"](https://code.claude.com/docs/en/memory#when-to-add-to-claude-md)
- Concrete beats vague: "Use 2-space indentation" not "Format code properly"; "Run `npm test` before committing" not "Test your changes"; "API handlers live in `src/api/handlers/`" not "Keep files organized". — [Memory docs](https://code.claude.com/docs/en/memory#write-effective-instructions)

**What to leave out (OFFICIAL)**
- "Describe your architecture and file layout in CLAUDE.md" is listed under advice you can stop following: "Claude reads the repo itself. Only write down what isn't in there." — [Best practices, "What you can stop doing"](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing)
- `/doctor` proposes trims for a checked-in CLAUDE.md: it cuts content Claude can derive from the codebase (directory layouts, dependency lists, architecture overviews) and keeps pitfalls, rationale, and conventions that differ from tool defaults. — [Memory docs](https://code.claude.com/docs/en/memory#my-claude-md-is-too-large)
- The typecheck line should be only the command; "Always typecheck before you finish" works most of the time, not every time, so enforce with a Stop hook. — [Best practices](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)

**Tone: no shouting (OFFICIAL)**
- "If Claude keeps ignoring a line that is in CLAUDE.md, adding IMPORTANT probably won't fix it. Either the file has grown long enough that the line gets lost, or the line is a rule that can't have exceptions, in which case it belongs in a hook." — [Best practices](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)
- "Add IMPORTANT or ALL CAPS to instructions Claude keeps missing" is on the "stop doing" list: "Current ones follow a plainly worded line, and piling on emphasis mostly makes Claude over-apply the rule." — [Best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing)
- Prompting guide for Opus 4.5/4.6 and later: models are more responsive to the system prompt; "The fix is to soften any aggressive language. Where you might have said 'CRITICAL: You MUST use this tool when...,' you can use more normal prompting such as 'Use this tool when...'". — [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- Same guide: "Tell Claude what to do instead of what not to do" and give the reason behind an instruction ("explaining to Claude why such behavior is important"). — [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- Other "stop doing" items: `think hard`/`be thorough` phrases; "keep going, don't be lazy" lines ("more likely to cause over-work than fix a stall"). — [Best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing)

**Vague, conflicting and stale content (OFFICIAL)**
- "If two instructions contradict each other, Claude may pick one arbitrarily." Review CLAUDE.md, nested files and `.claude/rules/` periodically. User-level and project rules also can conflict, and "Claude may follow either one". — [Memory docs](https://code.claude.com/docs/en/memory#write-effective-instructions); [user-level rules](https://code.claude.com/docs/en/memory#user-level-rules)
- "As models evolve, instructions written for your current model can work against a future one" (example: a rule forcing single-file refactors). — [Claude blog, large codebases](https://claude.com/blog/how-claude-code-works-in-large-codebases-best-practices-and-where-to-start)
- Delivery mechanism: "CLAUDE.md content is delivered as a user message after the system prompt, not as part of the system prompt itself... there's no guarantee of strict compliance, especially for vague or conflicting instructions." — [Memory docs, "Claude isn't following my CLAUDE.md"](https://code.claude.com/docs/en/memory#claude-isn-t-following-my-claude-md)
- Anthropic's general context-engineering post (Sep 29, 2025): aim for "the minimal set of information that fully outlines your expected behavior" (minimal is not the same as short); avoid "hardcoding complex, brittle logic"; prefer "a set of diverse, canonical examples" over "a laundry list of edge cases"; "do the simplest thing that works". — [Anthropic Engineering, Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

**Community view on delivery wrapper (COMMUNITY, Nov 25, 2025)**
- HumanLayer says Claude Code wraps CLAUDE.md in a reminder that the context "may or may not be relevant" and should not be answered unless highly relevant, so non-universal content raises the chance the whole file is skimmed past. This is the author's reading of the wrapper, not an Anthropic statement. — [HumanLayer, Writing a good CLAUDE.md](https://www.humanlayer.dev/blog/writing-a-good-claude-md)

### Inferences
- A line is a CLAUDE.md candidate only if it passes three filters: not derivable from the code, true in every session, and tolerates exceptions. Fails filter 2 → path-scoped rule or skill. Fails filter 3 → hook or deny rule. Fails filter 1 → delete.
- For an integration document several hundred lines long: Anthropic's guidance implies most of it should not be in always-loaded context at all. Keep the gotchas and decisions; move procedures to skills; leave descriptions that the code already shows.
- Write rules as positive, verifiable statements with a one-clause reason, in plain case. Reserve "never" for hook-backed rules.

### Gaps
- No Anthropic page gives a measured adherence curve by length; the "under 200 lines" figure is stated as a target, with the mechanism ("consume more context and reduce adherence") asserted, not shown. See question 7 for outside evidence.
- Anthropic publishes no number for how many separate rules is too many.

## 2. How to split rules: root CLAUDE.md vs nested vs `.claude/rules/` vs skills vs hooks

### Takeaway
Root CLAUDE.md = facts needed every session. Nested CLAUDE.md or path-scoped rules = area conventions. Skills = procedures and reference loaded on demand. Hooks, deny rules and managed settings = anything that must never or always happen. Anthropic gives an explicit decision table and an explicit "keep the enforced set small" caution.

### Cited Findings
**Load behavior (OFFICIAL)**
- Load order: managed policy, then `~/.claude/CLAUDE.md`, then project `./CLAUDE.md` or `./.claude/CLAUDE.md`, then `CLAUDE.local.md`. Files are concatenated, not overridden; closer-to-cwd content is read last. — [Memory docs, "How CLAUDE.md files load"](https://code.claude.com/docs/en/memory#how-claude-md-files-load)
- CLAUDE.md files in subdirectories load on demand when Claude reads, writes or edits a file there (a single-file `cat`/`head` counts as a read). — [Memory docs](https://code.claude.com/docs/en/memory#how-claude-md-files-load)
- Rules in `.claude/rules/*.md` (recursive discovery) without `paths` frontmatter load at launch with the same priority as `.claude/CLAUDE.md`. With `paths:` globs they load when Claude reads, writes or edits a matching file. `paths` is the only frontmatter field Claude Code reads. — [Memory docs, "Organize rules"](https://code.claude.com/docs/en/memory#organize-rules-with-claude-rules)
- Per-file size limit for on-demand files (subdirectory CLAUDE.md, path-scoped rules, nested rules): 40,000 characters on a 200K window; 200,000 characters on a 1M window with Opus 4.6/Sonnet 4.6, 150,000 on later models. Over the limit, Claude gets only the start plus a note to read the rest (applies from v2.1.309). — [Memory docs](https://code.claude.com/docs/en/memory#claude-ignores-the-end-of-my-subdirectory-claude-md)
- Each rule file should cover one topic with a descriptive name (`testing.md`, `api-design.md`); subfolders such as `frontend/`, `backend/` are allowed. — [Memory docs](https://code.claude.com/docs/en/memory#set-up-rules)
- Rules dir supports symlinks for sharing across projects; symlink targets outside the working directory need external-import approval, and then only unscoped ones load. — [Memory docs](https://code.claude.com/docs/en/memory#share-rules-across-projects-with-symlinks)
- Path-scoped rules and nested CLAUDE.md files load into message history, so compaction summarizes them away; if a rule must persist, drop `paths:` or move it to the project-root CLAUDE.md. — [Context window docs, "What survives compaction"](https://code.claude.com/docs/en/context-window#what-survives-compaction)
  - Contradicted in tone by the memory docs, which say these "load again on demand" after `/compact`: they reload only when a trigger file is touched again. — [Memory docs](https://code.claude.com/docs/en/memory#instructions-seem-lost-after-compact)

**Which mechanism for what (OFFICIAL)**
- CLAUDE.md: "Core conventions and build commands"; rules: "Language-specific or directory-specific guidelines"; skills: "Reference material, repeatable workflows." Rule of thumb: "Keep CLAUDE.md under 200 lines. If it's growing, move reference content to skills or split into `.claude/rules/` files." — [Features overview, "CLAUDE.md vs Rules vs Skills"](https://code.claude.com/docs/en/features-overview#compare-similar-features)
- Skills: name and description load every session, body only when used; keep `SKILL.md` under 500 lines; combined `description` + `when_to_use` is truncated at 1,536 characters in the listing; `disable-model-invocation: true` keeps a side-effect skill from loading until typed. Skills can also take `paths:` globs. — [Skills docs](https://code.claude.com/docs/en/skills)
- Subagents: isolate noisy work, return a summary; Explore and Plan agents start without CLAUDE.md. — [Features overview](https://code.claude.com/docs/en/features-overview#understand-context-costs)
- Imports (`@path`, max depth 4 hops) "help you organize a long file but don't reduce its context cost, because imported files load together with the CLAUDE.md that imports them." — [Memory docs](https://code.claude.com/docs/en/memory#import-additional-files)
- Nested CLAUDE.md vs path-scoped rule: nested file lives with the code and the directory owner maintains it; a path-scoped rule sits in central `.claude/` and fits "all conventions in one place, or the same rule applies to many scattered paths." — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#choose-between-per-directory-claude-md-and-path-scoped-rules)
- Two-level split is the common pattern: root = rules that apply everywhere (coding standards, commit conventions); subdirectory = area-specific stack conventions. Example subdirectory file is 3 lines of rules. — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#layer-claude-md-files-by-directory)
- When layering stops scaling, move conventions to skills, plugins, MCP. — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#centralize-conventions-when-layering-stops-scaling)

**When a rule becomes a hook (OFFICIAL)**
- Two classes: non-deterministic (prompt, CLAUDE.md, skills; "no guarantee") and deterministic (hooks, deny rules, sandbox, managed settings). — [Best practices, "Deterministic and non-deterministic instructions"](https://code.claude.com/docs/en/best-practices#deterministic-and-non-deterministic-instructions)
- "If you keep adding emphasis to a CLAUDE.md line and Claude still misses it, that's a sign the line belongs in a hook. The reverse holds too: if you have hooks for things that are only preferences, delete them and let Claude decide." — [Best practices](https://code.claude.com/docs/en/best-practices#deterministic-and-non-deterministic-instructions)
- "A hook is for a rule with zero exceptions, and `Prefer named exports` has plenty, so that one stays in CLAUDE.md." — [Best practices](https://code.claude.com/docs/en/best-practices#enforce-steps-with-hooks)
- Examples given: never read `.env` → `permissions.deny`; run formatter after edits → `PostToolUse` hook on `Edit|Write`; do not touch `migrations/` → `PreToolUse` hook exit 2; typecheck before finishing → `Stop` hook with `|| exit 2` (blocks up to eight consecutive stops, cap adjustable with `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`). — [Best practices](https://code.claude.com/docs/en/best-practices#enforce-the-check-with-a-stop-hook)
- Use `command`, `http` or `mcp_tool` hooks for real enforcement; `prompt` and `agent` hooks ask another model and are not deterministic. Add `onFailure: "block"` if the action should also stop when the hook crashes or times out. — [Best practices](https://code.claude.com/docs/en/best-practices#enforce-steps-with-hooks)
- Deny rules hold in every permission mode, including auto and bypassPermissions. Deny on `Read` also covers some Bash reads like `cat .env` but not a script that opens the file; a `WebFetch` domain deny does not stop `curl` unless the sandbox is on. — [Best practices](https://code.claude.com/docs/en/best-practices#limit-access-with-permission-rules-and-the-sandbox)
- "Whatever the scope, keep the enforced set small. Every hook and deny rule will occasionally fire when it shouldn't, and someone has to maintain each one. If you ever find yourself at forty of them, most are probably preferences." — [Best practices](https://code.claude.com/docs/en/best-practices#choose-who-a-rule-applies-to)
- Hooks cost zero context unless they return output. — [Features overview](https://code.claude.com/docs/en/features-overview#understand-context-costs)
- Anthropic blog: "A real guardrail needs to be deterministic, and the enforcement methods are hooks and permissions." — [Claude blog, Steering Claude Code](https://claude.com/blog/steering-claude-code-skills-hooks-rules-subagents-and-more)
- Auto mode is a classifier, "so your 'never' rules belong in deny rules or hooks"; a chat instruction like "don't push until I've reviewed" can be lost on compaction. — [Best practices](https://code.claude.com/docs/en/best-practices#change-the-permission-mode)
- Managed settings/CLAUDE.md split: tool blocks, sandbox, env → managed settings; style and compliance reminders → managed CLAUDE.md. "CLAUDE.md instructions shape Claude's behavior but are not a hard enforcement layer." — [Memory docs](https://code.claude.com/docs/en/memory#deploy-organization-wide-claude-md)
- Anthropic's own CLAUDE.md for its GitHub Action repo uses prose "Do not..." lines for CI hardening and backs them with enforcement in the workflow ("Do not skip or weaken the check"). — [anthropics/claude-code-action CLAUDE.md](https://raw.githubusercontent.com/anthropics/claude-code-action/main/CLAUDE.md)

### Inferences
- Layering for a Django SaaS repo, derived from the docs: root CLAUDE.md (commands, global gotchas, pointers) → `.claude/rules/*.md` with `paths:` for `**/models.py`, `**/migrations/**`, `**/tests/**`, `**/templates/**` → skills for procedures (add-integration, release, incident) → hooks and deny rules for no-exception rules (do not edit applied migrations, do not read `.env`, run formatter, tenant-scoping check).
- Unscoped rule files cost the same as CLAUDE.md. Splitting one long file into unscoped rule files saves nothing; only `paths:` scoping, skills, or deletion save context.
- Path-scoped rules are lost at compaction until a matching file is touched again, so an invariant that must hold even mid-task after compaction belongs in the root file or a hook.

### Gaps
- No Anthropic guidance found on the maximum number of path-scoped rule files, or on overlap between several matching rules.
- Did not verify whether `paths:` rules trigger on Glob/Grep results alone; docs name Read, Write, Edit and single-file Bash reads only.

## 3. What a good CLAUDE.md for a web app contains, with real public examples

### Takeaway
Real, popular repos use short root files: commands, "never/do not" rules, pointers to deeper docs, and gotchas. Architecture maps are kept brief or pointed to. Anthropic itself now says to omit architecture overviews that the code shows. No well-regarded public multi-tenant Django example was found.

### Cited Findings
**Anthropic's own repos (OFFICIAL)**
- `anthropics/claude-code-action/CLAUDE.md`: about 75 lines, seven sections: Commands (`bun test`, `bun run typecheck`, `bun run format`), What This Is, How It Runs, Key Concepts, "Things That Will Bite You", Code Conventions, Security hardening. Imperative tone: "Runtime is Bun, not Node. Use `bun test`, not `jest`." "If you move token revocation into `run.ts`, it won't run if the process crashes." (rules carry a reason). — [raw file](https://raw.githubusercontent.com/anthropics/claude-code-action/main/CLAUDE.md) (line count is the fetch tool's estimate)
- `anthropics/claude-code` CLAUDE.md is reported as 40 lines on one topic (CI workflow safety). — [Repowise survey, COMMUNITY](https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif)

**Survey of popular repos (COMMUNITY, descriptive, single author, undated in fetch)**
- 194 repos checked: root AGENTS.md in 88, root CLAUDE.md in 58, both in 50. 30 repos (25k to 282k stars) with a root CLAUDE.md analyzed: 8 are symlinks to AGENTS.md, 13 are 1 to 13 line wrappers pointing to AGENTS.md (10 use `@AGENTS.md`), 9 are full files. Median root length the agent reads: 179 lines (range 13 to 1,067); 19 of 30 are 200 lines or fewer. — [Repowise](https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif)
- Section frequency in those 30: pointers to other docs 97%; "never/do not" rules 93%; build/test/lint commands 87%; commit/PR/branch rules 83%; repo layout 80%; code conventions 73% (last, likely because linters enforce style). — [Repowise](https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif)
- react's file is 13 lines; Grafana's is one line (`@AGENTS.md`). — [Repowise](https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif)
- Descriptive study of 922 Claude Code agent files: median 485 words; testing instructions in 75.0%; security instructions in 14.5%; no outcome measured. — arXiv 2511.12884, as cited by [Dunlop, COMMUNITY](https://www.alexdunlop.com/writing/claude-md-best-practices) (primary paper not fetched)
- Curated lists exist (josix/awesome-claude-md; ArthurClune/claude-md-examples) but their contents were not verified. — [search result summary, unverified](https://github.com/ArthurClune/claude-md-examples)

**Recommended content shape**
- HumanLayer (COMMUNITY, Nov 25, 2025): root file covers WHY (purpose), WHAT (stack, codebase map, esp. monorepos), HOW (tooling, how the agent verifies work). "Prefer pointers to copies"; use `file:line` references rather than code snippets that go stale; its own root file is under 60 lines; "Never send an LLM to do a linter's job." — [HumanLayer](https://www.humanlayer.dev/blog/writing-a-good-claude-md)
  - Tension with OFFICIAL: Anthropic's docs now say layout and architecture descriptions are unnecessary; HumanLayer's WHAT section predates this. See [Best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing).
- Verification steps: "If your repo already has [a pass/fail check], the single most useful line in your CLAUDE.md is the command that runs it." Ask for evidence (command and output). — [Best practices, "Give Claude a check to run"](https://code.claude.com/docs/en/best-practices#give-claude-a-check-to-run)
- Glossary: no official guidance found. Anthropic's "decisions that aren't in the repo" and "places where the code is misleading" categories are the closest fit for domain terms that the code names ambiguously.

**Django examples (COMMUNITY, secondary summary of a search; not individually verified)**
- Common Django-specific lines: exact test command (`pytest` with pytest-django, or `python manage.py test`; one suggests `pytest apps/ -x --reuse-db`); name the settings module and `DJANGO_SETTINGS_MODULE`; use `makemigrations --check` or have Claude propose migration content for review rather than run `migrate`. — [search results summary](https://github.com/laurore2025/skilll-django), [DeployHQ templates](https://www.deployhq.com/blog/claude-md-agents-md-examples)
- Anthropic's docs show a Django-relevant analogue in monorepo form: "Never edit a migration after it has merged. Add a new migration instead." and "Copy `.env.example` to `.env` before running anything." — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#layer-claude-md-files-by-directory)

### Inferences
- A good web-app root file, from the sources: (1) exact commands including single-test, (2) 5 to 15 never/always invariants with a reason, (3) a "gotchas" block for misleading code, (4) pointers (path + one-line purpose) to deeper docs, (5) commit and PR rules. Skip the directory tree and dependency list.
- For tenant-isolation invariants (a common need in multi-tenant apps), the sources suggest a split: one root line stating the rule and why; a path-scoped rule for `**/views.py`, `**/querysets*.py`, `**/models.py`; and a hook or CI test that mechanically checks it. No public source was found that does this for Django.

### Gaps
- No well-regarded public Django multi-tenant CLAUDE.md was found. The Django results are template-site or small-repo examples of unknown quality.
- Did not read individual files from react, excalidraw, bun, playwright, pytorch or electron; only the survey's claims about them.
- No source on glossary sections.

## 4. Token and context cost of instruction files, imports and auto memory; keeping sessions cheap

### Takeaway
CLAUDE.md and unscoped rules are charged on every request. Imports do not save anything. Skills, path-scoped rules, subagents and hooks are the ways to defer cost. Project-root CLAUDE.md survives compaction; conversation instructions do not. Auto memory loads up to 200 lines or 25KB of MEMORY.md.

### Cited Findings
**Cost by mechanism (OFFICIAL)**
- CLAUDE.md: loaded at session start, cost "Every request". Skills: descriptions every request, body on use. MCP: tool names at start, schemas deferred (tool search on by default). Subagents: isolated. Hooks: zero unless they return output. — [Features overview, "Context cost by feature"](https://code.claude.com/docs/en/features-overview#context-cost-by-feature)
- Illustrative session: system prompt 4,200 tokens; auto memory 680; skill descriptions 450; `~/.claude/CLAUDE.md` 320; project CLAUDE.md 1,800; a path-scoped rule 290 to 380. Labeled illustrative. — [Context window docs](https://code.claude.com/docs/en/context-window)
- Check real numbers with `/context` (live breakdown), `/context all` (memory files list, per-MCP-tool tokens) and `/memory`. — [Context window docs](https://code.claude.com/docs/en/context-window#check-your-own-session)
- Block-level HTML comments in CLAUDE.md are stripped before injection, so maintainer notes cost no tokens (comments in code blocks are kept). — [Memory docs](https://code.claude.com/docs/en/memory#how-claude-md-files-load)
- `CLAUDE.local.md` for personal notes; gitignore it. — [Memory docs](https://code.claude.com/docs/en/memory#import-additional-files)
- `claudeMdExcludes` skips named CLAUDE.md or rules files by glob. — [Memory docs](https://code.claude.com/docs/en/memory#exclude-specific-claude-md-files)
- Subagents: each sends its own requests and counts against usage; fresh subagent must regather context; set `model: haiku` for simple jobs; restrict `tools:` for read-only reviewers. — [Best practices](https://code.claude.com/docs/en/best-practices#know-what-subagents-cost)

**Compaction (OFFICIAL)**
- Survives `/compact`: system prompt, project-root CLAUDE.md and unscoped rules (re-injected from disk), auto memory, plan-mode plan file, skill descriptions (v2.1.304+), up to five recently touched files (over 5,000 tokens come back as a path reference), invoked skill bodies capped at 5,000 tokens each and 25,000 total. Does not survive intact: conversation-only instructions, hook-added context, path-scoped rules and nested CLAUDE.md until retriggered. — [Context window docs, "What survives compaction"](https://code.claude.com/docs/en/context-window#what-survives-compaction)
- Truncation keeps the start of a skill file, so put key instructions near the top. — [Context window docs](https://code.claude.com/docs/en/context-window#what-survives-compaction)
- `/compact focus on X` steers the summary; `/clear` between unrelated tasks ("costs nothing"); `/rewind` → "Summarize from here"; `/autocompact <tokens>` moves the threshold. — [Context window docs](https://code.claude.com/docs/en/context-window#when-your-context-fills-up)
- "Every request sends the whole conversation, so a session that's collected three unrelated tasks re-reads all three on every turn of the fourth." Cache lasts about an hour on a subscription and five minutes on API key or cloud provider. — [Best practices, "Keep cost and context down"](https://code.claude.com/docs/en/best-practices#keep-cost-and-context-down)
- Anthropic now calls "The context window is your main constraint, manage it aggressively" outdated for 1M-window models, but still says `/clear` between tasks is worth doing. — [Best practices](https://code.claude.com/docs/en/best-practices#what-you-can-stop-doing)
- Context-engineering post: compaction, structured note-taking (agent keeps a `NOTES.md`), and sub-agents are the three long-horizon techniques; note-taking "suits iterative development with clear milestones." — [Anthropic Engineering, Sep 29, 2025](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

**Auto memory (OFFICIAL)**
- First 200 lines or 25KB of `MEMORY.md` load at session start; topic files are read on demand. Claude skips what is derivable from the code or already in CLAUDE.md. Four types: user, feedback, project, reference. Machine-local, per git repo, shared across worktrees. The limit applies only to MEMORY.md. — [Memory docs, "Auto memory"](https://code.claude.com/docs/en/memory#auto-memory)
- Auto memory is not loaded into subagents (except forks). — [Memory docs](https://code.claude.com/docs/en/memory#how-it-works)

**Handoff and progress files (OFFICIAL)**
- Long-running harness pattern: `claude-progress.txt` log written at the end of each session; JSON feature list with a `passes` field (JSON chosen because the model is "less likely to inappropriately change or overwrite JSON files compared to Markdown files"); `init.sh` to start the app; git commits as handoff. Each session starts with `pwd`, git log, progress file, feature list, then a basic end-to-end test. — [Anthropic Engineering, Nov 26, 2025](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Prompting guide repeats this: keep `progress.txt` and `tests.json` and use git for state tracking across context windows. — [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices)
- For multi-day work: `/rename` plus `claude --resume <name>`; plan mode writes the plan to a file that is re-injected after compaction. — [Best practices](https://code.claude.com/docs/en/best-practices#steer-the-session); [Large codebases docs](https://code.claude.com/docs/en/large-codebases#scope-and-plan-changes-that-span-packages)

### Inferences
- "Decision logs read by slice" is not in Anthropic's docs. It follows from the progressive-disclosure and just-in-time retrieval guidance: reference the log from CLAUDE.md by path and tell Claude to read only the relevant section, and keep the log out of imports (imports load in full).
- The cheapest structure for a large integration doc: skill (name + 1-line description always loaded) with the body, or a docs file referenced by path, rather than an `@import`.
- A build-history file belongs outside always-loaded context (plain doc, `git log`, or a skill); Anthropic says Claude "skips anything it can derive" from code and git history for auto memory, which suggests the same test for CLAUDE.md.

### Gaps
- No Anthropic number for the combined-size warning threshold ("combined limit at session start" is not quantified in the page).
- No source measuring real token savings from path-scoped rules versus unscoped.

## 5. Keeping instructions current: lessons into the repo, decision logs, memory tools, audits, lint tools

### Takeaway
Anthropic's loop: a repeated mistake or review comment becomes a CLAUDE.md edit; review CLAUDE.md changes in PRs; give it an owner; audit every three to six months and after model releases; use `/doctor` and `/doctor prompt-audit`. Third-party linters exist but are unproven.

### Cited Findings
**Official practices**
- Triggers: "A repeated mistake or a recurring review comment is a CLAUDE.md edit, not a one-off correction in chat." — [Features overview, "Build your setup over time"](https://code.claude.com/docs/en/features-overview#build-your-setup-over-time)
- Review CLAUDE.md edits in PRs; revisit after major model releases; add a Stop hook that reads the session transcript path and proposes CLAUDE.md updates. — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#layer-claude-md-files-by-directory)
- Review configuration every three to six months and after major model releases; assign one accountable owner (a DRI with authority over settings, permissions, marketplace and CLAUDE.md conventions). — [Claude blog, May 14, 2026](https://claude.com/blog/how-claude-code-works-in-large-codebases-best-practices-and-where-to-start)
- "Give it an owner, and review changes to it like code." — [Claude blog, June 18, 2026](https://claude.com/blog/steering-claude-code-skills-hooks-rules-subagents-and-more)
- `/doctor prompt-audit` (needs v2.1.283+): flags instructions written for older models, references to files or commands that do not exist, and contradictions across CLAUDE.md, CLAUDE.local.md, AGENTS.md, rules, skills, commands, subagents and output styles; reports proposed edits and changes nothing until asked. Takes a path argument. — [Memory docs, "Audit your instruction files"](https://code.claude.com/docs/en/memory#audit-your-instruction-files)
- `/doctor` proposes trims for CLAUDE.md. `/init` generates a starting file and, if one exists, suggests improvements. `CLAUDE_CODE_NEW_INIT=1` gives an interactive multi-phase init for CLAUDE.md, skills and hooks. `/import` copies other agents' config. — [Memory docs](https://code.claude.com/docs/en/memory#set-up-a-project-claude-md)
- `InstructionsLoaded` hook logs which instruction files load, when and why; useful for debugging path-scoped rules. — [Memory docs](https://code.claude.com/docs/en/memory#claude-isn-t-following-my-claude-md)
- Memory vs CLAUDE.md placement: user preferences and corrections → auto memory; instructions and rules → CLAUDE.md. "Ask Claude 'add this to CLAUDE.md'" to put something in the repo instead of auto memory. — [Memory docs](https://code.claude.com/docs/en/memory#view-and-edit-with-memory)
- Skill usage telemetry: OpenTelemetry `skill_activated` event shows which skills go unused, for consolidation. — [Large codebases docs](https://code.claude.com/docs/en/large-codebases#keep-skills-discoverable)

**Community**
- HumanLayer (Nov 2025): do not auto-generate CLAUDE.md with `/init`; "CLAUDE.md is the highest leverage point of the harness". — [HumanLayer](https://www.humanlayer.dev/blog/writing-a-good-claude-md). Contradicted in emphasis by Anthropic, which recommends `/init` as a starting point and then removing lines: "From there the work is mostly removing lines." — [Best practices](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)
- Third-party lint/score tools (COMMUNITY, search-result summaries, licenses and maintenance not verified): cclint (TypeScript linter for CLAUDE.md, skills, subagents, hooks; duplicate content, `@import` syntax, size limits), AgentLinter, claudemd-lint (seven dimensions, 1 to 10), reporails-cli (42 rules), AI Rules Linter (0 to 100), Locul analyzer (browser-based). Scoring scales are not standardized. — [cclint](https://github.com/felixgeelhaar/cclint), [AgentLinter](https://agentlinter.com/), [search summary](https://codecoincognition.substack.com/p/your-claudemd-is-lying-to-your-ai)
- A `/doctor prompt-audit` walkthrough exists (Flavio Copes) but was not fetched. — [flaviocopes.com](https://flaviocopes.com/claude-code-prompt-audit/)

### Inferences
- A lightweight maintenance loop that matches Anthropic's guidance: (1) when a correction repeats, add one line to the right layer in the same PR; (2) `<!-- comment -->` owner and date notes cost no tokens; (3) run `/doctor prompt-audit` on a schedule and after each model change; (4) a Stop hook that proposes edits, reviewed by a human.
- "Lessons go in the repo, not personal memory" matches the official split: auto memory is machine-local and not shared across machines, so team-wide lessons must go in CLAUDE.md, rules or skills.
- Every fact in a rule file should carry a source and a date as an HTML comment, which keeps it auditable without token cost. This is an inference; no source recommends it directly.

### Gaps
- No evidence found that third-party linters improve outcomes; no head-to-head comparison.
- No Anthropic guidance on decision-log format (ADR style or otherwise).

## 6. AGENTS.md: support in Claude Code and sharing one instruction set across tools

### Takeaway
Claude Code reads AGENTS.md natively from v2.1.277 (announced around Sep 18, 2026), but only when no CLAUDE.md or CLAUDE.local.md exists in or above the working directory. The portable pattern is AGENTS.md as the shared file plus a CLAUDE.md that imports it with `@AGENTS.md` and adds Claude-specific lines.

### Cited Findings
- Default behavior table: AGENTS.md and no CLAUDE.md → reads AGENTS.md; both present → reads CLAUDE.md only; CLAUDE.md that imports AGENTS.md → both through the import. Requires v2.1.277+. — [Memory docs, "AGENTS.md"](https://code.claude.com/docs/en/memory#agents-md)
- Counts as "has a CLAUDE.md": `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` in or above the cwd. Does not count: `~/.claude/CLAUDE.md`, managed CLAUDE.md, `.claude/rules/`. Adding a `CLAUDE.local.md` stops Claude reading AGENTS.md unless you set the option below. — [Memory docs](https://code.claude.com/docs/en/memory#when-claude-code-reads-agents-md)
- `/config` → "Project instructions": `claude-md-or-agents-md` (default), `claude-md-and-agents-md`, `claude-md`, `managed-only`. In `and` mode an AGENTS.md already loaded via import or symlink is not read twice. — [Memory docs](https://code.claude.com/docs/en/memory#choose-which-instruction-files-load)
- Nested AGENTS.md in subdirectories load when Claude reads a file there and that directory has no CLAUDE.md of its own. `AGENTS.local.md`, `AGENTS.override.md` and `.agents/` are not read. — [Memory docs](https://code.claude.com/docs/en/memory#when-claude-code-reads-agents-md)
- Unavailable: versions before v2.1.277; built-in plugin disabled; sometimes the first session after upgrade; before v2.1.281 on Bedrock or with telemetry disabled. — [Memory docs](https://code.claude.com/docs/en/memory#when-agents-md-support-is-unavailable)
- Differences when read through the setting: `InstructionsLoaded` hooks do not fire; `--add-dir` AGENTS.md does not load; external `@path` imports load without a prompt if already approved. — [Memory docs](https://code.claude.com/docs/en/memory#where-agents-md-differs-from-claude-md)
- Recommended sharing pattern: `CLAUDE.md` containing `@AGENTS.md` then a `## Claude Code` section with Claude-only lines (example: "Use plan mode for changes under `src/billing/`"). Symlink (`ln -s AGENTS.md CLAUDE.md`) also works but Edit/Write refuse to write through a symlink, and on Windows git checks out a committed symlink as a text file unless `core.symlinks` is on. — [Memory docs, "Share one file with other coding tools"](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools)
- `/init` reads `.cursor/rules/`, `.cursorrules` and `.github/copilot-instructions.md`; with `CLAUDE_CODE_NEW_INIT=1` also AGENTS.md, `.devin/rules/`, `.windsurf/rules/`, `.clinerules`. `/import` copies another agent's instruction files, MCP servers, commands, subagents and skills once. — [Memory docs](https://code.claude.com/docs/en/memory#migrate-instructions-from-other-tools)
- Remove old workarounds: a `SessionStart` hook that prints AGENTS.md duplicates content once native reading works; a `CLAUDE.md` that says in words "read AGENTS.md" only works if Claude chooses to open it. — [Memory docs](https://code.claude.com/docs/en/memory#remove-an-earlier-agents-md-workaround)
- Spec site: AGENTS.md is plain Markdown with no required fields; suggested sections are overview, build and test commands, code style, testing, security; nested files with "the closest AGENTS.md to the edited file wins"; stewarded by the Agentic AI Foundation under the Linux Foundation; claims 60k+ open-source projects; Claude Code is not on its listed-tools page as fetched. — [agents.md](https://agents.md)
- Prevalence: of 30 popular repos with a root CLAUDE.md, 25 tie it to AGENTS.md (8 symlinks, 13 wrappers, ten using `@AGENTS.md`). — [Repowise, COMMUNITY](https://dev.to/repowise/i-read-the-claudemd-files-of-30-popular-repos-here-is-what-they-put-in-iif)
- Known Windows issue reported in secondary sources: `@AGENTS.md` import not expanded in the VS Code extension (issue #81189). Unverified. — [search summary](https://travis.media/blog/claude-md-import-agents-md)
- CONFLICT: Dunlop's page (verified 12 Aug 2026) says "Claude Code does not read AGENTS.md at runtime" (citing issue 6235 open since Aug 21, 2025). That was true before v2.1.277 and is superseded by the official docs above. — [Dunlop](https://www.alexdunlop.com/writing/claude-md-best-practices); [Memory docs](https://code.claude.com/docs/en/memory#agents-md)

### Inferences
- If only Claude Code is used, a CLAUDE.md alone is simplest. If other tools may read the repo, keep shared content in AGENTS.md and a short CLAUDE.md with `@AGENTS.md` plus Claude-only items (hooks mention, plan-mode rules, skills pointers). Import form works on Windows; symlink does not reliably.
- `.claude/rules/` and skills are Claude-specific; AGENTS.md has no path-scoping, so shared rules that need scoping use nested AGENTS.md files.
- An import does not lower context cost, so the shared file must also fit the length target.

### Gaps
- Exact release date for v2.1.277 comes from a secondary summary (Sep 18, 2026); the official page gives only the version.
- Did not verify which tools besides Claude Code read nested AGENTS.md identically, or read `.claude/rules/`.

## 7. Evidence: measurements, evals and studies on adherence, rule count limits, examples vs rules

### Takeaway
Evidence is thin and mixed. One 2026 factorial study found length, placement, splitting and a contradiction did not change adherence, but having any CLAUDE.md raised adherence from zero. An ETH Zurich study found context files do not improve task success and add over 20% cost, yet instructions are well followed, so use them for non-standard practices. An older benchmark shows instruction-following degrades with density.

### Cited Findings
**Studies**
- McMillan, arXiv 2605.10039 (May 11, 2026, single author): 1,650 Claude Code CLI sessions, 16,050 function-level observations, two TypeScript codebases, Sonnet 4.6 primary, Opus 4.6 cross-check, Opus 4.7 descriptive. Manipulated file length, instruction placement, file architecture, contradictions in adjacent files. Result: no detectable effect for any; Bayes factors 0.05 to 0.10 support the null for length and contradictions. Largest effect was within-session: each extra generated function lowered the odds of compliance by about 5.6% (OR 0.944), replicated on a second codebase and on Opus 4.6. — [arXiv abstract](https://arxiv.org/abs/2605.10039)
- Same study, as reported by Dunlop (COMMUNITY): with no CLAUDE.md a rule was followed 0 of 524 times; with one, 67.7%; 71.3% on new code vs 45.1% on editing existing code; length tested at 25, 100, 250, 500 lines. Limits: TypeScript only, Claude Code only, single turn, trivial target annotation. No study found testing IMPORTANT or YOU MUST. — [Dunlop](https://www.alexdunlop.com/writing/claude-md-best-practices) (figures not in the arXiv abstract page; unverified against the paper)
- Gloaguen et al., arXiv 2602.11988 (v1 Feb 12, 2026; v3 Sep 29, 2026), ETH Zurich-linked authors: four coding agents; SWE-bench tasks with LLM-generated context files plus a new set of issues from repos with developer-written files. Context files "do not generally improve task success rates" and raise inference cost "by over 20% on average"; instructions are well followed; repository overviews did not help; useful for non-standard practices; agents ran more tests when a file was present. — [arXiv](https://arxiv.org/abs/2602.11988)
- Lulla et al., arXiv 2601.20404 (Jan 28, 2026; v2 Mar 30, 2026): 10 repos, 124 PRs; AGENTS.md present is associated with 28.64% lower median runtime and 16.58% fewer output tokens with comparable completion. Association only; small sample; output tokens only. — [arXiv](https://arxiv.org/abs/2601.20404)
- Polandra et al., arXiv 2610.21421 (Oct 15, 2026, APSEC 2026): five instruction categories (repository overview, function description, implementation detail, testing, reconstruction steps) across 31 combinations, two non-Claude models, five Python libraries; instruction count alone did not determine token use; which category helps varied by model. Task is regenerating a library from the file, not normal issue work. — [arXiv](https://arxiv.org/abs/2610.21421)
- IFScale, Jaroslawicz et al. (arXiv 2507.11538, July 2025, NeurIPS 2025): 20 models, keyword-inclusion instructions at densities 10 to 500; best frontier models reach only 68% accuracy at 500 instructions; bias toward earlier instructions; reasoning models hold up better but with more variance. Quantity only, English only, keyword task. — [arXiv](https://arxiv.org/abs/2507.11538)

**Practitioner claims (COMMUNITY, not primary evidence)**
- HumanLayer (Nov 25, 2025): "Frontier thinking LLMs can follow ~ 150-200 instructions with reasonable consistency"; smaller models degrade faster; "As instruction count increases, instruction-following quality decreases uniformly." Secondary sources add that Claude Code's system prompt uses about 50 of those slots; that claim is unverified. — [HumanLayer](https://www.humanlayer.dev/blog/writing-a-good-claude-md)
- A DEV post's "compliance drops to 60-70% for files over 200 lines" has no primary source found. Treat as unconfirmed. — [search summary](https://dev.to/nishilbhave/claudemd-best-practices-the-complete-2026-guide-435j)

**Examples vs rules**
- OFFICIAL: "A few well-crafted examples... improve accuracy and consistency"; 3 to 5 examples; wrap in `<example>` tags; but for context files Anthropic says keep canonical examples, not a laundry list. — [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices); [Context engineering post](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- No study found comparing examples against rules inside CLAUDE.md files specifically.

### Inferences
- The studies do not agree on length: McMillan finds no length effect up to 500 lines (one model family, trivial rule, TypeScript); Anthropic and HumanLayer still advise short files. The consistent reading is: length may matter less for adherence than assumed, but it costs tokens every request (Gloaguen: +20% cost) and risks drowning the few non-obvious rules.
- All studies agree on what helps: non-standard, non-derivable practices. All find repo overviews unhelpful. That supports cutting architecture descriptions.
- Adherence falls as a session produces more output (McMillan), which supports hooks or Stop-hook checks for must-hold rules instead of relying on a rule read at the start.
- Generated-by-`/init` files are the weakest case in Gloaguen et al.; hand-written, curated content is not shown to be better on success rate either, so test with real tasks.

### Gaps
- No controlled study of path-scoped rules, skills, or hooks versus CLAUDE.md prose.
- No study of Python/Django or multi-tenant code tasks.
- McMillan's full text and the arXiv 2511.12884 paper were not read; numbers beyond the abstract rely on Dunlop's summary.
- No measurement of ALL CAPS or emphasis on Claude Code adherence; Anthropic's position is guidance, not measured evidence in the sources fetched.
- Gloaguen et al. abstract page gave no numeric success deltas.
