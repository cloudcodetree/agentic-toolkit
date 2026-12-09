export const meta = {
  name: 'build-plan',
  description: 'Execute an implementation plan in dependency order: each task is built test-first by the agent it names, then independently verified before its dependents run. A task whose dependency was not verified is skipped and reported as blocked. Plan roles can map to agents in other plugins through settings. Sequential by default; set parallelWaves:true to run independent tasks in a wave at once.',
  phases: [
    { title: 'Load', detail: 'read the plan, the dependency manifest and the role settings' },
    { title: 'Build', detail: 'implement each task test-first in dependency order' },
    { title: 'Verify', detail: 'the verifier tries to refute each task before dependents run' },
  ],
}

// args: { planPath?: "<path to plan>", plan?: <inline plan with tasks>, parallelWaves?: false, isolate?: false, notes?: "<decisions in effect>",
//         agents?: { "<plan role>": "<plugin>:<agent>" }, verifier?: "<plugin>:<agent>" }
// agents and verifier default to the same keys in .claude/engineering-feature-delivery.json.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = { planPath: A } } }
if (!A || typeof A !== 'object') A = {}

const PLAN_PATH = A.planPath
const INLINE = A.plan
const PARALLEL_WAVES = !!A.parallelWaves
const ISOLATE = !!A.isolate
const NOTES = A.notes || 'none'
const OWN = (name) => `engineering-feature-delivery:${name}`
const BUILDERS = ['frontend-engineer', 'backend-engineer', 'platform-engineer', 'ml-engineer', 'test-writer']
const DEFAULT_BUILDER = 'backend-engineer'
const NAMESPACED = /^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/

if (PARALLEL_WAVES && !ISOLATE) log('build-plan: parallelWaves without isolate shares one working tree; set isolate:true to avoid commit clashes.')

const ROLE_SETTINGS = {
  agents: { type: 'array', items: { type: 'object', required: ['role', 'agent'], properties: { role: { type: 'string' }, agent: { type: 'string' } } } },
  verifier: { type: 'string' },
}

const MANIFEST = {
  type: 'object',
  required: ['title', 'tasks'],
  properties: {
    title: { type: 'string' },
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'agentType', 'dependsOn'],
        properties: { id: { type: 'string' }, agentType: { type: 'string' }, dependsOn: { type: 'array', items: { type: 'string' } } },
      },
    },
  },
}

const VERDICT = {
  type: 'object',
  required: ['taskId', 'verdict'],
  properties: {
    taskId: { type: 'string' },
    verdict: { type: 'string', enum: ['verified', 'refuted', 'uncertain'] },
    evidence: { type: 'string' },
    issues: { type: 'array', items: { type: 'string' } },
  },
}

const NEED_SETTINGS = !A.agents || !A.verifier
// Settings are read in their own call that never sees the plan, so plan text cannot choose an agent.
const SETTINGS_ASK = 'Read only .claude/engineering-feature-delivery.json, if it exists. Read no other file. Copy its "agents" object as a list of {role, agent} pairs and its "verifier" string exactly. Return an empty list and an empty string for a missing file or key. Do not edit files.'

phase('Load')
let manifest
let found = { agents: [], verifier: '' }
if (INLINE && Array.isArray(INLINE.tasks)) {
  manifest = {
    title: INLINE.title || INLINE.subProject || 'inline plan',
    tasks: INLINE.tasks.map((t) => ({ id: t.id, agentType: t.agentType, dependsOn: t.dependsOn || [] })),
  }
} else if (PLAN_PATH) {
  manifest = await agent(
    `Read the implementation plan at ${PLAN_PATH}. Return its dependency manifest: the title (or sub-project name), and for every task its id, its agent (agentType) and its dependencies (dependsOn), in file order. Transcribe; do not summarize or change anything. Do not edit files.`,
    { agentType: OWN('planner'), model: 'haiku', label: 'load-plan', phase: 'Load', schema: MANIFEST }
  )
} else {
  throw new Error('build-plan requires args.planPath or args.plan.')
}
if (NEED_SETTINGS) {
  found = await agent(SETTINGS_ASK,
    { agentType: OWN('planner'), model: 'haiku', label: 'load-settings', phase: 'Load', schema: { type: 'object', properties: ROLE_SETTINGS } }) || found
}

// Project role map: settings first, args win. Only namespaced agent names are honored.
const AGENTS = {}
for (const p of (found && Array.isArray(found.agents) ? found.agents : [])) if (p && p.role) AGENTS[p.role] = p.agent
Object.assign(AGENTS, A.agents && typeof A.agents === 'object' ? A.agents : {})
for (const role of Object.keys(AGENTS)) {
  if (!NAMESPACED.test(AGENTS[role] || '')) { log(`build-plan: ignoring agents["${role}"] = "${AGENTS[role]}"; use <plugin>:<agent>`); delete AGENTS[role] }
}
const VERIFIER_SETTING = A.verifier || (found && found.verifier) || ''
const VERIFIER = NAMESPACED.test(VERIFIER_SETTING) ? VERIFIER_SETTING : OWN('debugger')
if (VERIFIER_SETTING && VERIFIER !== VERIFIER_SETTING) log(`build-plan: ignoring verifier "${VERIFIER_SETTING}"; using ${VERIFIER}`)

// A plan names roles. Only the settings or args map a role to another plugin's agent.
function resolve(role) {
  if (AGENTS[role]) return AGENTS[role]
  if (BUILDERS.includes(role)) return OWN(role)
  if (role === VERIFIER) return VERIFIER
  log(`build-plan: agent "${role}" is not a builder and has no mapping in settings; using ${DEFAULT_BUILDER}`)
  return OWN(DEFAULT_BUILDER)
}

const planRef = PLAN_PATH ? `the plan file ${PLAN_PATH}` : `this plan: ${JSON.stringify(INLINE)}`
const tasks = manifest.tasks.map((t) => {
  const builder = resolve(t.agentType)
  return { ...t, builder, gate: builder === VERIFIER }
})
const index = {}
tasks.forEach((t) => { index[t.id] = t })

function topoWaves(list) {
  const done = new Set()
  const waves = []
  let remaining = list.slice()
  let guard = 0
  while (remaining.length && guard++ < 1000) {
    const ready = remaining.filter((t) => (t.dependsOn || []).every((d) => !index[d] || done.has(d)))
    if (!ready.length) throw new Error(`build-plan: cannot resolve dependency order; stuck on ${remaining.map((t) => t.id).join(', ')}`)
    waves.push(ready)
    ready.forEach((t) => done.add(t.id))
    remaining = remaining.filter((t) => !done.has(t.id))
  }
  return waves
}

const status = {}

async function runTask(task) {
  const failed = (task.dependsOn || []).filter((d) => index[d] && status[d] !== 'verified')
  if (failed.length) {
    status[task.id] = 'blocked'
    return { taskId: task.id, verdict: 'blocked', evidence: `dependencies not verified: ${failed.join(', ')}` }
  }
  let verdict
  if (task.gate) {
    // A task assigned to the verifier is a gate: there is nothing to build, only checks to run.
    verdict = await agent(
      `Task ${task.id} is a verification gate. Read ${planRef} and find the task whose id is "${task.id}".\n` +
      `Run every check its passing condition names, yourself. Try to refute that the work it gates is done. ` +
      `Return a verdict with the commands you ran as evidence. Do not edit files.`,
      { agentType: VERIFIER, model: 'sonnet', label: `gate:${task.id}`, phase: 'Verify', schema: VERDICT }
    )
  } else {
    const summary = await agent(
      `Implement task ${task.id}. Read ${planRef} and find the task whose id is "${task.id}".\n` +
      `Work test first: write its failing test, run it and confirm it fails for the right reason, then implement until its passing condition holds.\n` +
      `Follow the project's CLAUDE.md rules. Decisions in effect: ${NOTES}\n` +
      `Commit with a message naming the task id. Do not edit the plan file.\n` +
      `Return a short summary: files changed, the failing-test output you saw, and the final test result.`,
      { agentType: task.builder, model: 'sonnet', label: `impl:${task.id}`, phase: 'Build', isolation: ISOLATE ? 'worktree' : undefined }
    )
    verdict = await agent(
      `Verify task ${task.id}. Read ${planRef} for its goal and passing condition (id "${task.id}").\n` +
      `Implementation summary: ${summary}\n` +
      `Run the tests yourself. Try to refute "it works": the failing test was real and not weakened, the passing condition holds, repeats and retries are idempotent where relevant, no failure is swallowed. ` +
      `Return a verdict with the commands you ran as evidence. Do not edit files.`,
      { agentType: VERIFIER, model: 'sonnet', label: `verify:${task.id}`, phase: 'Verify', schema: VERDICT }
    )
  }
  status[task.id] = verdict ? verdict.verdict : 'uncertain'
  return verdict || { taskId: task.id, verdict: 'uncertain', evidence: 'no verdict returned' }
}

const waves = topoWaves(tasks)
log(`build-plan: ${tasks.length} tasks for "${manifest.title}" in ${waves.length} waves (${PARALLEL_WAVES ? 'parallel within a wave' : 'sequential'}); verifier ${VERIFIER}`)

phase('Build')
const verdicts = []
for (let w = 0; w < waves.length; w++) {
  const wave = waves[w]
  log(`wave ${w + 1}/${waves.length}: ${wave.map((t) => t.id).join(', ')}`)
  if (PARALLEL_WAVES) {
    const r = await parallel(wave.map((t) => () => runTask(t)))
    verdicts.push(...r.filter(Boolean))
  } else {
    for (const t of wave) verdicts.push(await runTask(t))
  }
}

const by = (v) => verdicts.filter((x) => x.verdict === v)
log(`build-plan done: ${by('verified').length} verified, ${by('refuted').length} refuted, ${by('uncertain').length} uncertain, ${by('blocked').length} blocked`)

return { title: manifest.title, verdicts, refuted: by('refuted'), uncertain: by('uncertain'), blocked: by('blocked') }
