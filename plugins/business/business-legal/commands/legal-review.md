---
description: Run a legal and trust-and-safety review on a feature, a diff or a planned data source, and return one verdict.
argument-hint: "[what to review: a feature name, a file, a diff range, or a source. Default: the working-tree diff]"
---

# Legal review

Review `$ARGUMENTS`. With no argument, review the working-tree diff.

1. Work out what is under review. For a diff, list the files and say in one sentence what the change does. For a feature or a source, find its spec or notes in the project.
2. Decide which seats apply:
   - Always: the `legal-counsel` agent.
   - If the change handles user content, generated media, a real person's likeness or minors: add the `trust-safety-reviewer` agent.
   - If the change adds a data source or a third-party API: run the `check-source-compliance` skill first, and pass its table to `legal-counsel`.
   - If the change adds a dependency, an asset, a telemetry event, a permission or third-party marketing copy: run the `check-license-and-terms` skill first.
3. Start each agent in its own context. Give it what is under review, the project's CLAUDE.md, and the output of any skill from step 2. Run the agents in parallel.
4. Do not soften a finding. If two seats disagree, show both and say which you would follow and why.
5. Print the report.

## Report

```
Reviewed: <what>
Seats: <which ran, which were skipped and why>

<findings, most serious first, one line each>
severity | where | what is wrong | fix

Controls required: <control | owner | earliest stage>
Needs a lawyer: <the question, or "no">

VERDICT: pass | pass with fixes | fail
```

The verdict is the worst verdict any seat gave. This is legal information, not legal advice. Say so in the report whenever the verdict is not a plain pass.
