---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: low
attribution: page
sources:
  - https://www.youtube.com/watch?v=vlfCjWuv4es
  - https://www.youtube.com/watch?v=mQZB0l-rhxE
  - https://www.youtube.com/watch?v=mU8WKII1gpk
  - https://www.youtube.com/watch?v=y9JtCCZP2MQ&t=29748s
  - https://www.youtube.com/watch?v=9oNvKMd7xJo
---

# YouTube tutorials and conference talks on agentic workflows with Claude Code (as of 2026-12-06)

Back to the [hub](../../HOME.md).

Method and evidence labels. YouTube pages could not be read with WebFetch (it returns only navigation text). I used the Claude in Chrome browser for six pages (paused each video, did not sign in, like, subscribe or comment, closed my tab) to read title, channel, date, description and chapters. Transcripts were not readable in the browser. The only "transcript" content I have is the official AI Engineer page for the Hallie talk, read through a summarizing fetch. Labels used below:
- [T] = from a transcript page (official AI Engineer page, via summarizing fetch)
- [D] = from the video's own description or chapter list, read on YouTube
- [C] = from companion material (official docs, blog, repo, conference page)
- [S] = secondary write-up or search snippet only. Treat as unverified.
Model names (Opus 5.5, Fable 5.2) appear as written in the sources. I did not check them.

## Which videos from Anthropic itself cover Claude Code workflows, and what do they recommend?

### Takeaway
The single best official piece is Lydia Hallie's AI Engineer talk (Nov 11, 2026, about 17.5 min). It says to trim old CLAUDE.md rules, rely on auto mode plus deny rules plus a sandbox, put checks in hooks and CI, and scale human review by risk. The official Claude channel adds a 3-minute verification-loops video backed by a longer blog post. The Code with Claude 2026 recordings (May) exist on claude.com but I found no direct video links and read none of them.

### Cited Findings

**1. "Rethinking Claude Code Best Practices" (Lydia Hallie, Anthropic) — RANK 1**
- Channel AI Engineer (not Anthropic's own channel). Uploaded Nov 11, 2026. About 17.5 min (17:31 per a recap). 1.3M views. Chapters: Evolution of workflow 0:00, Rethinking best practices 2:14, Managing auto mode 4:11, Safety and environment 5:30, Cloud-based environments 8:16, Verification strategies 10:53, Scaling with CI and PRs 14:00, Orchestration and conclusion 15:10. URL https://www.youtube.com/watch?v=vlfCjWuv4es — [D] read on YouTube; speaker is a Member of Technical Staff at Anthropic doing Claude Code developer relations — [D]
- Official transcript, slides and summary: https://ai.engineer/talks/vlfCjWuv4es-rethinking-claude-code-best-practices
- Why credible: first-party speaker, recent, covers the whole loop (permissions, hooks, CI, review). No repo, no demo repo. Short.
- Takeaways:
  1. CLAUDE.md: keep only facts Claude cannot infer from the repo (her example is a legacy directory a mobile app still depends on). Drop stack summaries, directory pointers and emphatic "ALWAYS/NEVER" phrasing written for older models. After a model upgrade run the prompt audit (`/doctor prompt-audit` per the comments and a recap) — [T] [C: https://sparsenotes.com/posts/2026/11/rethinking-claude-code-best-practices-lydia-hallie/]
  2. Permissions: auto mode (a classifier) is now the default mode per one recap. Its trust starts at the current repo. List other trusted repos, buckets and domains in plain English in settings. Add deny rules for irreversible actions (reading `.env`, discarding uncommitted work). Deny rules are checked before the classifier. A cited study says auto mode blocks about 89% of dangerous commands, so about 1 in 10 gets through — [T] [C: https://www.developersdigest.tech/blog/lydia-hallie-rethinking-claude-code-best-practices-ai-engineer-2026]
  3. Sandbox: the OS sandbox makes restrictions apply to child processes (a dependency reading a protected file during tests is refused) and can limit network hosts. Default read access is wide, so add a rule for `~/.ssh`. It covers shell commands only, not Claude's file tools, MCP servers or hooks — [T]
  4. Hooks as checkpoints: lint after edits, relevant tests when a task completes, the full suite on stop. A failing check must exit with code 2 to send Claude back. Exit code 1 lets the task be marked complete — [T]
  5. CI and review by risk: CI runs the same checks on every PR. CI auto-fix lets Claude repair failed checks. Merge-when-ready merges on green. Every PR gets a Claude review from a fresh context. Human review scales: none for docs/copy, one for ordinary changes, two for risky changes — [T]
  6. Cloud sessions: disposable machine, fresh clone, secrets injected at the network layer so the model never sees the value, network allowlist, deny rules committed to the repo so they travel — [T]
  7. Verification in prompts: define "done", give each task its own test, ask Claude to show real output, pick a check that separates the right result from a plausible wrong one — [T]
- Contradiction check: exit-code-2 behavior and "use deny rules, not hooks, for hard blocks" match the official hooks guide (https://code.claude.com/docs/en/hooks-guide) per a search summary — [S]. One commenter objects to exit 2 as an inflexible choice. Not a docs conflict.
- Caveat: the "Orchestrator session (Claude Code Projects)" part was beta at the time. Treat as optional.

**2. "Building verification loops in Claude Code" (official Claude channel) — RANK 2 (cheap)**
- Channel Claude (811K subs). Sep 25, 2026. 3:07. 464K views. Chapters: Hand off your manual checks 0:00, Codify your checks 1:01, The verification loop 1:49. URL https://www.youtube.com/watch?v=mQZB0l-rhxE — [D]
- Companion blog "Building verification loops in Claude Code with skills" (dated Jul 22, 2026 per a Japanese mirror): https://claude.com/blog/building-verification-loops-in-claude-code-with-skills — [C, partial read via a note.com summary: https://note.com/masa_wunder/n/n417421df4c04?hl=en]
- Takeaways:
  1. Turn the manual checks you repeat into a skill in `.claude/skills/` so Claude can check and fix its own output — [D] [C]
  2. Write the skill like an onboarding manual (which page, what to click, what should change, where to go if it fails). Start with one check of 3 to 5 steps. Use objective criteria (console errors, overlapping elements), leave taste to a human — [C, via summary]
  3. Four run modes: one-off, embedded in a generation skill, chained, permanent in every PR — [C, via summary]
  4. Review in a fresh-context subagent that has not seen the implementation history — [C, via summary]
  5. Put build and test commands in CLAUDE.md — [C, via summary]
- A June 2026 Anthropic post says verification skills had the largest measurable effect on output quality internally — [S via search snippet; not opened]. Related unopened posts: https://www.claude.com/blog/getting-started-with-loops and https://claude.com/blog/lessons-from-building-claude-code-how-we-use-skills

**3. Official written guide worth pairing: "Steering Claude Code" — https://claude.com/resources/articles/steering-claude-code-skills-hooks-rules-subagents-and-more — [C, read directly]. No videos linked.**
- Rule of thumb it gives: always-true facts in CLAUDE.md (under about 200 lines), scoped constraints in `.claude/rules/` with `paths`, procedures in skills, isolated side work in subagents, anything that must always happen in hooks. For hard constraints, instructions are unreliable, so use hooks or permissions — [C]

**4. Other official channel uploads (titles, length and age read from the channel page; contents NOT read)** — [D, titles only]
- "Fable 5.2 or Opus? When to use each model in Claude Code" 3:28, about 3 weeks old. Relevant to cost control. Unwatched.
- "How Salesforce uses Claude Code" 16:18, about 1 month. "How Factory is building autonomous software with Claude" 10:38, about 1 month. Customer stories.
- "Getting started with Claude Code Projects" 4:33, about 1 month. https://www.youtube.com/watch?v=omihvjf0A2k. Description (via search): a project is one conversation where Claude runs each task as a parallel thread — [S]
- "Mods in Claude Code: change how Claude Code works" 3:21, about 2 months.
- "Coding on the go with Claude Code" 4:03, about 1 month.

**5. Code with Claude 2026 recordings (conference session pages on claude.com)**
- "How we Claude Code", Arnaud Doko (Anthropic), London, May 20, 2026, 45 min. Described as configuring a real repo with project context files, custom commands, hooks and subagents, then running a stock vs tuned setup on the same task — [C] https://claude.com/code-with-claude/session/ldn-ext-how-we-claude-code . No video link on the page.
- "Live coding session with Boris Cherny and Jarred Sumner", San Francisco, May 6, 2026, 30 min, shows how the Claude Code team uses it daily — [C] https://claude.com/code-with-claude/session/sf-live-coding-session-with-boris-cherny-and-jarred-sumner
- "What's new in Claude Code", Dickson Tsai, May 6, 2026 (20-minute summary) — [C] https://claude.com/code-with-claude/session/sf-whats-new-in-claude-code . Also "The expanding toolkit" (Lucas Gonzalez) on the same page list.
- The SF page lists 9 of 19 recordings with no YouTube links. Content of all sessions unverified.

**6. Older official talk: "Mastering Claude Code in 30 minutes" (Boris Cherny, Anthropic channel)**
- 28:07, streamed over 1 year ago (May 2025), 1.9M views — [D] (seen in YouTube's sidebar). Summaries say it covers ask-then-plan-then-edit, CLAUDE.md as the centerpiece, parallel sessions — [S: https://explainx.ai/blog/boris-cherny-mastering-claude-code-30-minutes-talk-tips-claude-md-plan-first-2026]. FLAG: over a year old. Hallie's Nov 2026 talk says several older habits are now unnecessary. Watch only for the mental model, and re-check slash commands against current docs.

### Inferences
- Anthropic's current line is: fewer prompt rules, more machine-enforced limits (deny rules, sandbox, hooks, CI), and review effort sized to risk.
- For a non-engineer founder, Hallie plus the verification-loops video give the most usable "what to automate" guidance in about 20 minutes total.

### Gaps
- Could not read any transcript on YouTube itself. Hallie details come through the AI Engineer page and recaps.
- Code with Claude session videos: no direct links found, contents unread.
- No official video found dedicated to subagent definitions or plugin choice. The "Steering" article and docs cover that in text.

## Which independent educators and working engineers have the most credible, current (2026) tutorials?

### Takeaway
Credible independent material is thin. The standouts are Matt Pocock (with his open skills repo), plus Dex Horthy and Armin Ronacher as AI Engineer conference talks. The big "full course" channels are mostly promotion for paid communities and I could not confirm their content.

### Cited Findings

**7. "How to Actually Code with AI (ft. Matt Pocock)" — RANK 3**
- Channel NetworkChuck (The NetworkChuck Podcast). Nov 20, 2026. 2:02:36. 875K views. https://www.youtube.com/watch?v=mU8WKII1gpk — [D read on YouTube]
- Chapters (all [D]): Tactical vs strategic programming 5:03, Live demo Grill with Docs 12:35, Smart zone vs dumb zone, write a spec first 25:18, Sub agents in worktrees and code review 34:35, The trust ladder: tests, types, feedback loops 44:52, Starter stack and deep modules 52:31, Improve Codebase Architecture live 1:01:01, What you still need to learn 1:08:15, Where to host your app and deploying safely 1:14:11, Open source and slop PRs 1:26:38.
- Companion repo (MIT): https://github.com/mattpocock/skills (341K stars per the page). Install for Claude Code per the README: `claude plugin install mattpocock-skills@claude-plugins-official`, then `/setup-matt-pocock-skills` once per repo — [C]. Skills include grill-with-docs, to-spec, to-tickets, implement, implement-spec (concurrent implementer subagents), tdd, code-review (parallel subagents), diagnosing-bugs, retro, handoff, writing-for-agents. The README does not mention hooks — [C]
- Why credible: shows a real project (his own video editor), a public repo, a clear loop. Pocock is a known TypeScript educator. Caveats: two hours; episode sponsored by security vendors; he sells courses at AI Hero; it is a conversation, not a tutorial. TypeScript not Django.
- Takeaways:
  1. Loop shown: grill (clarify), spec, tickets, subagents in worktrees, code review, retro — [D]
  2. Align with the agent before it writes code. Write a spec so work stays in the "smart zone" of context — [D chapters and description]
  3. Review by "merge danger" instead of line by line — [D description]
  4. Trust comes from tests, types and fast feedback loops — [D chapter 44:52]
  5. He keeps Opus 5.5 on medium effort (cost and speed) — [D description]
  6. A third-party Chinese guide exists (https://github.com/lushinshang/networkchuck-matt-pocock-code-with-ai). It says it checks claims against current docs, but the visible text lists no discrepancies. Its own notes say it is AI-translated and unproofread — [C, weak]
- Gap: I did not hear the video, so points 2 to 5 rest on the description and chapters, not on what he actually says.

**8. Dex Horthy, Factory — AI Engineer CODE 2026 — RANK 4**
- Conference title "A software factory needs pressure in both directions", Nov 12, 2026, about 20 min, livestream link https://www.youtube.com/watch?v=y9JtCCZP2MQ&t=29748s — [C: https://ai.engineer/code/2026/talks/dexter-horthy]. A standalone upload titled "12 Rules for a Software Factory That Doesn't Ship Slop" is 20:24, about 2 weeks old on AI Engineer — [D, from YouTube sidebar]. Conflict: the conference page says its transcript has no clean list of 12.
- Practices per the page (paraphrased) — [C]: pair forward pressure (starting work) with backpressure (checks). Plan more for hard-to-change things like schemas. Align with mockups. Let agents test their own work (browser, screenshots, CLIs). Fight slop with deterministic tools such as linters and custom rules. Use feature flags for rough experiments. Review cost does not shrink when writing cost does.
- Useful to a founder because it argues for lint and rule checks over trust.

**9. Armin Ronacher, Earendil — "Build the Workshop Before the Software Factory" (AI Engineer)**
- 19:56, about 2 weeks old, 374K views — [D sidebar]. https://www.youtube.com/watch?v=JNexz3Tbiu8
- Argues attention, not agent power, is the bottleneck. Build reliable basics first (linting, fast tests, clear specs) — [S]. Uses his own Pi agent data, not Claude Code. Content unverified.

**10. Lance Martin, Anthropic — "Your Old Prompts Are Making Claude Worse" (AI Engineer)**
- https://www.youtube.com/watch?v=ys6YQ2yfBpM . YouTube sidebar card shows 1:04:03 and about 1 month old (so Oct to early Nov 2026). A search summary said about 18 min. Unresolved, trust the YouTube card — [D] vs [S].
- Argument: stale instructions such as "think step by step" now add cost and hurt results. Fix is an audit command. A recap names it `/checkup prompt-audit`, while Hallie's talk (commenters too) says `/doctor prompt-audit`. Command name unresolved — [S] https://sparsenotes.com/posts/2026/11/unhobbling-the-frontier-lance-martin/ . Savings figures (72% to 90%) are secondary claims, unverified.

**11. "How Anthropic builds software in 2026 with Katelyn Lesse" (The Pragmatic Engineer)**
- 1:50:45, about 11 days before today (late Nov 2026), 302K views — [D sidebar]. https://www.youtube.com/watch?v=9oNvKMd7xJo
- A transcript summary (https://sozai.app/transcript/how-anthropic-builds-software-2026-katelyn-lesse/) says: outputs should be machine-checkable so reviewers need not read every line. A classifier decides which changes need human review. Old and new systems were run side by side on live traffic during a Python-to-Rust move. An agent shadows on-call. A product manager shipped a feature with engineers reviewing. The team that owns the system stays accountable — [S/C, partial; second half of transcript unread]. Summaries conflict on the share of unreviewed PRs (80% vs 20%).
- Not a setup tutorial. Does not discuss CLAUDE.md, hooks or skills by name per that summary.

**12. IndyDevDan — hooks and agentic engineering**
- "I'm HOOKED on Claude Code Hooks" https://m.youtube.com/watch?v=J5B9UGTuNoM with companion repo claude-code-hooks-mastery (per description snippet) — [S]. Date not confirmed, appears to be 2025. "Claude Code Task System: ANTI-HYPE" dated Feb 2, 2026 (hooks as quality gate) — [S: https://frontiermodels.cc/video/claude-code-task-system-anti-hype-agentic-coding/].
- Summaries suggest his 2026 focus moved to a Pi-based harness, not Claude Code — [S]. Sells courses via agenticengineer.com — [S: ayautomate.com]. Verify dates on the channel before relying on him.

**13. Course-length videos (content unverified)**
- Nick Saraev, "CLAUDE CODE ADVANCED FULL COURSE (3 HOURS)": 3:18:22, about 8 months old (a roadmap page says Mar 2026), description pushes a paid Skool community — [D] https://www.youtube.com/watch?v=UPtmKh1vMN8 . Chapter list not read. Aging and promotional.
- freeCodeCamp "Claude Code Full Course", about 1.5 hr, Aug 5, 2026. Covers install, `/goal`, skills, MCP, GitHub, deploy. The page does not mention CLAUDE.md, hooks or subagents — [C] https://www.freecodecamp.org/news/claude-code-full-course/ . Beginner, no repo.
- Nate Herk "Claude Code for Non-Coders (6 Hour Course)" 5:59:00, about 4 months old, 442K views — [D sidebar] https://www.youtube.com/watch?v=jdbOVepEtUE . Nate Herk and Cole Medin also run paid communities — [S: https://www.ayautomate.com/blog/best-claude-code-tutorials]. Contents unverified.
- Traversy Media "Claude Code Crash Course For Developers" 1:03, about 5 months — [S] https://www.youtube.com/watch?v=C2GpeepcmYs . Unverified.

### Inferences
- Ranking by depth plus repo plus recency puts Pocock first among independents. His loop (spec, tickets, worktree subagents, review, retro) is the only independent one with a public Claude Code plugin.
- View counts here track hype, not depth. The 4 to 10 hour courses are the likeliest to be sales funnels.

### Gaps
- Did not read transcripts for any independent video.
- Could not find a Django-specific setup video. Search returned only "build a POS/ERP/CMS in Django with Claude Code" project videos (e.g. https://www.youtube.com/watch?v=nbEoV91ylIo, Library system uploaded July 2026) that I did not open. No credibility signal found.
- Did not find recent videos from Cole Medin, AI Jason or Simon Willison that I could verify.

## What concrete setups do the videos demonstrate (hooks, skills, subagents, plugins, worktrees, plan/test loops, review gates, cost)?

### Takeaway
The converging pattern across the verified sources is: spec first, tests and checks as automated gates (hooks on edit, task complete and stop), fresh-context review, risk-tiered human review, and parallel work in isolated worktrees or cloud sessions.

### Cited Findings
- Hooks: lint on `PostToolUse`, tests on `TaskCompleted`, full suite on `Stop`, exit code 2 to block — Hallie [T]. A Stop-hook gate blocking while tests fail, and a "fix until green, stop after three failed tries" command, appear in third-party write-ups: https://dev.classmethod.jp/en/articles/loop-engineering-claude-code-autonomous/ and https://signaldrifts.substack.com/p/agentic-ai4-loop-hands-on-build-a — [S]
- Skills: verification skills as onboarding manuals, 3 to 5 steps, objective criteria — Anthropic blog [C]. Pocock's skills pack as a ready plugin [C]. Official skills in the Claude Code team's own use: `/code-review`, `/simplify`, `/verify` — [C via search snippet]
- Subagents: fresh-context code reviewer (Anthropic blog [C], Hallie [T]). Pocock's `implement-spec` and `code-review` use parallel subagents [C]. Docs rule of thumb: subagents for side tasks that would clutter the main context [C].
- Worktrees and parallel sessions: Pocock chapter "Sub agents in worktrees" [D]. Hallie's cloud sessions and orchestrator [T]. Boris Cherny's claimed built-in `--worktree` flag (Feb 2026) and `/loop` examples are secondary only — [S: https://www.jitendrazaa.com/blog/others/tips/10-claude-code-tips-from-the-creator-boris-cherny-february/]. Check current docs.
- Plan-first: Pocock's "spec before code" [D]. Dex Horthy: plan more for hard-to-reverse choices like schemas [C].
- Test-first: Pocock's `tdd` skill and "trust ladder" chapter [C, D].
- Review gates: Hallie's risk-tiered human review plus a fresh-context Claude review on every PR [T]. Official blog mentions Code Review with GitHub Actions at PR level [C via summary].
- Cost controls: Pocock runs medium effort [D]. Official video "Fable 5.2 or Opus? When to use each model" exists but unwatched [D title]. Hallie suggests a stronger model for orchestration and a faster one for worker threads [T].
- Plugins: Pocock's pack is the only plugin installation shown that I could verify. No video found comparing plugin choices.

### Inferences
- For a Python/Django repo the transferable pieces are the hook trio, a verification skill (run tests, hit a local URL, check logs), and a fresh-context review subagent. These are stack-neutral.

### Gaps
- No video found that shows a real, reviewed hook script file line by line (IndyDevDan's hooks repo is the likeliest, unverified).
- No video found that covers `.claude/rules/` with path scoping beyond the official article.

## Which videos target non-engineers or founders, and what guardrails do they teach?

### Takeaway
I did not find a verified, high-quality video for non-engineer founders with a guardrail focus. The best fit is Hallie (deny rules, sandbox, risk-tiered review) and Pocock's "deploying safely" and "what you still need to learn" chapters.

### Cited Findings
- Pocock's description says it is for people vibe coding a first app as well as veterans, and has a deploying-safely chapter at 1:14:11 — [D].
- Hallie: deny rules for secrets and irreversible actions, committed to the repo, plus tiered human review — [T].
- Katelyn Lesse episode: a PM shipped a console feature with Claude while engineers reviewed — [S/C partial].
- Unverified candidates from search (not opened): "I Made My First SaaS with Claude Code—As A Non-Coder" https://www.youtube.com/watch?v=-Dh2B2iN9-k ; "Setting up Claude Code security guardrails" https://www.youtube.com/watch?v=-Awaa2oUWYY (a snippet hints that blocking env-file access one way does not work; unverified); "Securing Claude Code: Guardrails for AI-Assisted Development" (Jim Manico) https://www.youtube.com/watch?v=thsdAsgIsFc — [S]. Nate Herk 6-hour non-coder course (see item 13).
- Written (not video) founder guidance that matches: rules that must never break belong in permissions or hooks, not in memory files; test cross-user data access before real users — [S: https://confettisaas.com/blog/build-saas-with-claude-code and https://launchcraft.me/blog/vibe-coding-security-essential-checks-for-non-technical-founders]. Low-authority blogs.

### Inferences
- The guardrail message that survives across sources: do not rely on written instructions for hard limits, run automated checks, and scale human review to risk (money, auth, customer data get a human).

### Gaps
- No founder-focused video watched to confirm guardrail advice. The "I Made My First SaaS as a Non-Coder" and guardrails videos need a real watch before recommending.

## Which popular videos are outdated or mostly promotion?

### Takeaway
Treat the long "build and sell" courses and the "stop building agents" clickbait wave as low priority. Anything older than about mid-2026 may predate auto mode becoming default and the prompt-audit advice.

### Cited Findings
- "Mastering Claude Code in 30 minutes" (May 2025) — dated, see item 6 [D].
- IndyDevDan hooks video (2025) — dated, and his 2026 focus appears to have moved off Claude Code [S].
- Nick Saraev advanced course and Nate Herk 6-hour/10-hour courses: promotional funnels to paid communities (Saraev's description links Skool [D]; Herk and Cole Medin per [S]). Contents unverified.
- "Anthropic's Engineers Stopped Building AI Agents" (Jay E, RoboNuggets, 16:34, 1.3M views, about 12 days old) [D sidebar] https://www.youtube.com/watch?v=VxGIopUQVKo . A fact-check says it, and at least 14 other videos, repackage an AI Engineer talk by Barry Zhang and Mahesh Murag ("build skills, not agents") and overstate it — [S: https://www.kunalganglani.com/blog/anthropic-moving-away-ai-agents]. Original talk date not confirmed. Watch the original, not the repackaging.
- Aggregator pages (developereducators.com, rentierdigital, ayautomate) rank by views or sell offers. The ayautomate list is vendor-published. Rentierdigital's own claims are unsourced and it plugs its newsletter — [C, read directly].
- "Claude Code got leaked" (The PrimeTime) is news commentary, not a tutorial — [S].

### Inferences
- The "old practices now hurt" message from Hallie and Martin means any pre-autumn-2026 video that stresses long emphatic CLAUDE.md rules or "think hard" phrases should be discounted.

### Gaps
- No systematic check of which specific features were renamed or removed in 2026. Command naming conflicts noted (`/doctor prompt-audit` vs `/checkup prompt-audit`).

## Recommended short watch list (for a non-engineer founder)
1. Hallie, "Rethinking Claude Code Best Practices" (17.5 min). https://www.youtube.com/watch?v=vlfCjWuv4es
2. Claude, "Building verification loops in Claude Code" (3 min), then read the blog. https://www.youtube.com/watch?v=mQZB0l-rhxE
3. Pocock on NetworkChuck. Watch chapters at 12:35, 25:18, 34:35, 44:52 and 1:14:11 (about 45 min total). https://www.youtube.com/watch?v=mU8WKII1gpk
4. Horthy, software factory talk (20 min). https://www.youtube.com/watch?v=y9JtCCZP2MQ&t=29748s
5. Optional: Katelyn Lesse interview, review and on-call segments only. https://www.youtube.com/watch?v=9oNvKMd7xJo
