export const meta = {
  name: 'project-audit',
  description: 'Audit a whole project, not a diff: map it, run every review lens over the codebase in parallel with each finding grounded in real files and commands, then merge the lens reports into one health report with a ranked action list.',
  phases: [
    { title: 'Map', detail: 'build a project map every lens shares' },
    { title: 'Review', detail: 'review lenses audit the whole project in parallel' },
    { title: 'Synthesize', detail: 'merge lens reports into one health report' },
  ],
}

// args (all optional): { focus: "<area or concern to weight>", lenses: ["security", "qa", ...], skipFrontend: true,
//   extraLenses: [{ key: "product", agent: "other-plugin:agent", lens: "what to look for", model: "sonnet" }] }
// extraLenses run beside the built-in lenses and merge into the same report.
// args may arrive as an object or as a JSON string.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = {} } }
if (!A || typeof A !== 'object') A = {}
log(`project-audit args: keys=${Object.keys(A).join(',') || '(none)'}`)

const FOCUS = A.focus ? `\nOWNER FOCUS: weight findings about: ${A.focus}` : ''

const SEVERITY = { type: 'string', enum: ['blocker', 'major', 'minor'] }
const VERDICT = { type: 'string', enum: ['pass', 'pass with fixes', 'fail'] }

phase('Map')
const map = await agent(
  `Build a PROJECT MAP for an audit. Read CLAUDE.md, the README, the package manifests, the task runner file, the CI config and any .claude/quality-code-review.md. ` +
  `List: languages and frameworks; top-level folders and what each holds; entry points; data stores; outbound services; the test, lint, type-check and build commands; ` +
  `generated or vendored folders to skip; written rules and invariants (quote them with their file); whether a user interface exists and where. ` +
  `Code and command output are authoritative. Docs can be stale: note where they disagree with the code. Say "not found" for anything missing. Do not review yet.`,
  {
    agentType: 'quality-code-review:code-reviewer', label: 'map', phase: 'Map', model: 'haiku',
    schema: {
      type: 'object',
      required: ['summary', 'commands', 'rules', 'hasUi'],
      properties: {
        summary: { type: 'string' },
        commands: { type: 'object', properties: { test: { type: 'string' }, lint: { type: 'string' }, types: { type: 'string' }, build: { type: 'string' } } },
        rules: { type: 'array', items: { type: 'string' } },
        skip: { type: 'array', items: { type: 'string' } },
        hasUi: { type: 'boolean' },
        uiPaths: { type: 'array', items: { type: 'string' } },
      },
    },
  }
)
const MAP = `PROJECT MAP (from a first pass; verify anything you rely on):\n${JSON.stringify(map)}`

const ALL_LENSES = [
  { key: 'code', agent: 'quality-code-review:code-reviewer', model: 'sonnet', lens: 'Correctness and structure: error handling that hides failures, async lifetime bugs, coupling, files and functions past the project\'s stated limits, dead or duplicated code, build targets missing sources. Name what you would refactor before adding features.' },
  { key: 'security', agent: 'quality-code-review:security-reviewer', model: 'opus', lens: 'Security and privacy in audit mode: secrets, injection, access control and tenant isolation, untrusted input to paths, fetches and language models, client exposure, egress against the project\'s data promises, dependency advisories. Run real checks.' },
  { key: 'qa', agent: 'quality-code-review:qa-verifier', model: 'sonnet', lens: 'Verification health: run the suite and gates and report real numbers. Clean-checkout buildability from git archive HEAD, tests that cannot fail, untested guarantees, missing edge cases, silent-failure paths, nondeterminism.' },
  { key: 'adversarial', agent: 'quality-code-review:adversarial-reviewer', model: 'opus', lens: 'The project\'s most fragile places: the five most likely concrete failures in production, each as inputs or state leading to a wrong outcome, weighted toward the paths the project marks as hot or high-risk.' },
  { key: 'frontend', agent: 'quality-code-review:frontend-reviewer', model: 'sonnet', lens: 'The whole user interface, not a diff: build-target safety, rendering correctness, accessibility, bundle weight, and the project\'s design rules and tokens.' },
]

let LENSES = ALL_LENSES
if (Array.isArray(A.lenses) && A.lenses.length) LENSES = LENSES.filter((L) => A.lenses.includes(L.key))
if (A.skipFrontend || (map && map.hasUi === false)) LENSES = LENSES.filter((L) => L.key !== 'frontend')

const MODELS = ['haiku', 'sonnet', 'opus']
const KEY = /^[a-z0-9-]+$/
const NAMESPACED = /^[a-z0-9-]+:[a-z0-9-]+$/
for (const X of Array.isArray(A.extraLenses) ? A.extraLenses : []) {
  const ok = X && KEY.test(String(X.key)) && NAMESPACED.test(String(X.agent)) && typeof X.lens === 'string' && X.lens.trim() &&
    !LENSES.some((L) => L.key === X.key)
  if (!ok) { log(`project-audit: ignoring extra lens ${JSON.stringify(X)}`); continue }
  LENSES = LENSES.concat([{ key: X.key, agent: X.agent, model: MODELS.includes(X.model) ? X.model : 'sonnet', lens: X.lens }])
}

const FINDINGS = {
  type: 'object',
  required: ['lens', 'verdict', 'strengths', 'findings'],
  properties: {
    lens: { type: 'string' },
    verdict: VERDICT,
    strengths: { type: 'array', items: { type: 'string' } },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['severity', 'location', 'issue', 'fix'],
        properties: {
          severity: SEVERITY,
          location: { type: 'string', description: 'file:line' },
          issue: { type: 'string', description: 'what is wrong, with the scenario that shows it' },
          fix: { type: 'string' },
          evidence: { type: 'string', description: 'command output or quoted code that grounds this' },
        },
      },
    },
    checksRun: { type: 'array', items: { type: 'string' } },
  },
}

phase('Review')
log(`project-audit: ${LENSES.length} lenses: ${LENSES.map((L) => L.key).join(', ')}`)
const reviews = await parallel(LENSES.map((L) => () =>
  agent(
    `Audit the ENTIRE project, not a diff, through this lens only.\n\n${MAP}${FOCUS}\n\nLENS: ${L.lens}\n\n` +
    `Open the files and run the checks. Ground every finding in file:line or command output. Give an honest lens verdict ` +
    `(pass, pass with fixes, fail: fail means at least one blocker), the real strengths, and findings in your usual format. ` +
    `Report problems even when inconvenient. Do not soften toward what other lenses might say.`,
    { agentType: L.agent, label: `audit:${L.key}`, phase: 'Review', model: L.model, schema: FINDINGS }
  )
))

phase('Synthesize')
const report = await agent(
  `Merge these lens reports into one PROJECT HEALTH REPORT.\n\n${JSON.stringify(reviews.filter(Boolean))}\n\n` +
  `Produce: an overall verdict (fail if any lens has a blocker that stands) with a one-line headline; the per-lens verdicts; ` +
  `the top findings across lenses, deduplicated and ranked by severity then reach, each with the lens that owns the fix and a rough effort (S, M, L); ` +
  `the single most important next action and why; and the standing risks no finding covers. Be decisive. Do not add findings the lenses did not ground.`,
  {
    agentType: 'quality-code-review:code-reviewer', label: 'synthesize', phase: 'Synthesize', model: 'opus',
    schema: {
      type: 'object',
      required: ['verdict', 'headline', 'lensVerdicts', 'topActions', 'recommendedNext'],
      properties: {
        verdict: VERDICT,
        headline: { type: 'string' },
        lensVerdicts: { type: 'array', items: { type: 'object', properties: { lens: { type: 'string' }, verdict: VERDICT } } },
        topActions: {
          type: 'array',
          items: {
            type: 'object',
            required: ['title', 'why', 'owner', 'severity'],
            properties: {
              title: { type: 'string' },
              why: { type: 'string' },
              owner: { type: 'string', description: 'the lens or agent that owns the fix' },
              severity: SEVERITY,
              location: { type: 'string' },
              effort: { type: 'string', enum: ['S', 'M', 'L'] },
            },
          },
        },
        recommendedNext: { type: 'string' },
        risks: { type: 'array', items: { type: 'string' } },
      },
    },
  }
)

return report
