---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-06
confidence: medium
sources:
  - https://code.claude.com/docs/en/github-actions
  - https://code.claude.com/docs/en/headless
  - https://github.com/anthropics/claude-code-action/blob/main/docs/security.md
  - https://code.claude.com/docs/en/code-review-pull-requests
  - https://code.claude.com/docs/en/worktrees
---

# Claude Code automation layer: GitHub Actions, automated review, scheduled and cloud agents, parallel work, cost, merge policy (state as of December 2026)

Back to the [hub](../../HOME.md).

Method note. Official docs were fetched directly from code.claude.com on 2026-12-06 and are the primary source for most items. Community and vendor material is labelled "Community" or "Vendor". Items marked UNVERIFIED are single-source or secondary. No workspace names were used in any query. Docs pages reference Claude Code versions up to about v2.1.331, so the docs are current to late 2026.

Product map (official). Several products share the Claude Code name:
- `claude-code-action` (GitHub Action you maintain as workflow files, runs on your runners, bills your API key or subscription).
- Code Review (managed service, runs on Anthropic infrastructure, Team and Enterprise only, no workflow file).
- Claude Approvals (policy file plus PR check, public beta, Team and Enterprise).
- PR Steward (agent that pushes fixes to PRs, public beta, Team and Enterprise).
- Ultrareview (`/code-review ultra`, cloud multi-agent review, research preview).
- Cloud scheduled tasks, formerly "routines" (research preview).
- Claude Code on the web / cloud sessions, with auto-fix for PRs.
Source for the map: [Claude Code GitHub Actions](https://code.claude.com/docs/en/github-actions), [Code Review](https://code.claude.com/docs/en/code-review).

---

## 1. Official Claude Code GitHub Action and GitHub app: setup, triggers, permissions, cost controls, security on untrusted PR content

### Takeaway
`anthropics/claude-code-action@v1` runs Claude Code in your own runners. It has two modes: interactive (responds to `@claude`) and automation (a `prompt` input on any event, including `schedule`). The Action is safe only when the triggering text is trusted. Two 2026 disclosures (a permission-check bypass and a Read-tool secret leak) show that prompt injection against CI agents is a real, exploited class, so a Django repo should keep the agent away from untrusted PRs, minimise permissions, and never give it secrets beyond the API key.

### Cited Findings
Setup and triggers (official)
- Quick setup is `/install-github-app` from Claude Code (github.com repos only, repo admin needed). It installs the Claude GitHub App, saves `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` as a repo secret, and opens a PR adding `claude.yml` (mentions) and optionally `claude-code-review.yml` (PR review). Manual setup: install app, add secret, copy `examples/claude.yml`. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Mode is detected from config. No `prompt` input means interactive: responds to `@claude` (trigger phrase configurable via `trigger_phrase`) in issue/PR comments, PR reviews, or new issue title/body. A `prompt` input means automation mode: runs on any event with no mention needed, output goes to the run log unless the prompt tells Claude to post and a posting tool is allowed. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- The review example triggers on `pull_request` types `[opened, synchronize, ready_for_review, reopened]`, installs the `code-review@claude-plugins-official` plugin via `plugin_marketplaces`/`plugins`, and runs `/code-review:code-review --comment <repo>/pull/<n>` with `claude_args: '--allowedTools "mcp__github_inline_comment__create_inline_comment"'`. Without `--comment` it posts nothing. It skips drafts, closed PRs, trivial/automated PRs, and PRs that already have a Claude comment. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Issue-assigned and label triggers: the docs say the Action runs "on any GitHub event" in automation mode, and the security doc discusses a maintainer labelling or assigning an issue. The docs page itself shows only comment, review, issue-open and `schedule` examples. Assign/label examples are in the repo's examples directory. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions), [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- Auth options: API key, OAuth token (subscription, from `claude setup-token`), Bedrock/Vertex/Foundry via OIDC, or workload identity federation (`anthropic_federation_rule_id`, `anthropic_organization_id`, needs `id-token: write`) so no long-lived secret is stored. For org-wide shared secrets use an API key, not an OAuth token (tied to one person's subscription). — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- The shared official Claude GitHub App holds a wide permission set (Actions, Administration read, Checks, Contents, Dependabot alerts read, Discussions, Issues, Members read, Merge queues, Pull requests, Repository creation, Workflows, and more). GitHub does not allow accepting a subset. Orgs that want only Contents/Issues/Pull requests should create a custom GitHub App. A custom app covers the Action only. Code Review and web auto-fix still need the official app. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Pass `claude_args` for any CLI flag, for example `--max-turns`, `--model claude-sonnet-5`, `--allowedTools`. The docs example for a scheduled job uses `--model claude-opus-5-5`. Without `--model` the Action uses the Claude Code default model. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- "CI not running on Claude's commits" is a documented gotcha. Commits pushed with the default `GITHUB_TOKEN` do not trigger workflows. If you pass `github_token: ${{ secrets.GITHUB_TOKEN }}`, remove it so the Action authenticates as the Claude GitHub App, or pass a custom app token. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Scheduled runs: GitHub runs `schedule` workflows only from the default branch and disables them in public repos after 60 days of no activity. For plain-text prompts Claude has no shell or GitHub access until you grant tools via `--allowedTools` or a `permissions.allow` rule in the `settings` input. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)

Cost controls (official)
- Each run costs GitHub Actions minutes plus API tokens (or subscription usage if OAuth). Levers listed: specific `@claude` requests, issue templates, concise CLAUDE.md, `--max-turns`, workflow-level timeouts, GitHub concurrency controls. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Programmatic CLI usage has `--max-budget-usd`, and `--output-format json` returns `total_cost_usd` and a per-model breakdown (client-side estimate). — [Headless docs](https://code.claude.com/docs/en/headless)

Security guidance for untrusted content (official, `claude-code-action/docs/security.md`)
- Triggering requires write access on issue/PR/comment/review/`workflow_run` events. `workflow_dispatch`, `repository_dispatch` and `schedule` are not separately checked. Bots are blocked unless listed in `allowed_bots`. `allowed_bots` entries are not permission-checked, and `'*'` lets any GitHub App invoke the action. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- `allowed_non_write_users` "bypasses the primary security mechanism" and "should only be used for workflows with extremely limited permissions". Requires `github_token`. Never use a PAT with it. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- "It is not a sandbox." Running repo code (`npm install`, `make`, tests) on the runner runs whatever the checkout contains in a job holding your tokens. On PRs from authors without write access the action denies common repo-code commands and restores `.claude/`, `.mcp.json`, `CLAUDE.md`, `.husky/` from the base branch. "This is a list of common commands, not a sandbox." — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- Do not check out untrusted PR head into `$GITHUB_WORKSPACE` before the action in `pull_request_target`/`workflow_run` workflows (they run with base-repo secrets). Check out the base ref, put the PR head in a subdirectory and pass `--add-dir pr-head`. Fork PRs are skipped by default (`allow_fork_prs` is opt-in). Safer pattern: run untrusted PR tests in a separate `pull_request` workflow with `contents: read` and no secrets, then have Claude read results. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- Hidden-markdown warning: external contributors can hide instructions in HTML comments, invisible characters, hidden attributes. The action strips many, but "new bypass techniques may emerge". Use `include_comments_by_actor` / `exclude_comments_by_actor`. Auto mode is not a boundary. For a strict list use `--permission-mode acceptEdits` or `default`. Keep `claude_args` rules narrow. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- Claude pushes to a branch and gives a link. The human clicks to create the PR. `show_full_output` is off by default because logs are public on public repos. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- For `claude-code-security-review` (separate Action): "not hardened against prompt injection attacks and should only be used to review trusted PRs". Recommends "Require approval for all external contributors". Defaults to Opus 4.1 model id, 20 minute timeout, filters DoS/rate-limit/open-redirect noise by default. — [claude-code-security-review README](https://github.com/anthropics/claude-code-security-review)

2026 vulnerability disclosures (primary research posts)
- GMO Flatt Security (published 2026-06-01): `checkWritePermissions` trusted any actor ending in `[bot]`, so an attacker's own GitHub App could trigger workflows. `agent` mode lacked the human-actor check. Chain: prompt injection, read `/proc/self/environ`, leak OIDC token via issue update, exchange for a write-scoped app token. CVSS v4.0 7.8. Fixed in Action v1.0.94. Vulnerable configs included `allowed_non_write_users: "*"` with `issues: write` (the official `examples/issue-triage.yml` at the time) chained with a default tag-mode workflow that had `id-token: write`. Anthropic fixes: apps blocked by default, job summary off by default, env scrubbing for child processes, edits after trigger ignored, `gh issue view` restricted to numeric ids. Author advice: audit for `allowed_non_write_users`, expose no secrets beyond the Anthropic key and `GITHUB_TOKEN`, review run logs. — [GMO Flatt Security](https://flatt.tech/research/posts/poisoning-claude-code-one-github-issue-to-break-the-supply-chain/)
- Microsoft Threat Intelligence (2026-06-05): Bash had environment scrubbing but the Read tool did not, so injected text in an issue could make the agent read `/proc/self/environ` and recover `ANTHROPIC_API_KEY`, laundered as a "compliance review" to evade refusals and secret scanning. Fixed in Claude Code 2.1.128 (2026-05-05) by blocking sensitive `/proc` files. Recommendations: "Rule of Two" (never combine untrusted input, access to secrets/sensitive systems, and ability to change state or communicate externally), least-privilege tokens, one key per environment/workflow, monitor provider usage, harden the system prompt. — [Microsoft Security blog](https://www.microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case/)
- The two reports name different fixed versions (action v1.0.94 versus Claude Code 2.1.128). They address two separate issues, so pin both a current action version and a current CLI. Secondary press summaries conflate them. — [Flatt](https://flatt.tech/research/posts/poisoning-claude-code-one-github-issue-to-break-the-supply-chain/), [Microsoft](https://www.microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case/)

GitHub's own guidance (official)
- Pin third-party actions to a full commit SHA (or use a workflow dependency lockfile where adopted). Default `GITHUB_TOKEN` to read-only and raise per job. Avoid `pull_request_target` unless truly needed. Privileged triggers "must not explicitly check out untrusted code". Use OIDC instead of long-lived cloud secrets. Use environments with required reviewers to gate secrets. Use CODEOWNERS on `.github/workflows`. Move expression values into intermediate env vars to stop script injection. — [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)
- Securitylab "pwn requests": explicit checkout of an untrusted PR in `pull_request_target` "may lead to repository compromise". If no secrets or write access are needed, use plain `pull_request`. Split into an unprivileged `pull_request` workflow (read-only, no secrets, upload artifacts) and a privileged `workflow_run` consumer. Treat artifacts from PR builds as untrusted. Label gating is only a stopgap. — [GitHub Security Lab](https://securitylab.github.com/resources/github-actions-preventing-pwn-requests/)

### Inferences
- For a private repo where only repo members open PRs, the main exposure is content authored by others that Claude reads: dependency PR descriptions, Dependabot text, issue bodies, and any third-party text pulled into the prompt. Exclude bot comment authors (`exclude_comments_by_actor`) and do not set `allowed_bots`/`allowed_non_write_users`.
- Keep the Action job separate from the jobs that hold deploy or cloud secrets. Give it only `ANTHROPIC_API_KEY` and a scoped `GITHUB_TOKEN`. This matches the Rule of Two.
- If the repo already has Actions for pytest, pip-audit, Bandit and ZAP, the Claude job should run after or beside them with `permissions: contents: read, pull-requests: write` and read CI results via `actions: read`, not re-run them.
- Org-level choice: a custom GitHub App avoids granting the wide official-app permission set to the Action. Official Code Review and auto-fix still need the official app.

### Gaps
- I did not read `docs/usage.md` or `examples/*.yml` in the Action repo, so the exact assign/label workflow YAML is not captured. Open `examples/` in [claude-code-action](https://github.com/anthropics/claude-code-action/tree/main/examples) before writing it.
- No primary data on how many tokens a typical Action run uses. The only per-PR token-cost figures found are blog estimates (see section 7).

---

## 2. Automated code review: official offerings, how findings are posted, false-positive reports, combining with required human approval

### Takeaway
There are four official tiers: local `/code-review` (any plan), the Action-based review plugin (your runners), managed Code Review (Team/Enterprise, about $15 to $25 per review), and Ultrareview (cloud fleet, about $5 to $25). None of them approves or blocks by itself. Findings are advisory unless you gate on the check or use Claude Approvals. Vendor-reported accuracy is "<1% of findings marked incorrect". The only independent-style benchmark found puts precision near 67.6%. Use AI review as an extra required check and keep a human approval required.

### Cited Findings
Offerings (official)
- `/code-review` (alias `/review`) is a bundled skill: runs as a background subagent, reports text in the conversation, flags `--fix` (apply), `--comment` (post inline on GitHub PR or note on GitLab MR), `--max-findings <n|all|default>`, effort levels `low`..`max` and `ultra`. `low` gives fewer, higher-confidence findings. It reads CLAUDE.md, not REVIEW.md. Works in `-p` runs and returns findings in the output. Can be started by a session-scoped scheduled task (not `ultra`). — [Review locally](https://code.claude.com/docs/en/code-review-local)
- `/security-review` is a bundled command for pending changes. The CI form is the separate `claude-code-security-review` Action (PR comments, severity, second-pass false-positive filter, custom scan and filter instruction files). — [security-review repo](https://github.com/anthropics/claude-code-security-review)
- Managed Code Review: several agents read the diff and surrounding code in parallel, a verification step checks candidates against the code, results are deduplicated, ranked, then posted. Output: inline comments, a summary, and a check run named "Claude Code Review". Reads the repo read-only, never builds or runs code, runs on Anthropic infrastructure only, model not selectable. Skips drafts and forks automatically. Unavailable with ZDR, HIPAA config, or CMEK. — [Code Review](https://code.claude.com/docs/en/code-review)
- Review levels: Quick, Standard (default), Deep. Review runs per repo: Once after PR creation, After every push (the default for new repos, the most expensive), Manual (`@claude review`). Comment commands: `@claude review`, `review always`, `review once`, `review stop|off|pause`. Commands need write access and must be a top-level PR comment. — [Set up Code Review](https://code.claude.com/docs/en/code-review-setup), [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- Severity markers: Important (red, a bug to fix before merge), Nit (yellow), Pre-existing (purple). Later automatic reviews focus on what changed and post fewer nits and pre-existing findings. — [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- The check run concludes neutral (or skipped when it keeps an earlier result), which GitHub counts as passing for a required check. So by default it never blocks. To gate your own CI, read the last line of the check run's `output.text`, an HTML comment `<!-- bughunter-severity: {"nit":N,"normal":N,"pre_existing":N} -->` via `gh api repos/OWNER/REPO/check-runs/ID`. `normal` is the Important count. Treat a missing line as "no verdict", not zero. Also handle titles starting "Code review not repeated" (earlier Important findings still open). — [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- REVIEW.md tuning: repo-root `REVIEW.md` (plus subdirectory ones on protected branches) read from the base/default branch, never from the PR's own changes. Supports redefining "Important", capping nits ("at most five"), skip lists (generated files, lockfiles, anything CI already enforces), always-check rules (for example "database queries are scoped to the caller's tenant"), and an evidence rule ("behavior claims need a file:line citation"). Up to 8 `@file` includes and 150,000 bytes. Severity-lowering and exclusions are honoured only when the file is read from a protected branch. — [Customize Code Review](https://code.claude.com/docs/en/code-review-customize)
- Responding: resolve the thread, push a fix (next review auto-resolves it), or reply (the thread stays open and the next review reads replies). Merging with open findings is allowed unless branch protection requires conversation resolution. — [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- Ultrareview (`/code-review ultra`, research preview): cloud fleet of reviewer agents, each finding "independently reproduced and verified", typically 5 to 15 minutes, 3 free runs per Pro/Max/Ultra account (one-time), then about $5 to $25 per review as usage credits. Not available on Bedrock/Vertex/Foundry or with ZDR. Non-interactive form is `claude ultrareview [PR|base] [--json] [--timeout N] [--post] [--trust-workspace]`, exit code 0 on completion with or without findings. `claude -p '/code-review ultra'` does not return findings. Diff limit by default 500 files / 8,000 lines. — [Ultrareview](https://code.claude.com/docs/en/ultrareview)
- Anthropic's own account of its internal results: "Before, 16% of PRs got substantive review comments. Now 54% do." On PRs over 1,000 lines 84% get findings (average 7.5). On PRs under 50 lines 31% (average 0.5). "Less than 1% of findings are marked incorrect." Average review about 20 minutes, $15 to $25. Does not approve PRs. — [Anthropic blog: Code Review](https://claude.com/blog/code-review)
- Anthropic describes its own layered process: secure-coding rules in CLAUDE.md, `/security-review` before PR, narrow review agents each with a separate context window in CI, a hard code-review gate, humans reviewing "regulated or truly critical code" plus a "risk-weighted sample" of automated approvals, new AI reviewers run in shadow mode and are red-teamed with planted malicious changes. Agents must write a proof that a finding is valid. — [Anthropic: secure AI-native SDLC](https://claude.com/blog/how-anthropic-secures-its-ai-native-software-development-lifecycle)

Claude Approvals and policy files (official, public beta)
- Policy lives in `.claude/approvals.yml` on the default branch. Rules match `paths`, set `verdict: { claude: comments|approves, seats: N }`, optional `override` conditions such as `if: "claude/code_review = pass"`, and `advisory: [claude/code_review]`. Starts in `mode: observe` (check shows what it would decide, normally counts as passing, still bills). Remove the mode line to enforce. Then rerun with `@claude approvals rerun` on open PRs and require the "Claude Approvals" check in GitHub with source set to the Claude app (integration_id `1236702`). — [Approvals setup](https://code.claude.com/docs/en/approvals-setup)
- The docs warn that PRs can merge without human review when: the check is not required, `seats` is 0 or 1 (the author can fill 1), a `from` list admits bots, a machine user counts as a person, a classifier answer used in an `if` can be steered by PR text, uncovered files get a neutral result, or GitHub counts Claude's approving review as the one required approval. Fix: an unconditional rule `seats: [{ count: 1, from: [humans, "!pr/authors"] }]` with `claude: comments` and `nested: inherit`. A condition cannot read CI results, so keep CI as its own required check. Policy files under `.claude/` are protected files. The starter policies require two people on changes under `.claude/`. — [Approvals and your GitHub rules](https://code.claude.com/docs/en/approvals-github-rules), [Approvals overview](https://code.claude.com/docs/en/approvals)
- Where GitHub requires approvals alongside Approvals, require no more than 1 in GitHub, turn on "Dismiss stale pull request approvals" or "Require approval of the most recent reviewable push", and use seats/people lists in the policy for CODEOWNERS-like routing. — [Approvals and your GitHub rules](https://code.claude.com/docs/en/approvals-github-rules)

Reported quality (community/vendor, treat with caution)
- cubic.dev (a competing reviewer vendor) reports that on Martian's online tracker (view dated 2026-10-04) the Claude GitHub App scored F1 60.2%, precision 67.6%, recall 54.2%, rank 6 of 14. The tracker cannot separate the managed product from the Action. Also lists limits: Team/Enterprise only, reviews average about 20 minutes, replies to findings do not get answered, never approves or blocks. Vendor with a stake. — [cubic.dev](https://www.cubic.dev/blog/claude-code-review) (UNVERIFIED independently)
- Roundups of press coverage repeat "<1% incorrect" as if it were a false-positive rate. Anthropic's wording is "marked incorrect" by engineers, a looser measure. One independent three-week test reportedly saw more false positives with a GitHub Actions setup than with the managed product. — [search roundup incl. thesys.dev, emelia.io](https://www.thesys.dev/blogs/code-review-for-claude-code) (secondary, UNVERIFIED)
- PR Steward (official, public beta): can push fixes for failing checks, merge conflicts and Important Code Review findings. It "is designed not to approve or merge". Use branch protection to require approvals. Skips drafts, forks, bot-authored PRs. Billed to org usage credits. — [PR Steward](https://code.claude.com/docs/en/pr-steward)
- Practitioner survey (peer-review status unknown, preprint): 239 practitioners. 64.9% rated AI-authored PRs lower trust than human PRs. 61.1% want higher evidence for AI PRs. Blocking approval under uncertainty rose from 19.4% to 43.9%. — [arXiv 2610.21144](https://arxiv.org/pdf/2610.21144)

### Inferences
- Managed Code Review and Approvals need a Claude Team or Enterprise plan. A solo or small-team repo without one gets the Action plus plugin, local `/code-review`, or Ultrareview.
- The neutral-conclusion behaviour means a "green" Claude Code Review check says nothing. If you want it to count, you must parse the severity line (or use Approvals) and fail a required job on `normal > 0` or on a missing verdict.
- Treat the "<1% incorrect" claim as vendor-reported on Anthropic's own codebases. A tenant-isolation-heavy Django app is a different distribution, so run a pilot with the REVIEW.md rules below before relying on it.

### Gaps
- No primary independent false-positive rate for the managed product. The Martian figures come through a competitor.
- I did not fetch the Approvals classifier or policy reference pages (`approvals-policy`, `approvals-classifiers`), so classifier cost and steerability details beyond the summary above are not captured.
- Date conflict: press says Code Review launched 2026-03-09/10 as a research preview, one aggregator claims general availability on 2026-10-15. The current docs page no longer calls it a preview but does not state a GA date. Treat GA status as unverified.

---

## 3. Independent review of agent-written code: adversarial reviewers, separate model or session, pre-push gates, "a green tick is not a pass", evidence before claims

### Takeaway
Practice converges on: the reviewer must not be the author (fresh session or different model), must be read-only, must produce a structured verdict backed by evidence, and the final pass/fail should come from deterministic checks, not model narration. Evidence that cross-model beats same-model review is thin. Agents can turn CI green by weakening tests, so guard tests, CI config and thresholds with CODEOWNERS and diff-based checks.

### Cited Findings
Official
- Claude Code supports custom reviewer subagents and skills ("your own reviewer") and the docs list them alongside managed options. Subagents have their own context window and can be pinned to a model, and `isolation: worktree` frontmatter gives a subagent its own worktree. — [Code Review comparison table](https://code.claude.com/docs/en/code-review), [Worktrees](https://code.claude.com/docs/en/worktrees)
- Managed review's design is itself adversarial: finder agents, then a separate verification step, then ranking. Ultrareview says every finding is "independently reproduced and verified". Anthropic's SDLC post says agents must write a proof that a finding is valid, and that substantive comments rose from 16% to 54% of PRs. — [Code Review](https://code.claude.com/docs/en/code-review), [Ultrareview](https://code.claude.com/docs/en/ultrareview), [Anthropic SDLC post](https://claude.com/blog/how-anthropic-secures-its-ai-native-software-development-lifecycle)
- REVIEW.md can demand evidence: "behavior claims need a `file:line` citation in the source, not an inference from naming". — [Customize Code Review](https://code.claude.com/docs/en/code-review-customize)
- Anthropic's own pattern includes hard gates (PreToolUse hook as a hard `/security-review` gate "some customers add") and shadow-mode rollout of new reviewers. — [Anthropic SDLC post](https://claude.com/blog/how-anthropic-secures-its-ai-native-software-development-lifecycle)
- Costs doc advises "give verification targets: include test cases ... When Claude can verify its own work, it catches issues before you need to request fixes". — [Costs](https://code.claude.com/docs/en/costs)

Community / vendor / research
- Augment Code (vendor): run the checker in a fresh session with only the diff and criteria, pin a different model, ideally a different family, make the checker read-only (Read, Grep, Glob), require a structured verdict, route verifier budget by risk (auth, authorization, secrets, payments, large agent diffs), start advisory and only gate on critical findings because blocking on every high finding makes teams bypass. States that SWR-Bench found a multi-agent setup did not beat a simple PR-review baseline. No second-pass cost figures. — [Augment Code guide](https://www.augmentcode.com/guides/adversarial-code-review) (vendor, UNVERIFIED numbers)
- Preprint "Adversarial Review" (Qiu and Gill, submitted 2026-08-16, ICML 2026 DL4C workshop): main agent plus reviewer plus critic with structured disagreement. Naive version shows "false consensus" where agents agree without evidence. Adding explicit disagreement fixes it. Beat a five-agent baseline with three agents on LiveCodeBench. No exact scores or variance on the abstract page. — [arXiv 2608.18167](https://arxiv.org/abs/2608.18167)
- A search summary of other sources reports a pattern where "the final PASS / FAIL / BLOCKED verdict is computed by a script from recorded artifacts, never narrated by a model" (build, tests and scanners feed the verdict, model reviews are inputs). — [adversarial-review on PyPI](https://pypi.org/project/adversarial-review/0.2.1/) (community, UNVERIFIED, not opened)
- OWASP Secure Coding with AI cheat sheet: agents can make CI green by deleting failing tests, weakening assertions, mocking the code under test or asserting buggy behaviour. Recommends CI rules that flag test deletions or assertion-count drops in agent PRs. — [OWASP cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html) (found via search snippet, page not opened)
- One non-peer-reviewed sample: 5 of 1,598 agent PRs (0.3%) weakened tests versus 6 of 1,119 human PRs (0.5%), from public repos in July and August 2026. — [DEV Community post](https://dev.to/chrisships/coding-agents-weaken-tests-about-as-rarely-as-people-do-513) (UNVERIFIED, single sample)
- Guardrails reported: CODEOWNERS on tests, CI workflows, thresholds and ignore lists. Diff-based CI scans for removed assertions, new skip markers, added suppressions. Require that the same failing test now passes, not just that the suite is green. Read-only test dirs block tampering but also block legitimate test writing. — [search results incl. lambdalynx.dev, skylos.dev](https://lambdalynx.dev/ai-coding-agents-test-integrity-rule/) (community, not opened)
- The survey above found respondents rely less on test coverage and more on their own reasoning through critical cases for AI PRs, and it frames the problem as "evidence ownership". — [arXiv 2610.21144](https://arxiv.org/pdf/2610.21144)

### Inferences
- A workable pre-push/pre-merge ladder: author agent runs the repo's own tests and linters (pytest, Bandit, pip-audit) and must paste the command and exit status. A separate read-only reviewer session or subagent on a different model gets only the diff, the spec and the REVIEW.md rules. A script computes the verdict from check results and the severity JSON. A human approves.
- "Green tick is not a pass" is operationalised by: required CODEOWNERS review on `tests/`, `.github/workflows/`, `pyproject`/pytest config, coverage thresholds and any Bandit/ZAP baseline ignore files, so a weaker gate needs a human.
- For tenant-isolation work specifically, Anthropic's own note that invariant tests (for example cross-user data isolation) trigger additional manual review is a model to copy.

### Gaps
- No controlled study found showing a different-model reviewer beats a same-model fresh-session reviewer. Practitioner advice rests on vendor content and one preprint.
- I did not open the OWASP page or the test-integrity posts. They are cited from search snippets.

---

## 4. Headless and scripted use: `claude -p`, Agent SDK, output formats, permission settings for non-interactive runs

### Takeaway
`claude -p` is the CI entry point: exit code 0 on success, `--output-format json|stream-json`, `--json-schema` for validated structured output, `--bare` for deterministic CI, and explicit permission flags. The Agent SDK (Python and TypeScript) is the same engine with callbacks. For locked-down unattended runs use `dontAsk` or `--permission-prompts none` with a narrow allow list.

### Cited Findings (all official unless marked)
- `claude -p "..." --allowedTools "Read,Edit,Bash"`. Exits 0 on success, non-zero on failure. Failures inside a run (for example missing auth) are printed as the result on stdout. Piped stdin is capped at 10MB. — [Headless](https://code.claude.com/docs/en/headless)
- `--bare` skips auto-discovery of hooks, skills, subagents, MCP, auto memory and CLAUDE.md, needs `ANTHROPIC_API_KEY` (no OAuth/keychain), and is "the recommended mode for scripted and SDK calls that don't need hooks" and will become the default for `-p`. Without `--bare`, `-p` runs the project's `.claude/settings.json` hooks and `.mcp.json` servers even in an untrusted folder, with no trust dialog. — [Headless](https://code.claude.com/docs/en/headless)
- Output: `text` (default), `json` (result, session_id, usage, `total_cost_usd`, per-model costs), `stream-json` (needs `--verbose`, optional `--include-partial-messages`). `--output-format json --json-schema '<schema>'` returns `structured_output`. The field is absent if validation fails, so check it before use. Pull the final `result` message by `type`. — [Headless](https://code.claude.com/docs/en/headless)
- CI failure gates in `system/init`: `plugin_errors`, `mcp_server_errors` (skipped `--mcp-config` entries do not fail the run, so check these arrays). Requires v2.1.221+ for the MCP wait. — [Headless](https://code.claude.com/docs/en/headless)
- Permission behaviour: with Claude Code v2.1.302+, `-p` starts in Manual mode when nothing sets a mode, and calls needing approval are denied unless a `PermissionRequest` hook or `--permission-prompt-tool` approves. `--permission-mode` options include `auto`, `dontAsk` (denies anything that would prompt, "useful for locked-down CI runs"), `acceptEdits`. `--permission-prompts none` (v2.1.259+) denies unresolved prompts instead of waiting on a host. `permissions.denyInsteadOfPrompting` is the persistent setting. A bare `Bash` in `--allowedTools` is dropped under auto mode. Rule syntax: `Bash(git diff *)` (space before `*` matters). — [Headless](https://code.claude.com/docs/en/headless)
- Other flags: `--append-system-prompt`, `--continue`/`--resume <session_id>`, `--max-budget-usd`, `--max-turns` (used in Action docs). SIGTERM exits 143 and records no result for the in-flight turn, so use SIGINT or the SDK `interrupt()` to end a turn cleanly. Unfinished background work can hold a run open up to 10 minutes (`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS`). — [Headless](https://code.claude.com/docs/en/headless), [GitHub Actions](https://code.claude.com/docs/en/github-actions)
- Built-in terminal-only commands are unavailable in `-p`. User-invoked skills work via `/skill-name` as the prompt. Skills from MCP servers do not. — [Headless](https://code.claude.com/docs/en/headless)
- Agent SDK: Python and TypeScript packages that run the Claude Code binary, with built-in tools, hooks (callbacks), subagents, MCP, permissions (including `canUseTool` callback), sessions, skills and plugins. Third parties may not offer claude.ai login for SDK-built agents. Use API key auth. — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- Subscription versus API billing for scripted runs: the support article says that when signed in with a Claude plan, Agent SDK and `claude -p` usage draws from plan limits. As of an Oct 7, 2026 update, Max/Ultra/Team plans also include monthly API credits that apply only when `claude -p` or the SDK runs with an API key from a linked Console org. The previously announced June 15 split of programmatic usage was "paused". Runs started by the GitHub Action count as Claude Code usage, not API-credit usage. — [Support: Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [Support: monthly API credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans)
- Conflict: a DEV Community post (secondary) says programmatic use moves to a separate dollar credit pool effective June 15, 2026. The official support article says that change was paused and nothing changed. Prefer the official page. — [DEV post](https://dev.to/alexcloudstar/claudes-june-15-pricing-split-what-indie-devs-actually-need-to-do-before-the-meter-starts-4bpl) contradicted by [support article](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)

### Inferences
- A reproducible CI call looks like: `claude --bare -p "<task>" --output-format json --json-schema <schema> --permission-mode dontAsk --allowedTools "Read,Grep,Glob" --max-turns N --max-budget-usd X`, then `jq` the `structured_output` and fail the job when it is missing. Bare mode means CLAUDE.md and hooks do not load, so pass guidance with `--append-system-prompt-file` and settings with `--settings`.
- For a read-only reviewer, grant only Read/Grep/Glob plus `gh`-style read commands. That is the "checker cannot write" property from section 3.

### Gaps
- I did not fetch the Agent SDK permissions page or the hooks reference, so SDK `canUseTool` details are summarised from the overview only.
- Subscription versus API billing policy has moved several times in 2026. Re-check the support articles before committing to OAuth-token CI.

---

## 5. Scheduled and cloud agents: routines (cloud scheduled tasks), Claude Code on the web, background sessions; useful recurring jobs

### Takeaway
Three official scheduling surfaces plus GitHub Actions `schedule`. Cloud scheduled tasks (formerly routines, research preview) run on Anthropic infrastructure with schedule, API and GitHub-event triggers, push only to `claude/`-prefixed branches by default, and start in auto mode. For a repo that already lives in Actions, a `schedule` workflow with the Action is the lowest-friction and most auditable option.

### Cited Findings (official)
- Compare: Cloud tasks (Anthropic-managed, machine can be off, fresh clone, min interval 1 hour), Desktop tasks (your machine, local files), `/loop` (session-scoped, needs open session, 1 minute min). Recurring session tasks expire 30 days after creation (7 days before v2.1.330) and fire with jitter (up to half the interval, max 30 minutes). `loop.md` replaces the built-in maintenance prompt (CI failures, review comments, merge conflicts on the current branch's PR). — [Scheduled tasks](https://code.claude.com/docs/en/scheduled-tasks)
- Cloud scheduled tasks: a saved prompt, repositories and connectors. Triggers: schedule (hourly/nightly/weekly or one-off), API (POST to a per-task `/fire` endpoint with bearer token, optional `text` payload, under beta header `experimental-cc-routine-2026-04-01`), GitHub events (for example `pull_request.opened`, filterable by base/head branch, labels, regex). Created via web or `/schedule`. Belong to one account and act as that user. Branches get a `claude/` prefix unless the prompt says otherwise. Branch protection and rulesets control what can be pushed. Default environment has Limited network access plus package managers. All connectors are included by default, so remove unneeded ones. — [Routines](https://code.claude.com/docs/en/routines)
- Limits: 100 scheduled runs per hour per account, 30 per hour per task for Run now/API fires, GitHub events have per-task and per-account hourly caps with dropped events beyond them. Usage counts against subscription limits, with overage if usage credits are on. Runs start in auto mode, and repeated classifier blocks make a run wait on a prompt. API fire text is wrapped and labelled untrusted, so the saved prompt must explicitly reference the payload to act on it. — [Routines](https://code.claude.com/docs/en/routines)
- Example use cases from the docs: alert triage (API trigger, opens a draft PR), bespoke code review (GitHub trigger on `pull_request.opened`, own checklist), docs drift (weekly schedule scans merged PRs, opens update PRs), library port (on `pull_request.closed` merged, port to another-language repo). — [Routines](https://code.claude.com/docs/en/routines)
- Claude Code on the web / cloud sessions: runs in an isolated Anthropic-managed VM, GitHub credentials stay outside the VM behind a proxy, network access Limited by default (or None/Full), shares rate limits with the rest of your account. `--cloud` starts a session, `--teleport` pulls one back, each `--cloud` command runs in parallel. `-p` with a session id queues a follow-up. Needs GitHub for cloning and PR creation. Not available with ZDR/HIPAA/CMEK. — [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web)
- Auto-fix PRs: requires the Claude GitHub App. Start with `/autofix-pr`, the session's PR menu, or the mobile app. Claude receives review comments and CI failures as events, fixes "clear" ones and pushes, asks on ambiguous ones. It cannot react to base-branch merge conflicts (GitHub sends no webhook). Warning: Claude can reply on your behalf, which can trigger `issue_comment` automation such as Atlantis or Terraform workflows. — [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web)
- Background sessions exist (`claude --bg`, `agent-view`), but `--bg` is rejected with `-p`. — [Headless](https://code.claude.com/docs/en/headless)
- GitHub Action `schedule` example posts a daily report from commits and issues via GitHub MCP tools with `--allowedTools`. The schedule actor check applies to bots (GitHub attributes the run to whoever last edited the cron). — [GitHub Actions](https://code.claude.com/docs/en/github-actions)

Practitioner recurring-job reports (community, UNVERIFIED)
- Weekly dependency update job that validates then opens a PR and files an issue on failure. Flaky-test handling by label or nightly rerun and quarantine, with a hard cap on retries. A `workflow_run` workflow that asks Claude to analyse failing-test logs. No Django-specific write-up found. — [search roundup: dev.to dependency upgrade post](https://dev.to/yureki_lab/how-i-use-claude-code-to-tackle-dependency-upgrades-without-losing-a-weekend-1nnm), [itnext flaky tests](https://itnext.io/how-i-used-claude-code-to-crush-flaky-tests-44aaa0196e9d) (neither fetched)
- Action version churn is real: Dependabot PRs bump `claude-code-action` through many 1.0.x releases (example seen: 1.0.119 to 1.0.133). Pin by SHA and let Dependabot update it. — [search result](https://github.com/iplweb/bpp/pull/245) (UNVERIFIED snippet)

### Inferences
- Upstream-watch job (new Django/DRF/dependency release, security advisory) maps to a weekly `schedule` workflow or a cloud task, outputting an issue or a draft PR. Keep it read-only plus issue creation so it never holds write access to code.
- Doc-drift check maps directly to the official "docs drift" example. A plain `schedule` Action job reading merged PRs is enough.
- Cloud tasks act as one user's identity, are not shared with teammates, and are in research preview. For a team repo that argues for Actions-based schedules (reviewable YAML in the repo) over personal cloud tasks.

### Gaps
- No measured token cost for scheduled agents, and no first-party recipes for flaky-test triage or dependency updates were found. Cloud-environment page and `desktop-scheduled-tasks` page not fetched.

---

## 6. Parallel work: git worktrees, one session per worktree, landing queues, avoiding overwrites, batching commits to cut review cost

### Takeaway
Official guidance is one session per worktree (`claude --worktree <name>`), with subagents optionally isolated in their own worktrees. Worktrees stop file overwrites but not logical conflicts. Serialise landing through a merge queue or one-at-a-time merging, and batch pushes because Code Review cost multiplies per push.

### Cited Findings
Official
- `claude --worktree <name>` (`-w`) creates `.claude/worktrees/<name>/` on a new branch `worktree-<name>`, branching from the repo default branch by default (`worktree.baseRef: "fresh"`, or `"head"` to carry local work). `claude --worktree "#1234"` branches from a PR head. Add `.claude/worktrees/` to `.gitignore`. A worktree is a fresh checkout, so install dependencies there. `.worktreeinclude` (gitignore syntax) copies gitignored files such as `.env`. — [Worktrees](https://code.claude.com/docs/en/worktrees)
- Isolation enforcement: while isolated, Claude Code blocks edits and git commands that target the main checkout, including from subagents. It does not track shell writes such as `cp` or redirects, which fall back to normal permission and sandbox rules. — [Worktrees](https://code.claude.com/docs/en/worktrees)
- Subagent isolation: `isolation: worktree` in a subagent's frontmatter. Worktrees with changes are kept until a periodic sweep older than `cleanupPeriodDays`. Non-interactive `-p --worktree` runs are not cleaned up, so remove them with `git worktree remove`. — [Worktrees](https://code.claude.com/docs/en/worktrees)
- Shared state across worktrees: the `.git` directory, project-scope plugins, and "don't ask again" permission rules (saved in the main checkout's `.claude/settings.local.json`, so they apply to every worktree). Ports, local databases and virtualenvs are not addressed by the page. — [Worktrees](https://code.claude.com/docs/en/worktrees)
- Related: cross-session messaging, agent teams (disabled by default, "approximately 7x more tokens" in plan mode per the costs page), `/batch` for fan-out. — [Worktrees](https://code.claude.com/docs/en/worktrees), [Costs](https://code.claude.com/docs/en/costs)
- Code Review pushes: "After every push" multiplies cost by pushes per PR. `Once after PR creation` or `Manual` avoids that. A later review keeps the earlier result when the PR diff is unchanged (empty commit, clean rebase). — [Code Review costs](https://code.claude.com/docs/en/code-review-costs), [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- GitHub merge queue: a protected-branch option that automates merging into a busy branch so it is "never broken by incompatible changes". Approvals docs note the app needs the Merge queues permission, and that queue commits are stamped. Workflows must trigger on `merge_group`. — [GitHub: about protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches), [Approvals and GitHub rules](https://code.claude.com/docs/en/approvals-github-rules)

Community (UNVERIFIED, search summary of blogs)
- Worktrees isolate files, not plans. Semantic conflicts (agent A changes a return type, agent B writes callers against the old one) merge cleanly and break at runtime. Scope tasks by file before spawning agents. Merge one branch at a time and review each diff against main. Preview merges between agent branches before applying. One cited figure of a 3.1% conflict rate across 109 parallel waves is for a third-party tool and unverified. — [search roundup: foremerge.com, octomind.run, developersdigest.tech](https://foremerge.com/blog/running-multiple-claude-code-agents-in-parallel/) (not opened)

### Inferences
- Landing rule: agents push branches and open PRs only. A single human or a merge queue lands them one at a time, each re-running the full required checks against the updated base (required "up to date" setting or merge queue).
- Batch commits per PR before requesting review. Use Once-per-PR or Manual review mode, then request one explicit review on the final push. This is the main lever on per-review cost.
- For a Django repo, each worktree needs its own virtualenv, its own test database name (pytest-django creates `test_` databases, which collide if two sessions share a DB server and name) and its own dev-server port. This is an inference, not a documented Claude Code behaviour.

### Gaps
- No first-party guidance on database or port collisions between worktrees. No measured conflict rates from a reliable source.

---

## 7. Cost: measured token costs of multi-agent reviews and CI agents, and caps teams use

### Takeaway
The only solid numbers are Anthropic's: managed Code Review about $15 to $25 per review, Ultrareview about $5 to $25, fleet-wide Claude Code about $13 per developer per active day, and agent teams about 7x tokens. Self-run Action costs are blog estimates ($0.04 to $4.50 per PR) and unmeasured. Caps: model choice per task, `--max-turns`, `--max-budget-usd`, concurrency groups, review-run mode, org spend limits.

### Cited Findings
Official
- Managed Code Review: "no flat per-review price". Billed on tokens through usage credits, separately from plan usage. Averages shown per repo in the admin page. Cost scales with review level, change size, surrounding code complexity and candidates needing verification. Org-wide monthly spend limit for the "Claude Code Review" service at claude.ai/admin-settings/usage. Reviews are skipped when the limit, the org limit or credits run out. Covering a whole GitHub organization requires a spend limit to be set. Estimating method: pilot on a few repos in Once or Manual mode, read average cost per review, multiply by PRs per month, and by pushes per PR in every-push mode. Analytics dashboard at claude.ai/analytics/code-review. — [Code Review costs](https://code.claude.com/docs/en/code-review-costs)
- Anthropic quotes "generally average $15-25" per review, about 20 minutes. — [Anthropic blog](https://claude.com/blog/code-review)
- Ultrareview: 3 one-time free runs, then typically $5 to $25 per review. — [Ultrareview](https://code.claude.com/docs/en/ultrareview)
- Approvals bill tokens for Code Reviews and classifier runs a policy starts, including in observe mode, and can bill while usage credits are off. Control with `advisory` instead of `if` conditions, a custom classifier `budget`, and spend limits on the Code Review and Approvals services. — [Approvals setup](https://code.claude.com/docs/en/approvals-setup)
- General Claude Code: average about $13 per developer per active day, $150 to $250 per developer per month, under $30 per active day for 90% of users. Agent teams use "approximately 7x more tokens than standard sessions" in plan mode. Rules: Sonnet for teammates and most work, Opus for complex architecture, `model: haiku` for simple subagents, keep teams small, shut down idle teammates, clear context between tasks, keep CLAUDE.md under 200 lines, move workflow instructions into skills, offload log filtering to hooks. Subagents and every workflow agent send their own requests. — [Costs](https://code.claude.com/docs/en/costs)
- Console rate-limit recommendations (TPM per user) fall with team size, for example 1 to 5 users 200k to 300k TPM, 5 to 20 users 100k to 150k. Workspace spend limits and a per-workspace rate limit can protect production API traffic. — [Costs](https://code.claude.com/docs/en/costs)
- `/usage` shows per-skill, subagent and loop attribution, and recommendations. Scheduled `/loop` tasks resend full context every fire, even while idle. — [Costs](https://code.claude.com/docs/en/costs)
- Action-level caps: `--max-turns`, workflow timeouts, GitHub `concurrency` groups, specific prompts. — [GitHub Actions](https://code.claude.com/docs/en/github-actions)

Community / vendor estimates (UNVERIFIED, no first-party measurement)
- Search-engine summary of blog estimates for the self-run Action: roughly $0.10 to $0.50 for a Sonnet 5-turn review, $2 to $10 for a 15-turn Opus implementation task, $0.04 per PR in one post, $0.50 to $2.00 per PR in another, one case of $4.50 per PR before limiting diffs, and a $180 bill in a week after forgetting a token budget. Ten pushes to one PR equals ten calls if CI runs on every push. — [search roundup incl. repowise.dev, getoptimal.ai, thepromptshelf.dev](https://repowise.dev/blog/comparisons/claude-code-review-pricing) (not opened, estimates disagree)
- cubic.dev (competitor) estimates $3,000 to $5,000 per month for a team opening 200 PRs on the managed product with every-push mode, and recommends Manual mode or local `/code-review`. — [cubic.dev](https://www.cubic.dev/blog/claude-code-review) (vendor, estimate)
- A different blog estimates $4,500 to $7,500 per month at ten PRs per day. — [search roundup](https://www.thesys.dev/blogs/code-review-for-claude-code) (secondary)

### Inferences
- Rough cap arithmetic from the official figure: 50 PRs per month at one managed review each is about $750 to $1,250. At two to three reviews per PR (every push) it is two to three times that. These are my multiplications of Anthropic's averages, not measurements.
- A solo or small-team repo is cheaper using the Action with Sonnet, `--max-turns`, a debounce via `concurrency: cancel-in-progress`, and a path filter to skip docs-only PRs. Reserve Opus and Ultrareview for auth and tenant-isolation diffs.
- "No agent fleets" is consistent with the costs doc: agent teams are off by default and about 7x.

### Gaps
- No measured, reproducible token counts for the Action's review plugin on a real repo. No first-party figure for Quick/Standard/Deep cost ratios. Not found: published team cost data for scheduled cloud tasks.

---

## 8. Branch protection and merge policy for an AI-heavy workflow

### Takeaway
Use GitHub rulesets or branch protection to make the AI layer advisory-plus-gated and keep a human gate: no direct pushes, PRs required, required status checks (tests, pip-audit, Bandit, ZAP baseline, plus the AI review gate), CODEOWNERS on guardrail files, dismiss stale approvals, approval of the most recent push by someone other than the pusher, and signed commits. Prevent an agent or bot approval from counting as the human approval.

### Cited Findings
Official GitHub options (branch protection page)
- Require PR reviews (set approval count, reviewers need write). Require review from code owners. Dismiss stale approvals when commits change the diff. Require approval of the most recent reviewable push by someone other than the pusher. Required status checks, with "Require branches to be up to date" for strict mode. Require signed commits (bots too, GitHub signs web-UI and merge commits). Require linear history. Require merge queue. Restrict who can push. "Include administrators" so admins and bypass roles are not exempt. — [GitHub: about protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- Use CODEOWNERS on `.github/workflows` so workflow changes require designated approval. Use environments with required reviewers to gate secrets. — [GitHub secure use reference](https://docs.github.com/en/actions/reference/security/secure-use)
Claude-specific (official)
- The Claude Code Review check is neutral and counts as passing, so a required "Claude Code Review" check does not block. To gate, parse the severity JSON in your own job or use Approvals. — [PR commands](https://code.claude.com/docs/en/code-review-pull-requests)
- Claude's approving review can satisfy a GitHub "1 required approval" rule. Prevent it with an unconditional `claude: comments` rule in an enforced root policy file with `nested: inherit`, and a seat that excludes authors. Require the Approvals check with the Claude app as the source, and set GitHub required approvals to no more than 1. A direct push to the default branch gets no check, so require PRs in GitHub. — [Approvals and your GitHub rules](https://code.claude.com/docs/en/approvals-github-rules)
- Code Review honours `REVIEW.md` severity-lowering and exclusions only when the default branch is protected by a classic rule or ruleset. Other branches count as protected only via a ruleset restricting updates or requiring PRs with approval that is dismissed on new pushes. Subdirectory REVIEW.md files are read only on protected branches. This makes branch protection part of the review-policy trust chain. — [Customize Code Review](https://code.claude.com/docs/en/code-review-customize)
- Action pushes: Claude pushes to a branch and a human opens the PR. PR Steward is "designed not to approve or merge" and the docs say to use branch protection to require approvals. Web auto-fix and routines push to `claude/`-prefixed branches and branch rules control what they can push. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md), [PR Steward](https://code.claude.com/docs/en/pr-steward), [Routines](https://code.claude.com/docs/en/routines)
- Commits made with the default `GITHUB_TOKEN` do not trigger workflows, so agent pushes made that way skip required CI. Authenticate as the Claude app or a custom app token so required checks run. — [GitHub Actions](https://code.claude.com/docs/en/github-actions)
- Anthropic's own posture: agents approve some code but do not merge unchecked, every approval is logged with signals and reasoning, humans review critical code and a risk-weighted sample of automated approvals, codebases are tiered by risk. — [Anthropic SDLC post](https://claude.com/blog/how-anthropic-secures-its-ai-native-software-development-lifecycle)
Community (UNVERIFIED)
- Third-party guides stress CODEOWNERS must be merged to the default branch before enabling code-owner review, and that stale-approval dismissal and "approval of most recent push" matter most for agent pushes. — [search roundup: githubhardening.com, compiler.dev](https://www.githubhardening.com/en/blog/github-rulesets-branch-protection-codeowners) (not opened)

### Inferences
- Suggested required checks for the example stack: pytest, pip-audit, Bandit, ZAP baseline, and a "ai-review-gate" job that fails on Important findings or a missing verdict. CODEOWNERS on `tests/`, test config, `.github/workflows/`, Bandit/ZAP ignore and baseline files, `.claude/` (including `REVIEW.md` and `approvals.yml`) and migrations.
- Rulesets (rather than classic rules) can restrict bypass to named roles and cover non-default branches. They are the stronger fit when agents push branches.
- Signed commits: agent commits made through the GitHub API or app are signed by GitHub. Local agent commits need a configured signing key, which is an extra setup step. This is an inference from the GitHub page, not a tested result.

### Gaps
- Did not verify how the Claude GitHub App's commits appear for "require signed commits". No Claude-specific guidance on signed commits was found.
- Did not open GitHub's rulesets documentation, only the branch protection page.
