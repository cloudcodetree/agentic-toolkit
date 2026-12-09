import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { buildRules, scanFolder } from '../bin/lib/bundle-scan.mjs';
import { environments, project, runBin } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
// Fixture values are joined from parts so no file in this plugin is secret-shaped.
const FAKE_HOME = ['', 'home', 'builder'].join('/');
const encode = (claims) => Buffer.from(JSON.stringify(claims)).toString('base64url');
const token = (claims) => [encode({ alg: 'HS256', typ: 'JWT' }), encode(claims), 'c2lnbmF0dXJlLXZhbHVl'].join('.');

function exportFolder(files) {
  return project(Object.fromEntries(Object.entries(files).map(([k, v]) => [`dist/${k}`, v])));
}

test('a clean export passes', () => {
  const root = exportFolder({ 'index.html': '<script src="/app.js"></script>', 'app.js': `fetch("https://api.example.com/x"); const key = "${token({ role: 'anon' })}";` });
  assert.deepEqual(scanFolder(`${root}/dist`, buildRules({ home: FAKE_HOME })), []);
});

test('a remote script, the home folder, a private key, a secret prefix and a non-public token are found', () => {
  const root = exportFolder({
    'index.html': '<script src="https://cdn.example.net/lib.js"></script>',
    'app.js.map': `{"sources":["${FAKE_HOME}/work/app/src/a.ts"]}`,
    'key.txt': ['-----BEGIN', ' PRIVATE', ' KEY-----'].join(''),
    'cfg.js': `const s = "${['sk', 'live'].join('_')}_abcdefghijkl";`,
    'svc.js': `const t = "${token({ role: 'service_role' })}";`,
  });
  const hits = scanFolder(`${root}/dist`, buildRules({ home: FAKE_HOME })).join('\n');
  assert.match(hits, /index\.html: a script loaded from the network/);
  assert.match(hits, /app\.js\.map: the builder's home folder/);
  assert.match(hits, /key\.txt: a private key/);
  assert.match(hits, /cfg\.js: a value shaped like a secret/);
  assert.match(hits, /svc\.js: a token that is not a public role/);
});

test('a file over 64 MiB is scanned, not skipped', () => {
  const root = exportFolder({ 'small.js': 'ok' });
  const big = join(root, 'dist/huge.bin');
  const fd = openSync(big, 'w');
  try {
    ftruncateSync(fd, 64 * 1024 * 1024 + 4096);
    writeSync(fd, Buffer.from(['-----BEGIN', ' PRIVATE', ' KEY-----'].join('')), 0, undefined, 64 * 1024 * 1024 + 100);
  } finally {
    closeSync(fd);
  }
  assert.match(scanFolder(`${root}/dist`, buildRules({ home: FAKE_HOME })).join('\n'), /huge\.bin: a private key/);
  const run = runBin('xplat-bundle-scan', ['dist', '--home', FAKE_HOME], { cwd: root });
  assert.equal(run.status, 1);
  assert.doesNotMatch(run.stdout, /PASS/);
});

test('a hit across a chunk boundary is found once', () => {
  const secret = `${['sk', 'live'].join('_')}_abcdefghijkl`;
  const root = exportFolder({ 'app.js': `${'x'.repeat(50)} ${secret} ${'y'.repeat(300)} ${secret}` });
  const hits = scanFolder(`${root}/dist`, buildRules({ home: FAKE_HOME }), { chunkBytes: 64, overlap: 32 });
  assert.deepEqual(hits, ['app.js: a value shaped like a secret (sk_live_...)']);
  assert.throws(() => scanFolder(`${root}/dist`, [], { chunkBytes: 32, overlap: 32 }), /overlap/);
});

test('with --env, another environment host or link scheme fails; the project patterns apply', () => {
  const root = project({
    [SETTINGS]: { bundleScan: { forbid: [{ label: 'the paid search endpoint', pattern: 'search/advanced' }] } },
    'config/environments.json': environments(),
    'dist/app.js': 'const api = "https://api.beta.example.com"; const back = "example-dev://auth"; get("search/advanced");',
    'ok/app.js': 'const api = "https://api.example.com"; const back = "example://auth";',
  });
  const bad = runBin('xplat-bundle-scan', ['dist', '--env', 'prod', '--home', FAKE_HOME], { cwd: root });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /another environment's host api\.beta\.example\.com/);
  assert.match(bad.stderr, /another environment's link scheme example-dev:\/\//);
  assert.match(bad.stderr, /the paid search endpoint/);
  const good = runBin('xplat-bundle-scan', ['ok', '--env', 'prod', '--home', FAKE_HOME], { cwd: root });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /holds prod's names only/);
});
