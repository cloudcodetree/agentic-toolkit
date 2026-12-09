import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { html, markdown, mediaToDrop, summarize } from '../bin/lib/report.mjs';
import { runBin, tempDir, writeTree } from './helpers.mjs';

const okStep = (index, over = {}) => ({ index, verb: 'tap', label: 'Save', ok: true, error: '', ambiguous: false, consoleErrors: [], pageErrors: [], outside: [], gaps: [], blank: false, at: 1200, ...over });
const check = (id, sentence = 'The list shows one note') => ({ id, index: 1, sentence, screenshot: `check-${id.slice(1)}.png`, before: 'tap Save' });
const entry = (scenario, { steps = [okStep(0)], checks = [check('c01')], verdicts = ['pass'], judged = true, canary = false, video = 'v.webm' } = {}) => ({
  dir: `/run/${scenario}/phone`,
  result: { scenario, title: `${scenario} title`, size: 'phone', target: 'local', canary, crashed: false, steps, checks, video },
  verdicts: verdicts === null ? null : judged ? { judged: true, verdicts: checks.map((c, i) => ({ id: c.id, verdict: verdicts[i], why: `why ${i}`, rule: '' })) } : { judged: false, why: 'the reply is not JSON' },
});
const canary = (verdicts = ['doubt', 'doubt']) => entry('judge-canary', { canary: true, checks: [check('c01'), check('c02')], verdicts });

test('a clean run with a trusted canary exits 0, and doubts alone still exit 0', () => {
  assert.equal(summarize([entry('a'), canary()]).exitCode, 0);
  const doubted = summarize([entry('a', { verdicts: ['doubt'] }), canary()]);
  assert.equal(doubted.exitCode, 0);
  assert.equal(doubted.counts.doubts, 1);
});

test('each failing count exits 1', () => {
  assert.equal(summarize([entry('a', { steps: [okStep(0, { ok: false, error: 'gone' })] }), canary()]).counts.certain, 1);
  assert.equal(summarize([entry('a', { steps: [okStep(0, { ok: false, error: 'gone' })] }), canary()]).exitCode, 1);
  const ambiguous = summarize([entry('a', { steps: [okStep(0, { ok: false, ambiguous: true, error: 'two' })] }), canary()]);
  assert.deepEqual([ambiguous.counts.scenarioErrors, ambiguous.exitCode], [1, 1]);
  const unjudged = summarize([entry('a', { judged: false }), canary()]);
  assert.deepEqual([unjudged.counts.notJudged, unjudged.exitCode], [1, 1]);
  assert.equal(summarize([entry('a', { verdicts: null }), canary()]).counts.notJudged, 1);
});

test('the canary is trusted only when judged with both checks doubted; missing otherwise', () => {
  assert.equal(summarize([entry('a'), canary(['doubt', 'pass'])]).canary, 'untrusted');
  assert.equal(summarize([entry('a'), canary(['doubt', 'pass'])]).exitCode, 1);
  assert.equal(summarize([entry('a')]).canary, 'missing');
  assert.equal(summarize([entry('a')]).exitCode, 1);
  assert.equal(summarize([entry('a'), canary()]).rows.length, 1, 'the canary is not listed');
});

test('a skipped row is listed and counted nowhere', () => {
  const skipped = { dir: '/run/b/ios-phone', result: { scenario: 'b', title: 'b', size: 'phone', target: 'ios', skipped: 'web-only verb', steps: [], checks: [] }, verdicts: null };
  const summary = summarize([skipped, entry('a'), canary()]);
  assert.equal(summary.exitCode, 0);
  assert.match(html(summary), /Skipped: web-only verb/);
});

test('clean rows and a trusted canary lose their trace; videos are never dropped', () => {
  const summary = summarize([entry('a'), entry('b', { verdicts: ['doubt'] }), canary()]);
  assert.deepEqual(mediaToDrop(summary), ['/run/a/phone/trace.zip', '/run/judge-canary/phone/trace.zip']);
  assert.ok(mediaToDrop(summary).every(p => p.endsWith('trace.zip')));
});

test('the page escapes everything, uses relative paths, and puts the video above the checks', () => {
  const page = html(summarize([entry('a', { checks: [check('c01', 'Shows <b>bold</b> & "quotes"')], verdicts: ['doubt'] }), canary()]));
  assert.match(page, /<title>E2E Run Report<\/title>/);
  assert.match(page, /<h1>e2e run: 0 certain bugs, 1 doubts, 0 passed, 0 not judged, 0 scenario errors<\/h1>/);
  assert.match(page, /The judge doubted both canaries: its verdicts count./);
  assert.ok(page.includes('Shows &lt;b&gt;bold&lt;/b&gt; &amp; &quot;quotes&quot;'));
  assert.ok(page.indexOf('<video controls preload="metadata" src="a/phone/v.webm">') < page.indexOf('<div class="checks">'));
  assert.match(page, /src="a\/phone\/check-01.png"/);
  assert.match(page, /<a href="a\/phone\/trace.zip">trace<\/a>/);
  assert.match(page, /1\.2 s: tap Save/);
  assert.doesNotMatch(page, /https?:\/\//, 'no external assets');
  assert.match(html(summarize([entry('a')])), /cannot be trusted this run \(canary missing\)/);
});

test('markdown is a count table', () => {
  assert.match(markdown(summarize([entry('a'), canary()])), /\| passed \| 1 \|\n[\s\S]*\| judge \| trusted \|/);
});

test('e2e-report writes both files, drops clean traces and sets the exit code', () => {
  const root = writeTree(tempDir(), { 'package.json': '{}' });
  const run = join(root, 'e2e/out/run');
  const clean = entry('a');
  writeTree(run, {
    'a/phone/result.json': clean.result, 'a/phone/verdicts.json': clean.verdicts, 'a/phone/trace.zip': 'zip',
    'judge-canary/phone/result.json': canary().result, 'judge-canary/phone/verdicts.json': canary().verdicts,
  });
  const ok = runBin('e2e-report', [], { cwd: root });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.ok(existsSync(join(run, 'report.html')) && existsSync(join(run, 'summary.md')));
  assert.ok(!existsSync(join(run, 'a/phone/trace.zip')));
  assert.match(readFileSync(join(run, 'summary.md'), 'utf8'), /\| certain bugs \| 0 \|/);
  writeTree(run, { 'a/phone/verdicts.json': { judged: false, why: 'timed out' } });
  assert.equal(runBin('e2e-report', [run], { cwd: root }).status, 1);
});
