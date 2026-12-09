---
description: Rank the backlog against strategy, user value, margin and build cost, and produce a Now, Next, Later roadmap with a do-not-build list.
argument-hint: "[horizon or theme, e.g. \"next quarter\" or \"onboarding\"]"
---

Run the roadmap ritual. Horizon or theme: `$ARGUMENTS`. If empty, use the next quarter and confirm with the user before writing the file.

1. Read the inputs. Do not rely on memory.
   - Strategy and bets: vision doc, business plan, the last roadmap, the decision log.
   - Backlog: issues, a backlog file, open specs, TODO lists the project keeps.
   - Numbers: metrics docs and cost reports.
   - Open obligations: legal, safety or community items in the decision log or docs.
2. Ask the `strategy-advisor` agent to state one to three bets for the horizon and the segment each serves. An item that ties to no bet goes on the do-not-build list.
3. Ask the `product-manager` agent to state each candidate as an outcome, with its segment and the metric it moves. An item with no metric gets "needs metric" and is routed to the `define-metrics` skill.
4. Score each item from 1 to 5 on four axes:
   - **Moat**: does it deepen what makes the product different? Commodity parity scores low.
   - **Value**: effect on activation, retention or expansion, with the metric named. From `data-analyst` when data exists.
   - **Margin**: effect on unit cost versus price. From the `finance-controller` agent. Items that raise cost with no price lever score low.
   - **Cost**: effort and risk to build. Estimate from the code. If the `engineering-feature-delivery` plugin is installed, ask its planner.
5. Apply the risk gate to each item touching personal data, user content, payments, minors, likeness or new countries: `PASS`, `NEEDS-WORK` or `BLOCKED`. Use the `business-legal` plugin if installed, `community-steward` for community features, otherwise mark `NEEDS-WORK: human review`. A `BLOCKED` item cannot rank.
6. Rank by `Moat + Value + Margin - Cost`. Allow overrides only with a written reason.
7. Sequence for dependencies. Tag each item Now, Next or Later.
8. Write the do-not-build list: what is explicitly out this horizon, and why.
9. Write the roadmap to the project's roadmap file. Default: `docs/roadmap.md`. A project overrides it by naming a roadmap file in CLAUDE.md. Keep the previous version's do-not-build list in view when updating.

## Report

| Rank | Item (outcome) | Segment | Bet | Moat | Value | Margin | Cost | Risk | Now/Next/Later | Reason |
|---|---|---|---|---|---|---|---|---|---|---|

Then:

- **Bets**: one to three lines
- **Do not build**: item and reason, one per line
- **Follow-ups**: items routed to `write-prd`, `build-pricing-model` or `define-metrics`
- The file path written

A roadmap with no do-not-build list is not finished. Re-run when a bet, a cost assumption or a risk obligation changes.
