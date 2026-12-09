#!/usr/bin/env python3
"""Estimate the cost of a staged run of paid model or API calls.

Usage:
  python3 estimate.py run.json
  python3 estimate.py --example

Input JSON:
  items           number of items in the run
  batch_discount  fraction off for batch jobs, applied to stages with "batch": true
  stages          list of stages, each with:
    name, model
    fraction            share of items reaching the stage (default 1.0)
    calls_per_item      default 1
    in_tokens, out_tokens        per call
    in_price, out_price          dollars per million tokens
    call_price                   dollars per call, for non-token APIs (optional)
    cached_tokens                cached prompt prefix per call (default 0)
    cache_read_multiplier        cached-read price as a fraction of input price (default 0.1)
    batch                        true if this stage runs as a batch job (default false)

Prints a markdown table, the total, the cost per item, and flags.
"""
import json
import sys

EXAMPLE = {
    "items": 200,
    "batch_discount": 0.5,
    "stages": [
        {"name": "parse", "model": "small-tier", "fraction": 1.0,
         "in_tokens": 1500, "out_tokens": 300, "in_price": 1.0, "out_price": 5.0},
        {"name": "inspect", "model": "top-tier", "fraction": 0.2,
         "in_tokens": 6000, "out_tokens": 800, "in_price": 5.0, "out_price": 25.0,
         "cached_tokens": 4000, "cache_read_multiplier": 0.1},
        {"name": "summarize", "model": "mid-tier", "fraction": 0.2,
         "in_tokens": 2000, "out_tokens": 400, "in_price": 3.0, "out_price": 15.0,
         "batch": True},
    ],
}


def stage_cost(stage, items, batch_discount):
    fraction = float(stage.get("fraction", 1.0))
    calls = items * fraction * float(stage.get("calls_per_item", 1))
    in_tok = float(stage.get("in_tokens", 0))
    out_tok = float(stage.get("out_tokens", 0))
    in_price = float(stage.get("in_price", 0))
    out_price = float(stage.get("out_price", 0))
    cost = calls * (in_tok * in_price + out_tok * out_price) / 1_000_000
    cost += calls * float(stage.get("call_price", 0))
    cached = float(stage.get("cached_tokens", 0))
    mult = float(stage.get("cache_read_multiplier", 0.1))
    cost -= calls * cached * in_price * (1 - mult) / 1_000_000
    if stage.get("batch"):
        cost *= 1 - batch_discount
    return calls, in_tok, out_tok, max(cost, 0.0)


def main(argv):
    if len(argv) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    if argv[1] == "--example":
        print(json.dumps(EXAMPLE, indent=2))
        return 0
    with open(argv[1], encoding="utf-8") as handle:
        run = json.load(handle)

    items = run.get("items")
    flags = []
    if not items:
        flags.append("UNBOUNDED: no item count or cap given; estimate uses 1 item")
        items = 1
    items = float(items)
    batch_discount = float(run.get("batch_discount", 0))
    rows = [(stage, *stage_cost(stage, items, batch_discount)) for stage in run.get("stages", [])]

    print("| stage | model | calls | in tokens/call | out tokens/call | est. $ |")
    print("|---|---|---|---|---|---|")
    total = 0.0
    for stage, calls, in_tok, out_tok, cost in rows:
        total += cost
        print(f"| {stage.get('name', '?')} | {stage.get('model', '?')} | {calls:,.0f} "
              f"| {in_tok:,.0f} | {out_tok:,.0f} | {cost:,.4f} |")
    print()
    print(f"Total: ${total:,.4f}")
    print(f"Per item: ${total / items:,.6f}")
    if not run.get("spend_ceiling"):
        flags.append("NO CEILING: set spend_ceiling and enforce it in the run")
    elif total > float(run["spend_ceiling"]):
        flags.append(f"OVER CEILING: estimate exceeds spend_ceiling {run['spend_ceiling']}")
    for flag in flags:
        print(f"Flag: {flag}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except (OSError, ValueError, TypeError, AttributeError) as e:
        print(f"error: bad input: {e}", file=sys.stderr)
        sys.exit(1)
