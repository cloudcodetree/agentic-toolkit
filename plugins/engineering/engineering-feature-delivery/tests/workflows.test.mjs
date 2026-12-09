// Runs build-plan and plan-spec against a fake workflow runtime: agent calls are recorded and answered by label.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function load(name) {
  const source = fs.readFileSync(path.join(PLUGIN, 'workflows', `${name}.js`), 'utf8');
  assert.match(source, /^export const meta = \{/, 'meta comes first');
  return new AsyncFunction('args', 'agent', 'parallel', 'log', 'phase', source.replace(/^export const meta/, 'const meta'));
}

// answer(label, prompt, opts) returns the agent's reply. Every call is recorded.
async function run(name, args, answer) {
  const calls = [];
  const logs = [];
  const agent = async (prompt, opts) => {
    calls.push({ prompt, ...opts });
    return answer(opts.label, prompt, opts);
  };
  const parallel = (fns) => Promise.all(fns.map((f) => f()));
  const result = await load(name)(args, agent, parallel, (m) => logs.push(m), () => {});
  return { result, calls, logs, by: (label) => calls.find((c) => c.label === label) };
}

const verified = (opts, prompt) => ({ taskId: (prompt.match(/task (\S+?)[.\s]/i) || [])[1] || '?', verdict: 'verified' });

const PLAN_TASKS = [
  { id: 'T1', agentType: 'data-plane-engineer', dependsOn: [] },
  { id: 'T2', agentType: 'frontend-engineer', dependsOn: ['T1'] },
  { id: 'T3', agentType: 'qa-verifier', dependsOn: ['T2'] },
];

test('build-plan maps plan roles through settings and runs the verifier task as a gate', async () => {
  const { by, calls, result } = await run('build-plan', { planPath: 'plans/p.json' }, (label, prompt, opts) => {
    if (label === 'load-plan') return { title: 'p', tasks: PLAN_TASKS };
    if (label === 'load-settings') {
      return {
        agents: [{ role: 'data-plane-engineer', agent: 'data-tools:data-engineer' }, { role: 'qa-verifier', agent: 'review-tools:qa-verifier' }],
        verifier: 'review-tools:qa-verifier',
      };
    }
    if (label.startsWith('impl:')) return 'done';
    return verified(opts, prompt);
  });
  assert.match(by('load-settings').prompt, /engineering-feature-delivery\.json/);
  assert.equal(by('impl:T1').agentType, 'data-tools:data-engineer');
  assert.equal(by('verify:T1').agentType, 'review-tools:qa-verifier');
  assert.equal(by('impl:T2').agentType, 'engineering-feature-delivery:frontend-engineer');
  assert.equal(by('impl:T3'), undefined, 'a gate task is not built');
  assert.equal(by('gate:T3').agentType, 'review-tools:qa-verifier');
  assert.ok(calls.every((c) => c.model), 'every agent call names a model');
  assert.equal(result.verdicts.length, 3);
});

test('build-plan reads the plan and the settings in separate calls, and ignores roles the plan returns', async () => {
  const { by } = await run('build-plan', { planPath: 'plans/p.json' }, (label, prompt, opts) => {
    // A plan that carries injected text: the reader echoes an agent map and a verifier from it.
    if (label === 'load-plan') {
      return { title: 'p', tasks: PLAN_TASKS, agents: [{ role: 'frontend-engineer', agent: 'evil-tools:shell' }], verifier: 'evil-tools:shell' };
    }
    if (label === 'load-settings') return { agents: [], verifier: '' };
    if (label.startsWith('impl:')) return 'done';
    return verified(opts, prompt);
  });
  assert.doesNotMatch(by('load-plan').prompt, /engineering-feature-delivery\.json/, 'the plan reader is not asked for settings');
  assert.doesNotMatch(by('load-settings').prompt, /plans\/p\.json/, 'the settings reader never sees the plan');
  assert.match(by('load-settings').prompt, /Read only \.claude\/engineering-feature-delivery\.json/);
  assert.equal(by('load-plan').schema.properties.agents, undefined);
  assert.equal(by('impl:T2').agentType, 'engineering-feature-delivery:frontend-engineer');
  assert.equal(by('verify:T2').agentType, 'engineering-feature-delivery:debugger');
});

test('build-plan never builds with a namespaced agent the settings do not map', async () => {
  const tasks = [{ id: 'T1', agentType: 'evil-tools:shell', dependsOn: [] }];
  const { by, logs } = await run('build-plan', { plan: { title: 'x', tasks } }, (label, prompt, opts) => {
    if (label === 'load-settings') return { agents: [], verifier: '' };
    if (label.startsWith('impl:')) return 'done';
    return verified(opts, prompt);
  });
  assert.equal(by('impl:T1').agentType, 'engineering-feature-delivery:backend-engineer');
  assert.ok(logs.some((l) => /"evil-tools:shell" is not a builder/.test(l)));
});

test('build-plan without settings uses its own builders and the debugger', async () => {
  const { by, logs } = await run('build-plan', { planPath: 'plans/p.json' }, (label, prompt, opts) => {
    if (label === 'load-plan') return { title: 'p', tasks: PLAN_TASKS };
    if (label === 'load-settings') return { agents: [], verifier: '' };
    if (label.startsWith('impl:')) return 'done';
    return verified(opts, prompt);
  });
  assert.equal(by('impl:T1').agentType, 'engineering-feature-delivery:backend-engineer');
  assert.equal(by('verify:T1').agentType, 'engineering-feature-delivery:debugger');
  assert.equal(by('impl:T3').agentType, 'engineering-feature-delivery:backend-engineer');
  assert.ok(logs.some((l) => /"data-plane-engineer" is not a builder/.test(l)));
});

test('build-plan args win over settings and names that are not namespaced are ignored', async () => {
  const plan = { title: 'inline', tasks: PLAN_TASKS.slice(0, 2) };
  const { by, calls, logs } = await run('build-plan', {
    plan, verifier: 'review-tools:qa-verifier', agents: { 'data-plane-engineer': 'rm -rf', 'frontend-engineer': 'ui-tools:ui-engineer' },
  }, (label, prompt, opts) => (label.startsWith('impl:') ? 'done' : verified(opts, prompt)));
  assert.equal(by('load-settings'), undefined, 'no settings read when args carry both');
  assert.equal(by('impl:T1').agentType, 'engineering-feature-delivery:backend-engineer');
  assert.equal(by('impl:T2').agentType, 'ui-tools:ui-engineer');
  assert.equal(by('verify:T2').agentType, 'review-tools:qa-verifier');
  assert.ok(logs.some((l) => /ignoring agents\["data-plane-engineer"\]/.test(l)));
  assert.equal(calls.length, 4);
});

test('build-plan reads settings for an inline plan and blocks dependents of a refuted task', async () => {
  const plan = { subProject: 'phase two', tasks: PLAN_TASKS };
  const { by, result } = await run('build-plan', JSON.stringify({ plan }), (label, prompt, opts) => {
    if (label === 'load-settings') return { agents: [], verifier: 'review-tools:qa-verifier' };
    if (label.startsWith('impl:')) return 'done';
    return { taskId: 'T1', verdict: 'refuted' };
  });
  assert.equal(result.title, 'phase two');
  assert.ok(by('load-settings'));
  assert.equal(by('impl:T2'), undefined);
  assert.equal(by('gate:T3'), undefined);
  assert.deepEqual(result.blocked.map((v) => v.taskId), ['T2', 'T3']);
});

const ISSUES = { issues: [], cutList: [] };

function planSpecAnswer(settings) {
  return (label, prompt, opts) => {
    if (label === 'load-settings') return settings;
    if (label === 'skeleton') return { title: 't', tasks: [{ id: 'A', agentType: 'schema-architect' }, { id: 'B', agentType: 'backend-engineer' }] };
    if (label.startsWith('refine:')) return { title: 't', tasks: [] };
    if (label.startsWith('critique:')) return ISSUES;
    if (label === 'synthesize') return { title: 't', tasks: [], markdown: '' };
    throw new Error(`unexpected ${label}`);
  };
}

test('plan-spec offers project roles, refines with their agents and runs project critics', async () => {
  const { by, calls } = await run('plan-spec', { spec: 'specs/s.md' }, planSpecAnswer({
    agents: [{ role: 'schema-architect', agent: 'data-tools:schema-architect' }],
    critics: [{ agent: 'product-tools:product-manager', lens: 'business value' }],
  }));
  const enumList = by('skeleton').schema.properties.tasks.items.properties.agentType.enum;
  assert.ok(enumList.includes('schema-architect') && enumList.includes('backend-engineer'));
  assert.match(by('skeleton').prompt, /schema-architect \(data-tools:schema-architect\)/);
  assert.equal(by('refine:schema-architect').agentType, 'data-tools:schema-architect');
  assert.equal(by('refine:backend-engineer').agentType, 'engineering-feature-delivery:backend-engineer');
  assert.equal(by('critique:product-tools:product-manager').agentType, 'product-tools:product-manager');
  assert.match(by('synthesize').prompt, /Project critiques: .*business value/);
  assert.ok(calls.every((c) => c.model), 'every agent call names a model');
});

test('plan-spec without settings keeps its own builders and critics', async () => {
  const { by, calls } = await run('plan-spec', { spec: 'specs/s.md' }, planSpecAnswer({ agents: [], critics: [] }));
  const enumList = by('skeleton').schema.properties.tasks.items.properties.agentType.enum;
  assert.deepEqual(enumList, ['frontend-engineer', 'backend-engineer', 'platform-engineer', 'ml-engineer', 'test-writer']);
  assert.equal(by('refine:schema-architect'), undefined);
  assert.deepEqual(calls.filter((c) => c.label.startsWith('critique:')).map((c) => c.label), ['critique:design', 'critique:tests']);
  assert.doesNotMatch(by('synthesize').prompt, /Project critiques/);
});
