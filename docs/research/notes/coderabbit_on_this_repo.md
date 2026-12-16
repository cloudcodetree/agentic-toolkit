---
kind: research
owner: maintainer
status: current
last_verified: 2026-12-16
confidence: medium
sources:
  - https://github.com/cloudcodetree/agentic-toolkit/pull/6
  - https://github.com/cloudcodetree/agentic-toolkit/pull/5
  - https://coderabbit.ai/oss
  - https://github.com/cloudcodetree/agentic-toolkit/pull/8
  - https://github.com/cloudcodetree/agentic-toolkit/pull/9
---

# How CodeRabbit reviews this repository's pull requests

Back to the [hub](../../HOME.md).

## Summary

CodeRabbit reviewed pull requests here on its own until 2026-12-14. From 2026-12-16 it skips them, saying the repository has fewer than 10 stars. A review still runs when the "Trigger review" box in its skip comment is ticked. A `@coderabbitai review` comment did not start one then. The free plan also limits how many reviews run: past the limit, CodeRabbit posts "Review limit reached" with the minutes until the next free review, and that comment has no "Trigger review" box. Once that time passes, a `@coderabbitai review` comment does start a review. The evidence is CodeRabbit's own messages on two pull requests here. No public CodeRabbit page found on 2026-12-16 states the star limit.

## Findings

- On pull request #5, opened 2026-12-14, CodeRabbit reviewed without being asked and posted one finding. [2]
- On pull request #6, opened 2026-12-16, CodeRabbit posted: "This repository does not receive automatic reviews because it has fewer than 10 stars." The comment carries a "Trigger review" checkbox. [1]
- A `@coderabbitai review` comment on pull request #6 got no review within 10 minutes. [1]
- Ticking "Trigger review" on pull request #6 produced a review with two findings within 3 minutes, and the CodeRabbit check turned from skipped to passed. [1]
- On pull requests #7, #8 and #9, ticked one after another on 2026-12-16, each review was refused with "Review limit reached". The comment named the minutes until the next free review and had no "Trigger review" box. [4]
- After the stated wait had passed, a `@coderabbitai review` comment on pull request #9 started a review within a minute. The same comment on #8, posted a minute later, got "Review limit reached" again, with 59 minutes to wait. [4][5]
- CodeRabbit's open-source page says reviews of public repositories are free. Read as a search snippet, not the full page. [3]

## Open questions

- Is the star limit documented, and does it lift at 10 stars? Settled by a CodeRabbit docs page or a pull request here after the repository passes 10 stars.
- Why did the `@coderabbitai review` comment do nothing on #6, when it worked on #9 after a review limit? The difference may be the star-limit skip against the review limit, but one case each does not settle it.
- How many free reviews run per hour? Two refusals with waits of 22 and 59 minutes suggest about one, but the plan's terms would settle it.

## Sources

1. https://github.com/cloudcodetree/agentic-toolkit/pull/6: CodeRabbit's skip comment, the manual request, and the review that followed the tick. Read 2026-12-16.
2. https://github.com/cloudcodetree/agentic-toolkit/pull/5: CodeRabbit's automatic review. Read 2026-12-14.
3. https://coderabbit.ai/oss: CodeRabbit's open-source page. Seen as a search snippet 2026-12-16.
4. https://github.com/cloudcodetree/agentic-toolkit/pull/8: the review-limit comments. Read 2026-12-16.
5. https://github.com/cloudcodetree/agentic-toolkit/pull/9: the review limit, then a review started by a `@coderabbitai review` comment. Read 2026-12-16.
