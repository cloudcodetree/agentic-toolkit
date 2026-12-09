# business-startup-team

The product and business roles of a small software team, and the planning rituals they run. A product manager, strategy advisor, designer, growth marketer, sales lead, customer success lead, data analyst, finance controller and community steward each work from the project's own docs and data. Skills turn their method into specs, metric trees, pricing models, launch plans and run-cost estimates. Commands run the standup, roadmap, go-to-market, cost and UX-trace rituals. A workflow runs the product roles over a built surface in parallel.

## Install

```
claude plugin install business-startup-team@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `product-manager` | agent | Turn an idea into a scoped spec with acceptance criteria and a cut list, or decide what to build next |
| `strategy-advisor` | agent | Positioning, moat, business model, one-way-door decisions and deadlocks, with expected-value math |
| `product-designer` | agent | Design direction before build, or a usability and accessibility review of a running surface |
| `growth-marketer` | agent | Positioning, message pillars with proof, conversion and copy review, channels with payback |
| `sales-lead` | agent | Qualify an account, scope a proof of concept, shape a deal against the price floor |
| `customer-success` | agent | Onboarding review, support triage and runbooks, churn risk, ranked user feedback |
| `data-analyst` | agent | Funnel, retention, experiment and cost readouts, each number with its source |
| `finance-controller` | agent | Unit cost, margin, spend caps, runway, and an APPROVED or HOLD verdict on a spend |
| `community-steward` | agent | Design brief, change review and periodic audit for features where users meet each other |
| `write-prd` | skill | Write a PRD with flow, Given/When/Then criteria, cost line, risk line and metric |
| `define-metrics` | skill | Define the north star and metric tree, each to event, window, denominator and target |
| `build-pricing-model` | skill | Price tiers from unit cost: floor, underwater line, overage and blended margin |
| `plan-launch` | skill | Launch plan with proof asset, channels and payback, risk clearance and go or no-go |
| `estimate-run-cost` | skill | Estimate a staged paid run before it executes, with a calculator script |
| `/standup` | command | One-page status: shipped, blocked, metrics, risks, decisions needed |
| `/roadmap` | command | Score and rank the backlog into Now, Next, Later with a do-not-build list |
| `/plan-go-to-market` | command | Go-to-market plan for a release or segment, costed and cleared, ending in go or no-go |
| `/cost-report` | command | Spend posture report, or a cost estimate for one planned run |
| `/trace-page-changes` | command | Timed screenshot, network and console capture of a page to catch changes over time |
| `product-review` | workflow | Run the product roles over a surface in parallel and merge into one ranked report |

## Setup

No configuration is required. The pieces read the project's own files and say what is missing.

- Ground truth: the pieces read CLAUDE.md and README first, then any vision doc, business plan, roadmap, decision log, specs, pricing doc and positioning doc the project keeps. Naming these paths in CLAUDE.md makes every piece faster and more accurate.
- Output paths, each overridable by naming a folder in CLAUDE.md:
  - PRDs: `docs/prds/`
  - Launch plans: `docs/launches/`
  - Go-to-market plans: `docs/gtm/`
  - Roadmap: `docs/roadmap.md`
  - Scheduled cost reports: `docs/reports/`
- Defaults, overridable in the project's metric or pricing doc: activation window 7 days, target gross margin 70%.
- Browser checks in `product-designer`, `growth-marketer`, `customer-success`, `/trace-page-changes` and `product-review` need a browser automation MCP server. Without one, reviews are static and say so. `/trace-page-changes` stops.
- `estimate-run-cost` needs `python3` for its optional calculator script.
- Legal, security, QA and engineering work belong to other plugins. Where the `business-legal`, `quality-code-review`, `engineering-feature-delivery` or `engineering-data-pipelines` plugin is installed, the pieces hand off to it. Otherwise they list the item for a human.

Workflow arguments for `product-review`:

```
{ "target": "the onboarding flow", "url": "http://localhost:3000", "community": true }
```

`community: true` adds the `community-steward` lens. `reviewers` replaces the default lenses with your own `{ agent, lens }` list. `extraReviewers` adds yours to the defaults. An agent from another plugin is named `plugin:agent`.
