import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { claudeArgs, checkpointsOf, DEFAULT_RULES, inputText, judge, promptFor, readVerdicts, trusted } from '../bin/lib/judge.mjs';
import { loadConfig } from '../bin/lib/config.mjs';
import { fakeClaude, runBin, tempDir, writeTree } from './helpers.mjs';

const reply = verdicts => JSON.stringify({ structured_output: { verdicts }, usage: { output_tokens: 3 } });
const v = (id, verdict = 'pass', why = 'fine') => ({ id, verdict, why });

test('readVerdicts takes structured_output, else the result text', () => {
  const ok = readVerdicts(reply([v('c02'), v('c04', 'doubt', ' gone ')]), ['c02', 'c04']);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.verdicts[1], { id: 'c04', verdict: 'doubt', why: 'gone', rule: '' });
  assert.deepEqual(ok.usage, { output_tokens: 3 });
  const fromResult = readVerdicts(JSON.stringify({ result: JSON.stringify({ verdicts: [{ ...v('c02'), rule: 'divider' }] }) }), ['c02']);
  assert.equal(fromResult.verdicts[0].rule, 'divider');
});

test('readVerdicts refuses every malformed reply', () => {
  const ids = ['c02', 'c04'];
  assert.match(readVerdicts('not json', ids).why, /not JSON/);
  assert.match(readVerdicts(JSON.stringify({ result: 'plain words' }), ids).why, /no verdicts/);
  assert.match(readVerdicts(reply([v('c02')]), ids).why, /1 checkpoints without a verdict/);
  assert.match(readVerdicts(reply([v('c02'), v('c04'), v('c09')]), ids).why, /unexpected or repeated id c09/);
  assert.match(readVerdicts(reply([v('c02'), v('c02')]), ids).why, /unexpected or repeated id c02/);
  assert.match(readVerdicts(reply([v('c02', 'maybe'), v('c04')]), ids).why, /verdict maybe/);
  assert.match(readVerdicts(reply([v('c02', 'pass', '  '), v('c04')]), ids).why, /no reason/);
  assert.equal(readVerdicts(reply([v('c02', 'pass', 'x'.repeat(400)), v('c04')]), ids).verdicts[0].why.length, 300);
});

test('trusted only when every canary check is a doubt', () => {
  assert.equal(trusted([{ verdict: 'doubt' }, { verdict: 'doubt' }]), true);
  assert.equal(trusted([{ verdict: 'doubt' }, { verdict: 'pass' }]), false);
  assert.equal(trusted([]), false);
});

const result = {
  checks: [{ id: 'c03', index: 3, sentence: 'The list shows one note', screenshot: 'check-03.png', before: 'tap Add' }],
  steps: [{ index: 3, consoleErrors: ['a', 'b'] }],
};

test('the judge input names each checkpoint, its step before and its console errors', () => {
  const text = inputText(checkpointsOf(result));
  assert.match(text, /^## c03\nScreenshot: check-03.png\nShould show: The list shows one note\nStep before it: tap Add\nConsole errors in that step: a \| b\n$/);
  assert.match(inputText([{ id: 'c01', screenshot: 's', sentence: 'x', before: '', console: [] }]), /\(the page opened\)[\s\S]*none/);
});

test('judge asks at most twice, then records why it could not judge', async () => {
  const dir = tempDir();
  let asked = 0;
  const bad = await judge(result, dir, async () => { asked++; return 'nonsense'; });
  assert.equal(asked, 2);
  assert.deepEqual(bad, { judged: false, why: 'the reply is not JSON' });
  assert.ok(existsSync(join(dir, 'judge-input.md')));
  let second = 0;
  const good = await judge(result, dir, async () => (second++ ? reply([v('c03')]) : ''));
  assert.equal(good.judged, true);
  assert.deepEqual(await judge({ checks: [], steps: [] }, dir, () => { throw new Error('not called'); }), { judged: true, verdicts: [] });
});

test('the call stays read-only, confined, schema-bound and unsaved, with the prompt last', () => {
  const args = claudeArgs({ model: 'haiku', schema: '{}', prompt: 'PROMPT' });
  for (const flag of ['-p', '--restricted', '--strict-mcp-config', '--no-session-persistence']) assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 2), ['--tools', 'Read']);
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
  assert.equal(args.at(-1), 'PROMPT');
});

test('the prompt carries the app name and the project house rules, or the defaults', () => {
  const root = writeTree(tempDir(), { 'package.json': '{}', '.claude/quality-e2e-testing.json': { appName: 'Shop Front' } });
  const fallback = promptFor(loadConfig(root, {}));
  assert.match(fallback, /screenshots of Shop Front/);
  assert.ok(fallback.includes(DEFAULT_RULES));
  writeTree(root, { 'e2e/judge-rules.md': '- Prices show two decimals, even $0.00.\n' });
  const own = promptFor(loadConfig(root, {}));
  assert.ok(own.includes('- Prices show two decimals, even $0.00.'));
  assert.match(own, /Give exactly one verdict for every checkpoint id in judge-input.md, and no others.\n$/);
});

test('e2e-judge writes verdicts.json beside each result through the command line', () => {
  const root = writeTree(tempDir(), {
    'package.json': '{}',
    'e2e/out/run/save/phone/result.json': { scenario: 'save', size: 'phone', ...result },
    'e2e/out/run/judge-canary/phone/result.json': { scenario: 'judge-canary', size: 'phone', canary: true, steps: [],
      checks: [{ id: 'c01', index: 1, sentence: 'A banner reading TEST CANARY', screenshot: 'check-01.png', before: '' }] },
  });
  const claude = fakeClaude(root);
  const run = runBin('e2e-judge', [], { cwd: root, env: { E2E_CLAUDE: claude, E2E_JUDGE_MODEL: 'haiku' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /judge: save @phone: pass/);
  assert.match(run.stdout, /judge: judge-canary @phone: doubt/);
  const verdicts = JSON.parse(readFileSync(join(root, 'e2e/out/run/save/phone/verdicts.json'), 'utf8'));
  assert.equal(verdicts.judged, true);
  const args = JSON.parse(readFileSync(join(root, 'fake-claude.log'), 'utf8').split('\n')[0]);
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
  const none = runBin('e2e-judge', ['nowhere'], { cwd: root });
  assert.equal(none.status, 1);
  assert.match(none.stdout, /no result.json under nowhere/);
});
