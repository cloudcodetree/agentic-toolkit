import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appBehind, behindWanted } from '../bin/lib/behind.mjs';
import { main as fileIssues, marker, plan, signatureIn } from '../bin/lib/issues.mjs';
import { INSTALL_HINT, loadChromium } from '../bin/lib/playwright.mjs';
import { tempDir, writeTree } from './helpers.mjs';

const finding = (signature, kind = 'step-failed') => {
  const [scenario, size, step] = signature.split('/');
  return { signature, kind, scenario, size, step: Number(step), detail: 'no visible match' };
};
const issue = (number, sig, comments = []) => ({ number, body: `${marker(sig)}\nbody`, comments: comments.map(body => ({ body })) });

test('issues: a new signature files, a repeat is quiet, a return after passing comments', () => {
  const sig = 'save/phone/2/step-failed';
  assert.equal(signatureIn(marker(sig)), sig);
  const created = plan([finding(sig), finding(sig)], [], new Set(['save/phone']), 'run 1');
  assert.equal(created.length, 1);
  assert.match(created[0].create.title, /e2e: step-failed in save @phone, step 2/);
  assert.ok(created[0].create.body.startsWith(marker(sig)));
  assert.deepEqual(plan([finding(sig)], [issue(7, sig)], new Set(['save/phone']), 'run 2').map(a => a.comment), [7], 'first recurrence comments');
  assert.deepEqual(plan([finding(sig)], [issue(7, sig, ['Found again in run 2.'])], new Set(['save/phone']), 'run 3'), [], 'then stays quiet');
  assert.match(plan([finding(sig)], [issue(7, sig, ['Passing again since run 3.'])], new Set(['save/phone']), 'run 4')[0].body, /Found again in run 4/);
});

test('issues: a scenario that ran clean says passing again once; one that did not run says nothing', () => {
  const sig = 'save/phone/2/step-failed';
  assert.deepEqual(plan([], [issue(7, sig, ['x'])], new Set(['save/phone']), 'run 5'), [{ comment: 7, body: 'Passing again since run 5.' }]);
  assert.deepEqual(plan([], [issue(7, sig, ['Passing again since run 5.'])], new Set(['save/phone']), 'run 6'), []);
  assert.deepEqual(plan([], [issue(7, sig)], new Set(['other/phone']), 'run 6'), []);
});

test('issues: nothing is filed off CI without --file, and the run is read on CI', () => {
  const calls = [];
  const gh = args => { calls.push(args.slice(0, 2).join(' ')); return args[1] === 'list' ? '[]' : ''; };
  fileIssues([], {}, gh);
  assert.deepEqual(calls, []);
  const run = writeTree(tempDir(), {
    'save/phone/result.json': { scenario: 'save', size: 'phone', title: 't', canary: false, crashed: false, checks: [],
      steps: [{ index: 0, verb: 'open', label: '/', ok: false, error: 'net::ERR', consoleErrors: [], pageErrors: [], outside: [], gaps: [] }] },
  });
  fileIssues([run], { GITHUB_ACTIONS: 'true' }, gh);
  assert.deepEqual(calls, ['label create', 'issue list', 'issue create']);
});

test('behind: only a headed run on a Mac outside CI, and the app behind the browser is found', () => {
  assert.equal(behindWanted({}, 'darwin', false), true);
  assert.equal(behindWanted({ CI: 'true' }, 'darwin', false), false);
  assert.equal(behindWanted({}, 'darwin', true), false);
  assert.equal(behindWanted({}, 'linux', false), false);
  const list = '[ ASN:0x0-0x1a1-"Chrome_for_Testing": ASN:0x0-0x1b2-"Code": ASN:0x0-0x1c3-"Finder" ]';
  assert.equal(appBehind(list), 'ASN:0x0-0x1b2');
  assert.equal(appBehind('[ ASN:0x0-0x1b2-"Code": ASN:0x0-0x1a1-"Chromium" ]'), null);
});

test('playwright: loaded from the project, with an install message when missing', () => {
  const missing = name => { const e = new Error(`Cannot find module '${name}'`); e.code = 'MODULE_NOT_FOUND'; throw e; };
  assert.throws(() => loadChromium('/project', missing), error => error.message === INSTALL_HINT);
  const found = loadChromium('/project', name => (name === 'playwright' ? { chromium: 'launcher' } : missing(name)));
  assert.deepEqual(found, { chromium: 'launcher', from: 'playwright' });
  assert.throws(() => loadChromium('/project', () => { throw new SyntaxError('broken package'); }), /broken package/);
});
