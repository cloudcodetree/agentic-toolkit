---
name: define-metrics
description: Define a product's north-star metric and the tree under it (funnel, activation, retention, unit cost against lifetime value, guardrails), each to event, window, denominator, source, owner and target. Use when a number is about to be reported, a feature ships or an experiment starts, or someone asks "how will we know it worked?".
---

# define-metrics

## When to use

- A feature, launch or experiment needs a metric before it ships.
- A dashboard or report quotes numbers nobody has defined.
- The team argues about whether something worked.

## Inputs

- The project's ground truth: CLAUDE.md, README, vision, business plan, roadmap. These name the user and the core value.
- The data sources: database schema, event tables, analytics exports, logs, billing or usage ledgers. Find them with Grep and Glob before asking.
- The thing being measured, if the ask is narrower than the whole product.
- Existing metric definitions, so you extend them instead of starting over.

If no data source exists, the output still defines every metric and lists the events to instrument.

## Steps

1. Map the product's real flow, from sign-up to the core value, from the code and docs. Each funnel step must match a real step.
2. Pick the north star: one number for value delivered to users, such as "weekly completed <core outcome> per active account". Give its event, window and denominator. Reject any candidate that climbs with raw usage, logins or spend, because it rewards cost instead of value.
3. Stage the funnel. For each step give the entry event, the exit event and conversion = exits / entries. Mark the step most likely to cause the biggest early drop.
4. Define activation: the first core outcome within N days of sign-up. Default N = 7. A project overrides it in its metric doc. Give the denominator and the companion metric, time to first value.
5. Define retention: users who reach the core outcome a second and third time, by weekly cohort and by segment. Name the candidate predictors of return and of churn.
6. Define unit cost against lifetime value: variable cost per delivered outcome, taken from the real usage or billing ledger, not a static table. Lifetime value by cohort or tier. Flag cohorts that do not pay back. `finance-controller` owns the margin verdict. You own the measured inputs.
7. Define guardrails that apply to every experiment and launch:
   - Cost per delivered outcome, and the share of usage on the most expensive path.
   - Stopped versus abandoned: where the product stops a user on purpose (a limit, a validation, a cost warning), count "stopped and fixed" apart from "gave up". A stop that prevented waste is a saving, not a loss.
   - Trust and safety: error rate, complaint or refund rate, and for community features the report queue age and time to action.
8. Apply the measurement gate to the thing in question. It is `MEASURABLE` only if it has a target metric defined to event, window and denominator, an instrumentation point that exists or is specified, the guardrails above, and a ship or kill threshold set in advance. Otherwise it is `NOT-MEASURABLE`, with the gap named.

## Output

A short tree, then one table:

```
North star: <metric>
  Inputs: <metric>, <metric>
  Funnel: <step> -> <step> -> <step>
  Activation | Retention | Unit cost vs lifetime value
  Guardrails: <metric>, <metric>
```

| metric | definition (event, window, denominator) | source | owner | target |
|---|---|---|---|---|

End with the verdict line: `MEASURABLE` or `NOT-MEASURABLE: <gap>`. Return this as the reply. Write a file only if the project keeps metric definitions in one.

## Checks

- Every row has all five columns filled. "TBD" in a target column fails the check.
- No metric rises with raw usage or spend alone.
- Every funnel step maps to a real event or a named event to add.
- Unit cost comes from a ledger or a dated price, with the source shown.
- The guardrails include cost and one trust or quality metric.
