---
name: build-pricing-model
description: Build a pricing model from the variable cost of serving a customer: unit cost per scenario, tiers with included usage, price floor, break-even and underwater usage, overage rate, blended margin and a verdict per tier. Use when setting or changing a price, a tier, a credit pack or a deal discount.
---

# build-pricing-model

## When to use

- A first price, a new tier, a credit or usage pack, or a price change.
- A sales deal needs a floor or a volume discount checked.
- Margin looks wrong and nobody knows which tier is underwater.

## Inputs

- What the customer gets: the delivered unit (a report, a generation, a seat-month, an API call).
- The variable cost of one unit: model tokens, paid API calls, compute, storage. Take it from live sources first: provider dashboard, CLI, billing export, usage ledger. Fall back to a pricing page with its date. If a rate is unknown, state the assumed rate. Every dollar figure must trace back to it.
- Actual usage logs, for the waste factor and the usage mix.
- The target gross margin. Default: 70%. A project overrides it in its pricing or business doc.
- The value to the buyer, if known: time or money the outcome saves them.

## Steps

1. Cost one delivered unit, line by line. Show quantity, unit price and subtotal for each cost component.
2. Apply the waste factor: total units produced divided by units kept, from real logs. Retries, re-runs and discarded output are real cost. Default 1.2 when no logs exist, marked as an assumption.
3. Build three reference scenarios per month: light, typical and heavy user. Cost each.
4. Credit the spend controls. If the product has a check that stops expensive work before it runs (a preview, a cap, a cheap first pass), cost each scenario with and without it. The difference is margin the control protects, and a benefit to sell.
5. Draft tiers. For each: who it is for, included usage, and what sets it apart. Usually a self-serve tier, a team tier, and a custom or usage-based tier for large accounts.
6. Price the floor for each tier: `floor = cost at included usage / (1 - target margin)`.
7. Set the recommended price on value, not on cost: a fraction of what the outcome is worth to the buyer, never below the floor.
8. Find the underwater line: the usage at which price equals cost. Say whether a heavy user in that tier crosses it.
9. Set the overage or pack price above per-unit cost divided by (1 - target margin), so heavy use stays margin-positive.
10. Compute blended gross margin across a realistic mix of tiers and users. State the mix used.
11. Note what gross margin leaves out: support, moderation, legal and safety work, and fixed infrastructure sit in operating cost. Flag them so net margin and runway are not overstated.

## Output

Unit cost:

| component | quantity per unit | unit price (date, source) | cost |
|---|---|---|---|

Scenarios: light, typical and heavy cost per month, with and without spend controls.

Tiers:

| tier | for | included usage | cost at included | floor | recommended | gross margin | underwater at | overage |
|---|---|---|---|---|---|---|---|---|

Then: blended margin and the mix behind it, the assumptions list, and one verdict per tier: `APPROVED` (clears the target at realistic usage, cost from a dated or live source) or `HOLD` with the gap (margin below target, cost unverified, underwater too early) and the fix (raise price, cut included usage, cheaper default, tighter spend control).

Return the model as the reply. Write a file only if the project keeps pricing docs.

## Checks

- Every dollar figure traces to a dated source or a stated assumption.
- Every recommended price is at or above its floor.
- Every tier has an underwater line, and the heavy scenario is tested against it.
- Overage price is above per-unit cost.
- The blended margin states its usage mix.
