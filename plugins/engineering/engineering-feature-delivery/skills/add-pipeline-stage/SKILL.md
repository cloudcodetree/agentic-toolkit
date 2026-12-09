---
name: add-pipeline-stage
description: Adds or changes one unit of a layered pipeline, such as a processing stage, source connector, model provider or repository, behind its interface, test first, one behavior per commit. Use when implementing or modifying a stage, connector, provider or storage adapter in a pipeline with defined seams.
---

# Add a pipeline stage

## When to use
- A new stage in a data or processing pipeline.
- A new implementation of an existing interface: source connector, model provider, repository, storage adapter.
- A change to an existing stage's behavior.

## Inputs
- The task or plan step that asks for the unit.
- The project's seams: the interfaces units must go through. Find them in CLAUDE.md, the architecture docs, or by reading existing stages. If none are documented, list the interfaces the existing stages use and follow them.
- The test command, from the README, package scripts, task runner or CI config.

## Steps
Before coding:

1. Confirm the work is in the current phase or spec scope. If unsure, ask the `architect` agent.
2. Confirm the unit sits behind a seam. A stage talks to the connector, provider and repository interfaces. It never calls an external service, a model SDK or the database directly.
3. Confirm you are on a feature branch, not the default branch.
4. If the unit reads an external source, check its terms of use and rate limits first. If it calls a paid model or API, estimate the cost per run and pick the cheapest tier that meets the need.

The loop, once per behavior:

5. Write the failing test. Assert the real contract. Use fakes for the seams, not mocks of internals.
6. Run it. Watch it fail, and check it fails for the right reason.
7. Write the minimum code that passes.
8. Run it. Watch it pass. Run the neighboring stages' tests too.
9. Commit one logical step, with a message that says which behavior now holds.
10. Repeat for the next behavior.

Rules for particular units:

- A stage that uses a model stamps provenance on its output: model name and prompt or rubric version.
- A stage that reports confidence labels its basis honestly. When the evidence is a proxy or missing, the label says `proxy` or `unknown`. Never imply more certainty than the data supports.
- A stage is idempotent: the same input gives the same output and no duplicate rows.
- A failure becomes a recorded status on the item, never a silently dropped item.

Before merge:

11. Run the full test suite and the project's lint and type checks.
12. If the `quality-code-review` plugin is installed, run its code, QA and security reviewers. Otherwise ask the `architect` agent to review seam discipline and scope.

## Output

```
Unit: <name> behind <interface>
Behaviors: <one line each, with the test that proves it>
Commits: <count>
Tests: <command> -> <result>
Provenance and cost: <what is stamped, cost per run>, or n/a
```

## Checks
- Every behavior has a test that failed before its code existed.
- A search of the new stage finds no direct import of an external client, SDK or database driver. Only the seam implementation itself imports one.
- Re-running the stage on the same input yields the same output.
- The full suite passes.
