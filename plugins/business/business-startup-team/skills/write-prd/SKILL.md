---
name: write-prd
description: Write a product requirements doc for one feature, with problem, user and jobs, scope in and out, flow and states, Given/When/Then acceptance criteria, a cost line, a risk line, the metric it moves and rollout. Use when a non-trivial feature needs a spec before build, or a roadmap item is flagged for a PRD.
---

# write-prd

## When to use

- A feature is about to be built and engineering would otherwise guess at intent.
- The `roadmap` command flagged an item for a spec.
- A scope dispute needs a written in and out list.

Skip it for a bug fix or a change one acceptance criterion can describe.

## Inputs

- The feature idea, in the user's words.
- The project's ground truth: CLAUDE.md, README, and any vision, roadmap, decision log and existing specs. Read them first.
- The metric tree from `define-metrics`, if one exists.
- The price and tier model from `build-pricing-model`, if the feature changes what users pay for.
- Where specs live. Default: `docs/prds/PRD-<feature-slug>.md`. A project overrides this by naming a spec folder in its CLAUDE.md, or by already keeping specs somewhere else. Follow the existing folder.

## Steps

1. Frame the problem in one paragraph: what pain, at which step of the product, for which user. No solution yet. If you cannot name the step it touches, stop and ask.
2. Name one primary user or segment. Write 2 to 4 jobs: "When ___, I want to ___, so I can ___."
3. State the differentiator hook: how this feature uses or strengthens what makes the product different, as named in the project's docs. If it does neither, say why the commodity work is still worth doing.
4. Write scope as two lists. In: the smallest version that delivers the value this cycle. Out: everything deferred, each with a one-line reason. Keep features for a later segment out of the first version.
5. Write the flow: the happy path screen by screen, then the empty, loading, error and blocked states. Mark where `product-designer` owns the visual design.
6. Write acceptance criteria, numbered, as Given/When/Then. Each one must be checkable by a tester without asking. Include at least one criterion for each error and blocked state.
7. Write the cost line. List every action that spends money per use (model calls, paid APIs, compute, storage), its estimated unit cost, how the user sees it before committing, and the cap that stops runaway spend. Use `estimate-run-cost` for the numbers. A PRD with no cost line is not done.
8. Write the risk line. Name anything touching personal data, uploads, other users' content, payments, minors, a real person's likeness or a new country. Route it to the `business-legal` plugin if installed, or to `community-steward` for community features, otherwise list it as an open question for a human. The feature is not done until that sign-off exists.
9. Name the one metric the feature moves and its target, defined to event, window and denominator.
10. Write rollout and dependencies: flag or staged rollout, prerequisite work, who builds.
11. List open questions, each with who answers it.
12. Write the file with the template below. Fill every section.

## Output

````markdown
# PRD: <Feature name>
Owner: <role> | Status: Draft | Cycle: <YYYY-Qn or sprint>
Segment: <primary user> | Product step: <where in the product>

## 1. Problem
## 2. User and jobs to be done
## 3. Differentiator hook
## 4. Scope: in / out
## 5. Flow: happy, empty, loading, error, blocked
## 6. Acceptance criteria (Given/When/Then)
## 7. Cost line
## 8. Risk line and sign-off
## 9. Metric and target (event, window, denominator)
## 10. Rollout and dependencies
## 11. Open questions (owner each)
## 12. Handoffs
````

Reply with the file path and a three-line summary: problem, smallest scope, metric.

## Checks

- Every template section has content. Sections 7 and 8 are not stubs.
- Each acceptance criterion names a starting state, an action and an observable result.
- Every error and blocked state in section 5 has a criterion in section 6.
- The out-of-scope list is not empty.
- The metric has an event, a window, a denominator and a target.
- Each risk in section 8 names who signs it off.
