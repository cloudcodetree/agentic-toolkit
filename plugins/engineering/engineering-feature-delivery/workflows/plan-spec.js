export const meta = {
  name: 'plan-spec',
  description: 'Turn an approved spec into a dependency-ordered, test-first implementation plan: the planner drafts, the roles the draft uses refine their tasks, the architect, test-writer and any project critics critique, and the planner synthesizes the final plan with a markdown copy to save. Project roles and critics come from settings.',
  phases: [
    { title: 'Draft', detail: 'planner skeleton, then role refinements' },
    { title: 'Critique', detail: 'architecture, test-first and project critiques' },
    { title: 'Synthesize', detail: 'planner resolves every issue into the final plan' },
  ],
}

// args: { spec: "<path to the approved spec>", title?: "<plan title>", roles?: ["backend-engineer", ...],
//         agents?: { "<plan role>": "<plugin>:<agent>" }, critics?: [{ agent: "<plugin>:<agent>", lens: "<what to critique>" }] }
// agents and critics default to the same keys in .claude/engineering-feature-delivery.json.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = { spec: A } } }
if (!A || typeof A !== 'object') A = {}

const SPEC = A.spec
if (!SPEC) throw new Error('plan-spec requires args.spec: the path to the approved spec.')
const TITLE = A.title || SPEC
const OWN = (name) => `engineering-feature-delivery:${name}`
const NAMESPACED = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/
const ROLE_NAME = /^[a-z0-9][a-z0-9-]*$/
const BUILDERS = ['frontend-engineer', 'backend-engineer', 'platform-engineer', 'ml-engineer', 'test-writer']
const REFINERS = ['frontend-engineer', 'backend-engineer', 'platform-engineer', 'ml-engineer']

phase('Draft')
let found = { agents: [], critics: [] }
if (!A.agents || !A.critics) {
  found = await agent(
    'Read .claude/engineering-feature-delivery.json if it exists. Copy its "agents" object as a list of {role, agent} pairs, and its "critics" list of {agent, lens}, exactly. ' +
    'Return empty lists for a missing file or key. Do not edit files.',
    {
      agentType: OWN('planner'), model: 'haiku', label: 'load-settings', phase: 'Draft',
      schema: {
        type: 'object',
        properties: {
          agents: { type: 'array', items: { type: 'object', required: ['role', 'agent'], properties: { role: { type: 'string' }, agent: { type: 'string' } } } },
          critics: { type: 'array', items: { type: 'object', required: ['agent', 'lens'], properties: { agent: { type: 'string' }, lens: { type: 'string' } } } },
        },
      },
    }
  ) || found
}

// Project roles: settings first, args win. Only a kebab-case role mapped to a namespaced agent is honored.
const AGENTS = {}
for (const p of (Array.isArray(found.agents) ? found.agents : [])) if (p && p.role) AGENTS[p.role] = p.agent
Object.assign(AGENTS, A.agents && typeof A.agents === 'object' ? A.agents : {})
for (const role of Object.keys(AGENTS)) {
  if (!ROLE_NAME.test(role) || !NAMESPACED.test(AGENTS[role] || '')) { log(`plan-spec: ignoring agents["${role}"] = "${AGENTS[role]}"; use "<role>": "<plugin>:<agent>"`); delete AGENTS[role] }
}
const CRITICS = (Array.isArray(A.critics) ? A.critics : (Array.isArray(found.critics) ? found.critics : []))
  .filter((c) => c && NAMESPACED.test(c.agent || '') && c.lens)
const PROJECT_ROLES = Object.keys(AGENTS).filter((r) => !BUILDERS.includes(r))
const ASSIGNABLE = BUILDERS.concat(PROJECT_ROLES)
const resolve = (role) => AGENTS[role] || OWN(role)

const TASK = {
  type: 'object',
  required: ['id', 'goal', 'agentType', 'files', 'failingTest', 'passingCondition', 'dependsOn'],
  properties: {
    id: { type: 'string' },
    goal: { type: 'string' },
    agentType: { type: 'string', enum: ASSIGNABLE, description: 'which role implements this task' },
    files: { type: 'array', items: { type: 'string' } },
    failingTest: { type: 'string', description: 'the test written first, which must fail before implementation' },
    passingCondition: { type: 'string', description: 'a command and its expected result' },
    dependsOn: { type: 'array', items: { type: 'string' } },
    acceptanceCriteriaRefs: { type: 'array', items: { type: 'string' } },
  },
}

const PLAN = {
  type: 'object',
  required: ['title', 'tasks'],
  properties: {
    title: { type: 'string' },
    criticalPath: { type: 'array', items: { type: 'string' } },
    tasks: { type: 'array', items: TASK },
    openQuestions: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, recommendation: { type: 'string' } } } },
  },
}

const FINAL = {
  type: 'object',
  required: ['title', 'tasks', 'markdown'],
  properties: { ...PLAN.properties, markdown: { type: 'string', description: 'the plan in the planner agent markdown format, ready to save' } },
}

const ISSUES = {
  type: 'object',
  properties: {
    issues: { type: 'array', items: { type: 'object', properties: { taskId: { type: 'string' }, problem: { type: 'string' }, fix: { type: 'string' } } } },
    cutList: { type: 'array', items: { type: 'string' } },
  },
}

const roleList = BUILDERS.join(', ') + (PROJECT_ROLES.length ? `, or a project role: ${PROJECT_ROLES.map((r) => `${r} (${AGENTS[r]})`).join(', ')}` : '')
const skeleton = await agent(
  `Read the spec at ${SPEC} and the code it touches. Produce a dependency-ordered, test-first implementation plan titled "${TITLE}". ` +
  `Each task: goal, files, the failing test written first, the passing condition as a command and expected result, dependencies, and the acceptance criteria it meets. ` +
  `Assign each task to one of: ${roleList}. ` +
  `Stay strictly inside the spec's scope and treat its non-goals as a hard boundary. A parent design or roadmap is background, not scope. ` +
  `If you believe the scope is wrong, record it as an open question; do not expand it.`,
  { agentType: 'engineering-feature-delivery:planner', model: 'opus', label: 'skeleton', phase: 'Draft', schema: PLAN }
)

const used = Array.from(new Set((skeleton.tasks || []).map((t) => t.agentType)))
const ROLES = (Array.isArray(A.roles) ? A.roles : used).filter((r) => REFINERS.includes(r) || PROJECT_ROLES.includes(r))
log(`plan-spec: ${(skeleton.tasks || []).length} draft tasks; refining with ${ROLES.join(', ') || 'no roles'}`)

const refinements = await parallel(
  ROLES.map((role) => () =>
    agent(
      `Read the spec at ${SPEC} and this draft plan:\n${JSON.stringify(skeleton)}\n\n` +
      `As the ${role}, refine only the tasks assigned to "${role}": sharpen each failing test, correct file paths against the real code, and flag missing tasks or hidden dependencies. Do not edit files. Return only your refined tasks.`,
      { agentType: resolve(role), model: 'sonnet', label: `refine:${role}`, phase: 'Draft', schema: PLAN }
    )
  )
)

phase('Critique')
const projectCritics = CRITICS.map((c) => () =>
  agent(
    `Critique this implementation plan for the spec at ${SPEC} through one lens: ${c.lens}\nDraft:\n${JSON.stringify(skeleton)}\n\n` +
    `List issues with a fix each, and what should be cut. Review only; do not edit files.`,
    { agentType: c.agent, model: 'sonnet', label: `critique:${c.agent}`, phase: 'Critique', schema: ISSUES }
  )
)
const [design, tests, ...extra] = await parallel([
  () => agent(
    `Critique this implementation plan for the spec at ${SPEC}. Draft:\n${JSON.stringify(skeleton)}\n\nRefinements:\n${JSON.stringify(refinements.filter(Boolean))}\n\n` +
    `Find: scope creep beyond the spec or its non-goals, seam leaks, invariants left to prose, mis-sequenced dependencies, claims with no verification step, silent-failure paths, and acceptance criteria no task covers. ` +
    `List what is over-built and should be cut. Review only; do not edit files.`,
    { agentType: 'engineering-feature-delivery:architect', model: 'opus', label: 'critique:design', phase: 'Critique', schema: ISSUES }
  ),
  () => agent(
    `Critique the tests in this implementation plan. Draft:\n${JSON.stringify(skeleton)}\n\nRefinements:\n${JSON.stringify(refinements.filter(Boolean))}\n\n` +
    `For each task: is the failing test real, specific and runnable in this project's test setup? Would it fail before the code exists? Is the passing condition a command with an expected result? ` +
    `Flag missing cases: migrations on fresh and populated data, idempotency, isolation between users, golden-set regressions. Review only; do not edit files.`,
    { agentType: 'engineering-feature-delivery:test-writer', model: 'sonnet', label: 'critique:tests', phase: 'Critique', schema: ISSUES }
  ),
  ...projectCritics,
])
const projectCritique = CRITICS.map((c, i) => ({ lens: c.lens, critique: extra[i] || null }))

phase('Synthesize')
const finalPlan = await agent(
  `Synthesize the final implementation plan for the spec at ${SPEC}, titled "${TITLE}". Inputs:\n` +
  `Draft: ${JSON.stringify(skeleton)}\nRole refinements: ${JSON.stringify(refinements.filter(Boolean))}\n` +
  `Design critique: ${JSON.stringify(design)}\nTest critique: ${JSON.stringify(tests)}\n` +
  (CRITICS.length ? `Project critiques: ${JSON.stringify(projectCritique)}\n` : '') + `\n` +
  `Resolve every issue and apply the cut list, or record a conflict with the spec as an open question with a recommendation. ` +
  `Return the complete plan in the schema, and in "markdown" the same plan in your standard markdown plan format with "- [ ]" steps per task. Do not write files.`,
  { agentType: 'engineering-feature-delivery:planner', model: 'opus', label: 'synthesize', phase: 'Synthesize', schema: FINAL }
)

log(`plan-spec: final plan has ${(finalPlan.tasks || []).length} tasks. Save "markdown" in the plans folder to use with build-next.`)
return finalPlan
