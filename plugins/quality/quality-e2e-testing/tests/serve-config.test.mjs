import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, findProject, loadConfig, merge, problemsOf } from '../bin/lib/config.mjs';
import { refusal, startServer } from '../bin/lib/serve.mjs';
import { tempDir, writeTree } from './helpers.mjs';

test('settings: defaults apply with no file, and a file overrides one level deep', () => {
  const root = writeTree(tempDir(), { 'package.json': '{}' });
  const plain = loadConfig(root, {});
  assert.equal(plain.configFound, false);
  assert.equal(plain.port, DEFAULTS.port);
  assert.equal(plain.canary.size, 'phone');
  assert.equal(plain.outDir, join(root, 'e2e/out/run'));
  writeTree(root, { '.claude/quality-e2e-testing.json': { port: 5000, sizes: { wide: { width: 1280, height: 800 } }, judge: { model: 'haiku' }, canary: { rule: { inject: 'divider' } } } });
  const own = loadConfig(root, { E2E_PORT: '5050', E2E_OUT: 'tmp/run' });
  assert.deepEqual(Object.keys(own.sizes), ['wide']);
  assert.equal(own.canary.size, 'wide');
  assert.equal(own.judge.model, 'haiku');
  assert.equal(own.judge.jobs, DEFAULTS.judge.jobs);
  assert.equal(own.canary.rule.inject, 'divider');
  assert.equal(own.canary.rule.sentence, DEFAULTS.canary.rule.sentence);
  assert.equal(own.port, 5050);
  assert.equal(own.outDir, join(root, 'tmp/run'));
});

test('settings: a broken file is refused with the reason', () => {
  const root = writeTree(tempDir(), { '.claude/quality-e2e-testing.json': '{ nope' });
  assert.throws(() => loadConfig(root, {}), /quality-e2e-testing.json is not JSON/);
  const bad = merge(structuredClone(DEFAULTS), { targets: { local: {}, both: { serve: 'dist', baseURL: 'http://x' } }, port: 0, canary: { size: 'tv' } });
  const problems = problemsOf(bad).join('\n');
  assert.match(problems, /target local needs serve/);
  assert.match(problems, /target both needs serve/);
  assert.match(problems, /port must be a port number/);
  assert.match(problems, /canary.size tv is not a size/);
});

test('the project is the nearest folder with the settings, else package.json', () => {
  const root = writeTree(tempDir(), { 'package.json': '{}', 'web/.claude/quality-e2e-testing.json': '{}' });
  mkdirSync(join(root, 'web/src/deep'), { recursive: true });
  assert.equal(findProject(join(root, 'web/src/deep')), join(root, 'web'));
  mkdirSync(join(root, 'other/x'), { recursive: true });
  assert.equal(findProject(join(root, 'other/x')), root);
});

test('a build mark refuses a missing or wrong build', () => {
  const dist = writeTree(tempDir(), { 'index.html': '<h1>x</h1>' });
  const mark = { file: 'e2e-build.json', build: 'test' };
  assert.equal(refusal(dist, null), null);
  assert.match(refusal(dist, mark, 'npm run build:test'), /carries no build mark \(e2e-build.json\): build it again with npm run build:test/);
  writeTree(dist, { 'e2e-build.json': { build: 'release' } });
  assert.match(refusal(dist, mark), /holds the release build, and this run needs the test build/);
  writeTree(dist, { 'e2e-build.json': { build: 'test' } });
  assert.equal(refusal(dist, mark), null);
});

test('the server serves files, falls back to index.html, refuses to leave its folder, and says a busy port', async () => {
  const base = writeTree(tempDir(), { 'dist/index.html': '<h1>home</h1>', 'dist/app.wasm': 'wasm', 'secret.txt': 'outside' });
  const server = await startServer({ root: join(base, 'dist'), port: 0 });
  const { port } = server.address();
  try {
    const get = async path => { const r = await fetch(`http://127.0.0.1:${port}${path}`); return { status: r.status, type: r.headers.get('content-type'), body: await r.text() }; };
    assert.deepEqual(await get('/app.wasm'), { status: 200, type: 'application/wasm', body: 'wasm' });
    assert.equal((await get('/notes/42')).body, '<h1>home</h1>');
    assert.equal((await get('/..%2fsecret.txt')).body, '<h1>home</h1>');
    await assert.rejects(startServer({ root: join(base, 'dist'), port }), /port \d+ is in use.*E2E_PORT/);
  } finally { server.close(); }
  const empty = await startServer({ root: tempDir(), port: 0, buildHint: 'npm run build' });
  try {
    const r = await fetch(`http://127.0.0.1:${empty.address().port}/`);
    assert.equal(r.status, 404);
    assert.equal(await r.text(), 'no build here: run npm run build first');
  } finally { empty.close(); }
});
