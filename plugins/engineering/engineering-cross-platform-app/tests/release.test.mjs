import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildNumber, onRef, safeRef, uncommittedShipping, versions } from '../bin/lib/release.mjs';
import { project, runBin } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
const hasGit = spawnSync('git', ['--version']).status === 0;

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function repo() {
  const root = project({
    [SETTINGS]: { release: { ref: 'main', versionFiles: [{ file: 'package.json', path: 'version' }, { file: 'apps/mobile/app.json', path: 'expo.version' }], buildNumberOffset: 1000 } },
    'package.json': { name: 'w', version: '1.2.3' },
    'apps/mobile/app.json': { expo: { version: '1.2.3' } },
  });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'first');
  return root;
}

test('a clean commit on the release ref with one version passes', { skip: !hasGit && 'git is not installed' }, () => {
  const root = repo();
  assert.deepEqual(uncommittedShipping(root, ['docs/', '.claude/']), []);
  assert.equal(onRef(root, 'main').ok, true);
  assert.deepEqual(versions(root, [{ file: 'package.json', path: 'version' }, { file: 'apps/mobile/app.json', path: 'expo.version' }]).problems, []);
  assert.equal(buildNumber(root, 1000), 1001);
  const result = runBin('xplat-release-ready', [], { cwd: root });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /build number 1001, version 1\.2\.3/);
});

test('an uncommitted shipping file fails; docs and Claude settings do not count', { skip: !hasGit && 'git is not installed' }, () => {
  const root = repo();
  project({ 'docs/notes.md': 'x', 'src/new.ts': 'x' }, root);
  writeFileSync(join(root, SETTINGS), JSON.stringify({ release: { ref: 'main', versionFiles: [{ file: 'package.json', path: 'version' }] } }));
  assert.deepEqual(uncommittedShipping(root, ['docs/', '.claude/']), ['src/new.ts']);
  const result = runBin('xplat-release-ready', [], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL uncommitted files would ship: src\/new\.ts/);
  const local = runBin('xplat-release-ready', ['--local'], { cwd: root });
  assert.equal(local.status, 0);
  assert.match(local.stdout, /NOTE uncommitted/);
});

test('a branch commit not on the release ref fails, and a missing ref says to fetch', { skip: !hasGit && 'git is not installed' }, () => {
  const root = repo();
  git(root, 'checkout', '-q', '-b', 'feature');
  project({ 'src/a.ts': 'x' }, root);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'feature work');
  const where = onRef(root, 'main');
  assert.equal(where.ok, false);
  assert.match(where.why, /is not on main: land it, then release/);
  assert.match(onRef(root, 'origin/main').why, /does not exist here \(fetch it first\)/);
});

test('a ref that is an option or holds odd characters is refused before git sees it', () => {
  assert.equal(safeRef('origin/main'), 'origin/main');
  assert.equal(safeRef('upstream/release/1.2'), 'upstream/release/1.2');
  for (const bad of ['--upload-pack=touch x;:/main', 'origin/--upload-pack=x', '-x', 'origin/ma in', 'origin/$(x)', 'origin//main', '../x/main', 'origin/a;b', '']) {
    assert.throws(() => safeRef(bad), /not a safe ref/, bad);
  }
  assert.throws(() => onRef(process.cwd(), '--output=x'), /not a safe ref/);
});

test('--fetch with an option-shaped ref from settings or --ref runs nothing', { skip: !hasGit && 'git is not installed' }, () => {
  const root = repo();
  // A repository named like the branch, so an unchecked fetch would reach the upload-pack command.
  mkdirSync(join(root, 'main'));
  git(join(root, 'main'), 'init', '-q');
  const ref = '--upload-pack=touch PWNED;:/main';
  writeFileSync(join(root, SETTINGS), JSON.stringify({ release: { ref, versionFiles: [{ file: 'package.json', path: 'version' }] } }));
  const fromSettings = runBin('xplat-release-ready', ['--fetch'], { cwd: root });
  assert.equal(existsSync(join(root, 'PWNED')), false, 'the injected command ran');
  assert.equal(fromSettings.status, 2, fromSettings.stdout + fromSettings.stderr);
  assert.match(fromSettings.stderr, /not a safe ref/);
  const fromFlag = runBin('xplat-release-ready', ['--fetch', `--ref=${ref}`], { cwd: root });
  assert.equal(existsSync(join(root, 'PWNED')), false, 'the injected command ran');
  assert.equal(fromFlag.status, 2);
  assert.match(fromFlag.stderr, /not a safe ref/);
});

test('version files that disagree or are not x.y.z fail', { skip: !hasGit && 'git is not installed' }, () => {
  const root = project({ 'a.json': { version: '1.2.3' }, 'b.json': { expo: { version: '1.3.0' } }, 'c.json': { version: 'one' } });
  const { problems } = versions(root, [{ file: 'a.json', path: 'version' }, { file: 'b.json', path: 'expo.version' }, { file: 'c.json', path: 'version' }, { file: 'd.json', path: 'version' }]);
  const text = problems.join('\n');
  assert.match(text, /c\.json version is "one", not x\.y\.z/);
  assert.match(text, /d\.json: /);
  assert.match(text, /the version files disagree/);
});
