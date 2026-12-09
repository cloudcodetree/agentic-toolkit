---
name: plan-launch
description: Write a launch plan for a feature, tier or release: one-line promise, segment value props, a real proof asset, channels and sequence with payback, sales enablement, honest onboarding, risk clearance, success metric and a kill-or-scale rule, ending in a go or no-go checklist. Use when something approaches general availability.
---

# plan-launch

## When to use

- A feature, tier or release is close to general availability.
- The `plan-go-to-market` command runs a full release.
- A launch is planned but nobody can say what success looks like.

## Inputs

- What is launching: the spec or PRD, and the roadmap item.
- The project's ground truth: CLAUDE.md, README, positioning doc, landing page. Claims must match what the product does today.
- Price and tiers, from the pricing doc or `build-pricing-model`.
- The success metric and the acquisition-cost payback target, from `define-metrics` and `finance-controller`.
- Where plans live. Default: `docs/launches/<release-slug>.md`. A project overrides it by naming a folder in CLAUDE.md or by already keeping plans elsewhere.

## Steps

1. Write the customer benefit in one sentence. If you cannot, stop and get it from `product-manager`.
2. Write the one-line promise for this release. It must connect to what makes the product different, per the project's docs. Generic category copy is cut.
3. Write the value proposition per segment: same core benefit, proof that fits each segment.
4. Name the one proof asset: a real, reproducible screen, output, comparison or demo that shows the promise. Confirm it was made with the shipping product. Never use a result the product cannot reproduce.
5. List the supporting assets: landing page section, announcement post, demo clip, email, in-app notice, changelog entry.
6. Map channels to segments. Set the sequence: teaser, launch moment, sustain. Give each channel an acquisition cost estimate and a payback line.
7. If any tier is sales-led, write the enablement: talking points pulled from the positioning doc, the proof asset, the price, and answers to the top three objections.
8. Write the onboarding path to first value, honest about setup effort. Include a first-run checklist that reaches the activation moment without a surprise bill.
9. Clear the risks. Any public asset showing user content, a real person's likeness or mature content, and any claim about privacy, security or compliance, goes to the `business-legal` plugin if installed, otherwise to a named human. This section must read "cleared" before launch.
10. Set the success metric and the rule: the result that scales a channel, and the result that kills it.
11. Write the file and fill the checklist.

## Output

````markdown
# Launch: <release>
Promise: <one line> | Segment(s): <list> | Date: <target>

## Positioning and value props
## Proof asset
## Supporting assets
## Channels and sequence (acquisition cost, payback)
## Sales enablement
## Onboarding path
## Risk clearance: <cleared | open: items>
## Success metric and kill-or-scale rule

## Go / no-go
- [ ] Promise ties to the differentiator and is approved by the product owner
- [ ] Proof asset is real and reproducible
- [ ] Price and packaging match every public claim
- [ ] Every channel has a payback line
- [ ] Sales enablement and onboarding are ready and honest about setup effort
- [ ] Success metric is instrumented with a target
- [ ] Risk clearance reads "cleared"
````

Reply with the file path, `GO` or `NO-GO`, and five lines: promise, segment, proof asset, primary channel, success metric.

## Checks

- Every checklist box is ticked, or the reply says `NO-GO` and names the open box.
- No claim in the plan describes roadmap work as shipped.
- The proof asset names a file, URL or reproducible command.
- The success metric has a target and a kill threshold.
