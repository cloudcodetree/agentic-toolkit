---
description: Build one go-to-market plan for a release or a segment push, costed for payback and cleared for risk, ending in go or no-go.
argument-hint: "[release or segment, e.g. \"team tier launch\" or \"self-serve push\"]"
---

Build a go-to-market plan for: `$ARGUMENTS`.

If empty, ask one question: is this a release (a feature or tier reaching general availability) or a segment push, and which one?

Rule for the whole plan: every line ties to what makes the product different, or it is cut. Every channel and deal motion carries a payback line against unit cost.

1. Gather inputs: the spec or PRD, the roadmap item, the positioning doc, price and tiers, the metric definitions. Read CLAUDE.md and README so no claim goes beyond what the product does today. If there is no one-sentence customer benefit, stop and ask the `product-manager` agent for it.
2. Ask the `growth-marketer` agent for the one-line promise and the segment value propositions. Check the promise against the roadmap with `strategy-advisor`. If the promise is not approved, stop here.
3. For a full release, run the `plan-launch` skill and continue at step 7. For a segment push, run steps 4 to 6 directly.
4. Demand: `growth-marketer` maps channels to the segment, sets teaser, launch and sustain, and names the one real, reproducible proof asset.
5. Motion: for sales-led tiers, ask the `sales-lead` agent for the target account profile, lead source, top three objections with answers, and a one-pager pulled from the positioning doc. For self-serve, define the in-product upgrade trigger instead.
6. Onboarding: ask the `customer-success` agent for the path to first value, honest about setup effort, with no surprise spend on a trial.
7. Payback: ask the `finance-controller` agent to stress every channel and motion: blended acquisition cost, payback months, trial cost exposure per segment, price versus unit cost at expected usage. A motion that cannot pay back is cut.
8. Risk gate, blocking: every public asset showing user content, a real person's likeness or mature content, and every privacy or compliance claim, goes to the `business-legal` plugin if installed, otherwise to a named human. Contests and user-content campaigns need consent terms. The section reads "cleared" or the plan is `NO-GO`.
9. Write the plan. Default path: `docs/gtm/<target-slug>.md`. A project overrides it by naming a folder in CLAUDE.md.

## Go / no-go

- [ ] Promise ties to the differentiator and is approved
- [ ] Real, reproducible proof asset named
- [ ] Price and packaging match every public claim
- [ ] Every channel and motion has a payback line
- [ ] Sales enablement and onboarding ready, honest about setup effort
- [ ] Success metric instrumented, target set
- [ ] Risk gate reads "cleared"

## Report

```
Plan: <file path>
Decision: GO | NO-GO (<open boxes>)
Promise: <one line>
Segment(s): <list>
Proof asset: <file, URL or command>
Primary channel: <channel> | payback: <months>
Success metric: <metric> | target: <value>
```

Reference the roadmap and the pricing model. Do not copy them into the plan.
