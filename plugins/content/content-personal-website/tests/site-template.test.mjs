// The site template's own tests, run where a project would run them: in a copy made by site-init,
// with the placeholders filled. The repository's test glob never reaches templates/site/tests/,
// so this is what keeps them passing. The build tests skip themselves until a build exists in
// out/, which needs an install and the network; their skip reason is checked instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { PLUGIN, makeSite, tempDir } from './helpers.mjs';

const SITE = path.join(PLUGIN, 'templates', 'site');

/** `node --test` on the copy's test files, by glob: Node 22 takes no folder there. `extra` adds to
 * the inherited environment, as a developer's shell or CI would. */
function runTemplateTests(root, extra = {}) {
  // Without this the child sees it runs under a test runner and reports in a machine format.
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  // The summary is parsed below: no colour codes, whatever the caller's shell asks for.
  delete env.FORCE_COLOR;
  env.NO_COLOR = '1';
  return spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'tests/*.test.mjs'], { cwd: root, encoding: 'utf8', env });
}

const count = (out, what) => Number((out.match(new RegExp(`^ℹ ${what} (\\d+)$`, 'm')) || [])[1]);

test('the template tests pass in a copy filled by site-init', () => {
  const { root, cleanup } = makeSite();
  try {
    // FORCE_COLOR=1, as some CI sets it, makes the child colour its summary.
    const r = runTemplateTests(root, { FORCE_COLOR: '1' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const files = ['content', 'build'].map((f) => readFileSync(path.join(SITE, 'tests', `${f}.test.mjs`), 'utf8'));
    const declared = files.reduce((n, text) => n + (text.match(/^test\(/gm) || []).length, 0);
    assert.equal(count(r.stdout, 'tests'), declared, 'every declared template test ran or skipped');
    assert.equal(count(r.stdout, 'fail'), 0);
    assert.ok(count(r.stdout, 'pass') >= 6, 'the content tests ran');
    assert.match(r.stdout, /# no build in out\/; run pnpm run build first/);
  } finally { cleanup(); }
});

test('the unfilled template fails its origin check, which proves the tests run', () => {
  const dir = tempDir('cpw-raw-');
  try {
    cpSync(SITE, dir, { recursive: true });
    const r = runTemplateTests(dir);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /set origin in site\.config\.json/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the template test script names its files by glob, so it runs on Node 22', () => {
  const pkg = JSON.parse(readFileSync(path.join(SITE, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.test, /^node --test "tests\/\*\.test\.mjs"$/);
});

test('the template raises the build-time packages that fail the audit', () => {
  const yaml = readFileSync(path.join(SITE, 'pnpm-workspace.yaml'), 'utf8');
  const floor = (name) => (yaml.match(new RegExp(`^\\s*'?${name.replace(/[.>@/]/g, '\\$&')}'?: \\^(\\d+)\\.(\\d+)\\.(\\d+)$`, 'm')) || []).slice(1).map(Number);
  const atLeast = (have, want) => have.length === 3 && (have[0] - want[0] || have[1] - want[1] || have[2] - want[2]) >= 0;
  assert.ok(atLeast(floor('next>postcss'), [8, 5, 23]), 'next>postcss is raised to 8.5.23 or later');
  assert.ok(atLeast(floor('@tailwindcss/typography>postcss-selector-parser'), [6, 1, 5]), 'postcss-selector-parser is raised to 6.1.5 or later');
});
