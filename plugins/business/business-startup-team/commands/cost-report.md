---
description: Report the project's spend posture, or estimate the cost of one planned run before it executes.
argument-hint: "[optional: a planned run, e.g. \"classify 5,000 support tickets\"]"
---

Cost report. Argument: `$ARGUMENTS`.

## With an argument: estimate one run

1. Run the `estimate-run-cost` skill on the described run. Read the pipeline code or config for the stages and models.
2. Flag first if the run has no item cap or no spend ceiling.
3. Report the stage table, the total, cost per item, and the top one to three levers.

## Without an argument: spend posture

1. Read CLAUDE.md, README and config to list every place the project pays per use: model calls, paid APIs, compute jobs, storage. Grep the code for client libraries and API hosts to catch the ones the docs miss.
2. Ask the `finance-controller` agent for:
   - The model or provider tier per stage, with any mis-tiering: an expensive model where a cheaper one would meet the bar.
   - Levers in place versus missing: spend ceilings, item caps, prompt caching, batch jobs, cheap filters in front of expensive stages.
   - An estimate for one representative run or one day of typical traffic.
   - The spend trend from the project's usage or billing logs, if any exist.
   - The top recommendations, each with its dollar saving.
3. Count the team's own agent and CI runs as spend too.

## Where the report goes

If a person is in the session, print it. If the run is scheduled or unattended, write it to `docs/reports/cost-<YYYY-MM-DD>.md`. A project overrides the folder by naming a reports folder in CLAUDE.md. Put any unbounded run at the top.

## Report

```
Cost posture: <date>
Unbounded runs: <none | list>

| stage or service | model or tier | est. monthly $ | lever missing |
|---|---|---|---|

Representative run: <description> = $<total> (<per item>)
Trend: <up | flat | down> <% over period> [source]
Top savings:
1. <change> | saves ~$<amount>/month | trade-off: <line>
Verdict: APPROVED | HOLD (<gap>)
```

Every price carries its date and source, or is marked as an assumption.
