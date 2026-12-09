---
description: Produce a one-page status of what shipped, what is blocked, the key numbers, the risks and the decisions needed.
argument-hint: "[focus: this week | pre-launch | cost | risk]"
---

Produce a standup for this project. Focus: `$ARGUMENTS`. If empty, cover the last 7 days across all work.

This is read and report only. Change no code.

1. Run `git status -s`, `git branch --show-current` and `git log --oneline --since="7 days ago"`. Note the branch and whether the tree is clean.
2. Find the active plan: the newest plan, spec or roadmap doc with unchecked `- [ ]` items. Read CLAUDE.md for where the project keeps them. Count done versus pending.
3. Read the latest numbers the project keeps: metrics docs, reports, dashboards exported to files, usage or cost logs. Ask the `data-analyst` agent for the north star and the worst funnel step when a data source exists. Ask the `finance-controller` agent for the spend trend when cost logs exist. Skip a block that has no source. Never invent a number.
4. Sort everything into four blocks:
   - **SHIPPED**: each item with the metric it should move. Flag "built X" with no metric.
   - **BLOCKED**: `what is stuck -> owner -> what unblocks it -> on critical path? yes/no`. One owner per blocker.
   - **METRICS**: each number with its source file or query. No source, no number.
   - **RISKS**: always two lines, even when green. Cost risk: spend trend, unit cost drift, runs with no ceiling. Trust risk: open safety reports, data or legal exposure, broken promises in public copy.
5. Mark the standup `INCOMPLETE` and name the gap if a blocker has no owner or a number has no source.
6. For a deeper priority call, hand off to the `product-manager` agent.

## Report

Under 25 lines:

```
Health: GREEN | YELLOW | RED
Most important: <one line>
Top decision: <one line>

SHIPPED
- <item> -> moves <metric>

BLOCKED
- <what> -> <owner> -> <unblock> -> critical: yes/no

METRICS
- <metric>: <value> (<trend>) [source]

RISKS
- Cost: <severity> <line> (owner)
- Trust: <severity> <line> (owner)

DECISIONS NEEDED
1. <call> | waiting: <who> | cost of delay: <what>

Next action: <one step>
```

If no decision is needed, write "none, proceed".
