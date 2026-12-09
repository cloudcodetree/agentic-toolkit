---
name: estimate-run-cost
description: Estimate the dollar cost of a planned batch run or pipeline that calls paid models or APIs, stage by stage, before it runs, and name the levers that cut it. Use when planning a large run, adding a paid model call to a pipeline, choosing a model tier, or asked "how much will this cost?".
---

# estimate-run-cost

## When to use

- Before any run over a batch of items that calls a paid model or API.
- When a pipeline gains a new paid stage or changes model tier.
- When someone asks what a run, a feature or a day of traffic will cost.

## Inputs

- `items`: how many items the run processes. If there is no cap, the run is unbounded. Say so first.
- The stages, in order. For each:
  - `model`: the model or API tier the stage uses, from the code or config.
  - `fraction`: share of items that reach the stage. 1.0 unless an earlier stage filters.
  - `calls_per_item`.
  - `in_tokens` and `out_tokens` per call. Include image or audio tokens for multimodal input. Measure from a logged sample when one exists.
  - `in_price` and `out_price` in dollars per million tokens. For a per-call API use `call_price` instead.
  - `cached_tokens`: the shared prompt prefix that is cached, and `cache_read_multiplier` (the provider's cached-read price as a fraction of input price).
  - `batch`: true if the stage can run as an asynchronous batch job.
- `batch_discount`: the provider's discount for batch jobs, as a fraction off. 0 if not used.
- `spend_ceiling`: the dollar cap the run enforces. Missing means the run is unbounded in cost.

Take prices from the project's docs or config first, then the provider's pricing page. Write the date beside each price. If a price is unknown, state the assumption.

## Steps

1. Read the pipeline code or config to list the stages and the model each uses. Do not trust a doc over the code.
2. For each stage: `calls = items x fraction x calls_per_item`.
3. Stage cost: `calls x (in_tokens x in_price + out_tokens x out_price) / 1,000,000`.
4. Subtract the cache saving: `calls x cached_tokens x in_price x (1 - cache_read_multiplier) / 1,000,000`.
5. Apply the batch discount to stages that can wait: `cost x (1 - batch_discount)`.
6. Sum to a run total. Give cost per item as well.
7. Or write the inputs to a JSON file and run `python3 scripts/estimate.py <file>`. It prints the table and the total. Run it with `--example` to see the input shape.
8. Check tiering: is any stage on a more expensive model than its task needs? Classification, parsing and filtering rarely need the top tier.
9. Check bounds: is there an item cap, and a spend ceiling that stops the run when crossed?
10. Name the top one to three levers, each with its saving:
    - Gate the expensive stage behind a cheap filter stage.
    - Cache the shared prompt prefix.
    - Move non-urgent stages to batch.
    - Drop a stage to a cheaper tier.
    - Add an item cap and a fail-closed spend ceiling.

## Output

| stage | model | calls | in tokens/call | out tokens/call | est. $ |
|---|---|---|---|---|---|

Then: run total, cost per item, the price date and source, the assumptions, flags (`UNBOUNDED`, `MIS-TIERED: <stage>`), and the top levers with their dollar saving.

## Checks

- Every price has a date and a source, or is listed as an assumption.
- The fraction for each filtered stage comes from logs or is marked assumed.
- The total equals the sum of stage rows.
- A run with no item cap or no spend ceiling is flagged before anything else.
