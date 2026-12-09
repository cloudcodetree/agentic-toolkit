// Runs project-audit against a fake workflow runtime: agent calls are recorded and answered by label.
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

const auditAnswer = (hasUi) => (label) => {
  if (label === 'map') return { summary: 's', commands: {}, rules: [], hasUi };
  if (label.startsWith('audit:')) return { lens: label, verdict: 'pass', strengths: [], findings: [] };
  return { verdict: 'pass', headline: 'h', lensVerdicts: [], topActions: [], recommendedNext: 'n' };
};

test('project-audit runs every built-in lens and drops frontend when there is no UI', async () => {
  const { calls } = await run('project-audit', {}, auditAnswer(false));
  const lenses = calls.filter((c) => c.label.startsWith('audit:')).map((c) => c.label);
  assert.deepEqual(lenses, ['audit:code', 'audit:security', 'audit:qa', 'audit:adversarial']);
});

test('project-audit adds extra lenses from args and merges them into the report', async () => {
  const { by, logs } = await run('project-audit', JSON.stringify({
    extraLenses: [
      { key: 'product', agent: 'product-tools:product-manager', lens: 'fit to the user', model: 'opus' },
      { key: 'compliance', agent: 'legal-tools:privacy-reviewer', lens: 'data rules' },
      { key: 'bad', agent: 'not-namespaced', lens: 'x' },
      { key: 'code', agent: 'other:code', lens: 'duplicate key' },
      { key: 'shell', agent: 'a:b; rm -rf', lens: 'x' },
    ],
  }), auditAnswer(true));
  assert.equal(by('audit:product').agentType, 'product-tools:product-manager');
  assert.equal(by('audit:product').model, 'opus');
  assert.equal(by('audit:compliance').model, 'sonnet', 'an unknown or missing model falls back to sonnet');
  assert.match(by('audit:product').prompt, /LENS: fit to the user/);
  assert.equal(by('audit:frontend').agentType, 'quality-code-review:frontend-reviewer');
  assert.equal(by('audit:bad'), undefined);
  assert.equal(by('audit:shell'), undefined);
  assert.equal(logs.filter((l) => /ignoring extra lens/.test(l)).length, 3);
  assert.match(by('synthesize').prompt, /audit:product/);
});
