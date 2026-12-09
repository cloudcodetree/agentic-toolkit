export const meta = {
  name: 'verify-change',
  description: 'Final acceptance gate for a change: run the structural checks (clean-checkout build, test suite, lint and types, generated-file drift, regression set) in parallel, then have the QA verifier judge each acceptance criterion against real command output before the change is called done.',
  phases: [
    { title: 'Checks', detail: 'run structural and test checks in parallel' },
    { title: 'Judge', detail: 'judge each acceptance criterion on the evidence' },
  ],
}

// args (all optional): { change: "<range, branch or PR; default working tree>", spec: "<path to plan, spec or issue>", acceptanceCriteria: ["..."] }
// args may arrive as an object or as a JSON string.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = {} } }
if (!A || typeof A !== 'object') A = {}
log(`verify-change args: keys=${Object.keys(A).join(',') || '(none)'}`)

const CHANGE = A.change || 'the working tree (git diff HEAD)'
const SPEC = A.spec || null
const CRITERIA = Array.isArray(A.acceptanceCriteria) && A.acceptanceCriteria.length ? A.acceptanceCriteria : null
if (!SPEC && !CRITERIA) {
  log('WARNING: no spec or acceptanceCriteria given. The judge will derive criteria from commit messages and the diff. Pass them if you meant a specific plan.')
}

const CHECKS = [
  { key: 'clean-checkout', ask: 'Export the committed tree with git archive HEAD (or a fresh clone) into a temp folder and run the build and the test command there. Report whether it passes using only committed files. Untracked files can make the working tree look green.' },
  { key: 'test-suite', ask: 'Run the full test suite the project defines. Report the commands, pass, fail and skip counts, and the first failing assertion if any.' },
  { key: 'lint-types', ask: 'Run the project\'s lint and type-check commands. Report each command and its error count.' },
  { key: 'generated-drift', ask: 'If the project generates code, schemas, clients or snapshots, regenerate them and report any diff against what is committed. Also run any schema or database drift check it defines. Flag hand-edited generated files.' },
  { key: 'regression-set', ask: 'If the project keeps a frozen golden set, snapshot suite or benchmark baseline that this change could affect, run it and report any drift in output or ranking.' },
]

const EVIDENCE = {
  type: 'object',
  required: ['key', 'applicable', 'passed', 'evidence'],
  properties: {
    key: { type: 'string' },
    applicable: { type: 'boolean', description: 'false when the project has nothing this check covers' },
    passed: { type: 'boolean' },
    evidence: { type: 'string', description: 'exact commands run and a summary of their output, or why the check does not apply' },
  },
}

phase('Checks')
const checkResults = await parallel(
  CHECKS.map((c) => () =>
    agent(
      `Change under verification: ${CHANGE}.\n${c.ask}\n` +
      `Find the commands in CLAUDE.md, the package manifest scripts, the task runner file or the CI config. ` +
      `Do not reason about whether it would pass. Run it. If the check does not apply to this project, set applicable to false and say why.`,
      { agentType: 'quality-code-review:qa-verifier', label: `check:${c.key}`, phase: 'Checks', model: 'sonnet', schema: EVIDENCE }
    )
  )
)

phase('Judge')
const verdict = await agent(
  `Final acceptance judgment for ${CHANGE}.\n` +
  (SPEC ? `Read ${SPEC} for the acceptance criteria.\n` : 'No spec was given. Derive the acceptance criteria from the commit messages, the pull request description if any, and the diff. List the criteria you derived.\n') +
  (CRITERIA ? `Also judge these criteria: ${JSON.stringify(CRITERIA)}\n` : '') +
  `Structural check evidence:\n${JSON.stringify(checkResults.filter(Boolean))}\n\n` +
  `Judge each criterion as met, not-met or uncertain, citing the evidence. Run more commands if a criterion needs them. ` +
  `Review the tests for the change as your definition says: would they fail if the change were reverted, do they cover the edges. ` +
  `The change is done only if every criterion is met on real command output, every applicable check passed, and you found no unsurfaced failure path. ` +
  `Default to not done when uncertain. Set verdict to fail when done is false because of a blocker.`,
  {
    agentType: 'quality-code-review:qa-verifier',
    label: 'judge',
    phase: 'Judge',
    model: 'opus',
    schema: {
      type: 'object',
      required: ['done', 'verdict', 'criteria'],
      properties: {
        done: { type: 'boolean' },
        verdict: { type: 'string', enum: ['pass', 'pass with fixes', 'fail'] },
        criteria: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              criterion: { type: 'string' },
              status: { type: 'string', enum: ['met', 'not-met', 'uncertain'] },
              evidence: { type: 'string' },
            },
          },
        },
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              severity: { type: 'string', enum: ['blocker', 'major', 'minor'] },
              location: { type: 'string' },
              issue: { type: 'string' },
              fix: { type: 'string' },
            },
          },
        },
        blockers: { type: 'array', items: { type: 'string' } },
      },
    },
  }
)

return verdict
