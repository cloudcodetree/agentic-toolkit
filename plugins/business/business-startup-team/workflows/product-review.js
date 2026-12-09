export const meta = {
  name: 'product-review',
  description: 'Review a built product surface through the product roles in parallel (design, onboarding, marketability, measurability, cost, and community safety when asked), browser-verified when a URL is given, then merge into one ranked, decision-ready report. Advisory: it informs the owner and does not block.',
  phases: [
    { title: 'Review', detail: 'each product role reviews the surface through its own lens' },
    { title: 'Synthesize', detail: 'the product manager merges, ranks and gives a verdict' },
  ],
}

// args: { target: "what to review", url?: "running app url", community?: true,
//         reviewers?: [{ agent, lens }] (replaces the defaults), extraReviewers?: [{ agent, lens }] (adds to them) }
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = { target: A } } }
if (!A || typeof A !== 'object') A = {}
const TARGET = A.target || 'the current product surface'
const URL = A.url || null
log(`product-review: target="${TARGET}"${URL ? ` url=${URL}` : ' (no URL: static review)'}`)

const DEFAULT_REVIEWERS = [
  { agent: 'product-designer', lens: 'usability heuristics (clarity of next action, recognition over recall, error prevention and recovery, consistency, feedback), every screen state, visual hierarchy, and accessibility (contrast, focus order, keyboard paths, touch targets, reduced motion)' },
  { agent: 'customer-success', lens: 'first run as a new user: time to first value, confusing or stuck moments, unhelpful empty states, internal jargon reaching the user, and missing help' },
  { agent: 'growth-marketer', lens: 'marketability: can a cold visitor say what this is and why it matters in five seconds, is the value above the fold in their words, is the path to the one primary action clear, copy quality, SEO basics' },
  { agent: 'data-analyst', lens: 'measurability: are the success metrics for this surface defined, instrumented and queryable, and is anything shipping with no way to tell if it worked' },
  { agent: 'finance-controller', lens: 'cost to serve: paid calls per user or session, a fail-closed spend ceiling, the cheapest model or provider that meets the bar, any unbounded or unmetered spend' },
]
const COMMUNITY_REVIEWER = { agent: 'community-steward', lens: 'user-to-user safety: report and block on every surface showing one user to another, moderation due process, data the privacy page does not name, public promises the code makes false' }

// A reviewer names an agent of this plugin (`growth-marketer`) or of any plugin (`other-plugin:agent`), and a lens.
const AGENT_NAME = /^[a-z0-9-]+(:[a-z0-9-]+)?$/
function reviewerList(list, name) {
  if (!Array.isArray(list)) return []
  return list.filter((r) => {
    const ok = r && typeof r.agent === 'string' && AGENT_NAME.test(r.agent) && typeof r.lens === 'string' && r.lens.trim()
    if (!ok) log(`product-review: ignoring an entry in ${name}: ${JSON.stringify(r)}`)
    return ok
  })
}
const OWN = reviewerList(A.reviewers, 'reviewers')
let REVIEWERS = (OWN.length ? OWN : DEFAULT_REVIEWERS).concat(reviewerList(A.extraReviewers, 'extraReviewers'))
if (A.community && !REVIEWERS.some((r) => r.agent === 'community-steward')) REVIEWERS = REVIEWERS.concat([COMMUNITY_REVIEWER])

const SEVERITY = { type: 'string', enum: ['blocker', 'major', 'minor'] }

const FINDINGS = {
  type: 'object',
  required: ['lens', 'findings', 'verdict'],
  properties: {
    lens: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['area', 'issue', 'fix', 'severity'],
        properties: {
          area: { type: 'string', description: 'file:line, or screen and state' },
          issue: { type: 'string' },
          fix: { type: 'string' },
          severity: SEVERITY,
          evidence: { type: 'string', description: 'what was observed: screen, state, command or query' },
        },
      },
    },
    verdict: { type: 'string', enum: ['pass', 'pass with fixes', 'fail'] },
  },
}

const browserNote = URL
  ? `Open ${URL} with a browser automation tool if one is available. Judge the running surface: screenshots, structural snapshot, console and network. Reading source is not observing the app.`
  : `No URL was given. Review the spec, design and code for ${TARGET}, and state that a live browser pass is still needed before sign-off.`

phase('Review')
const reviews = await parallel(REVIEWERS.map((rv) => () =>
  agent(
    `Review ${TARGET} as the ${rv.agent}. Lens: ${rv.lens}.\n${browserNote}\n` +
    'Read the project CLAUDE.md and README first for the user and the product promise. ' +
    'Return only findings you would defend, each with the exact area, the issue, a specific fix and a severity. ' +
    'Stay in your lens. Do not soften findings toward consensus.',
    { agentType: rv.agent.includes(':') ? rv.agent : `business-startup-team:${rv.agent}`, model: 'sonnet', label: `review:${rv.agent}`, phase: 'Review', schema: FINDINGS }
  )
))

phase('Synthesize')
const report = await agent(
  `As the product manager, merge these lens reviews of ${TARGET} into one decision-ready report.\n` +
  `Reviews:\n${JSON.stringify(reviews.filter(Boolean))}\n\n` +
  'Remove duplicates across lenses. Rank by user and business impact times severity. ' +
  'Give each top finding one owner role. List the metrics that must be instrumented before the surface counts as ready. ' +
  'Name security, legal or QA concerns as follow-ups for the review or legal plugins if installed, otherwise for a human. ' +
  'Give one verdict with a one-paragraph reason. This is advisory for the owner, not a block.',
  {
    agentType: 'business-startup-team:product-manager', model: 'opus', label: 'synthesize', phase: 'Synthesize',
    schema: {
      type: 'object',
      required: ['target', 'verdict', 'rationale', 'topFindings'],
      properties: {
        target: { type: 'string' },
        verdict: { type: 'string', enum: ['pass', 'pass with fixes', 'fail'] },
        rationale: { type: 'string' },
        topFindings: {
          type: 'array',
          items: {
            type: 'object',
            required: ['area', 'issue', 'fix', 'severity', 'owner'],
            properties: {
              area: { type: 'string' },
              issue: { type: 'string' },
              fix: { type: 'string' },
              severity: SEVERITY,
              owner: { type: 'string' },
            },
          },
        },
        metricsToInstrument: { type: 'array', items: { type: 'string' } },
        followUps: { type: 'array', items: { type: 'string' } },
      },
    },
  }
)

return report
