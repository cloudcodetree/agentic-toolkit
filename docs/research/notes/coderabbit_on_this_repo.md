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
---

# How CodeRabbit reviews this repository's pull requests

Back to the [hub](../../HOME.md).

## Summary

CodeRabbit reviewed pull requests here on its own until 2026-12-14. From 2026-12-16 it skips them, saying the repository has fewer than 10 stars. A review still runs when the "Trigger review" box in its skip comment is ticked. A `@coderabbitai review` comment did not start one. The evidence is CodeRabbit's own messages on two pull requests here. No public CodeRabbit page found on 2026-12-16 states the star limit.

## Findings

- On pull request #5, opened 2026-12-14, CodeRabbit reviewed without being asked and posted one finding. [2]
- On pull request #6, opened 2026-12-16, CodeRabbit posted: "This repository does not receive automatic reviews because it has fewer than 10 stars." The comment carries a "Trigger review" checkbox. [1]
- A `@coderabbitai review` comment on pull request #6 got no review within 10 minutes. [1]
- Ticking "Trigger review" on pull request #6 produced a review with two findings within 3 minutes, and the CodeRabbit check turned from skipped to passed. [1]
- CodeRabbit's open-source page says reviews of public repositories are free. Read as a search snippet, not the full page. [3]

## Open questions

- Is the star limit documented, and does it lift at 10 stars? Settled by a CodeRabbit docs page or a pull request here after the repository passes 10 stars.
- Why did the `@coderabbitai review` comment do nothing? A second try on the next pull request would show if it was a one-off.

## Sources

1. https://github.com/cloudcodetree/agentic-toolkit/pull/6: CodeRabbit's skip comment, the manual request, and the review that followed the tick. Read 2026-12-16.
2. https://github.com/cloudcodetree/agentic-toolkit/pull/5: CodeRabbit's automatic review. Read 2026-12-14.
3. https://coderabbit.ai/oss: CodeRabbit's open-source page. Seen as a search snippet 2026-12-16.
