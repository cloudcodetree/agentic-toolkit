// Runs product-review against a fake workflow runtime: agent calls are recorded and answered by label.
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

async function run(args) {
  const calls = [];
  const logs = [];
  const agent = async (prompt, opts) => {
    calls.push({ prompt, ...opts });
    if (opts.label === 'synthesize') return { target: 't', verdict: 'pass', rationale: 'r', topFindings: [] };
    return { lens: opts.label, findings: [], verdict: 'pass' };
  };
  const parallel = (fns) => Promise.all(fns.map((f) => f()));
  await load('product-review')(args, agent, parallel, (m) => logs.push(m), () => {});
  const reviewers = calls.filter((c) => c.label.startsWith('review:')).map((c) => c.agentType);
  return { calls, logs, reviewers };
}

const DEFAULTS = ['product-designer', 'customer-success', 'growth-marketer', 'data-analyst', 'finance-controller']
  .map((a) => `business-startup-team:${a}`);

test('product-review runs the default seats', async () => {
  const { reviewers } = await run({ target: 'the home page' });
  assert.deepEqual(reviewers, DEFAULTS);
});

test('extraReviewers add to the defaults, reviewers replace them, bad entries are ignored', async () => {
  const extra = await run({
    extraReviewers: [
      { agent: 'architect-tools:architect', lens: 'architecture' },
      { agent: 'bad name', lens: 'x' },
      { agent: 'legal-advisor' },
    ],
    community: true,
  });
  assert.deepEqual(extra.reviewers, [...DEFAULTS, 'architect-tools:architect', 'business-startup-team:community-steward']);
  assert.equal(extra.logs.filter((l) => /ignoring an entry in extraReviewers/.test(l)).length, 2);

  const own = await run({ reviewers: [{ agent: 'growth-marketer', lens: 'copy only' }] });
  assert.deepEqual(own.reviewers, ['business-startup-team:growth-marketer']);
});
