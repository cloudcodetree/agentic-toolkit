// No script writes through a symlink, existing or dangling (plugins/CONVENTIONS.md). Each case
// plants a link that points outside the project and checks the outside file is never touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STAMP, writeStamp } from '../bin/lib/env.mjs';
import { writeExtraction } from '../bin/lib/i18n.mjs';
import { refuseRedirect } from '../bin/lib/package.mjs';
import { createFile, linkOnPath, safeWrite } from '../bin/lib/safe-write.mjs';
import { copyTemplate, TEMPLATE } from '../skills/set-up-cross-platform-app/scripts/copy-template.mjs';
import { environments, project, runBin, scratch } from './helpers.mjs';

const COPY = join(TEMPLATE, '..', '..', 'skills/set-up-cross-platform-app/scripts/copy-template.mjs');
const SETTINGS = '.claude/engineering-cross-platform-app.json';

/** A project folder and an outside folder; `victim` is a path in the outside one. */
function scene() {
  const base = scratch();
  const root = join(base, 'project');
  const outside = join(base, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  return { root, outside, victim: join(outside, 'victim.txt') };
}

test('the helper refuses a dangling symlink, a linked file and a linked folder', () => {
  const { root, outside, victim } = scene();
  symlinkSync(victim, join(root, 'a.txt'));
  assert.throws(() => safeWrite(join(root, 'a.txt'), 'x'), /symlink/);
  assert.throws(() => createFile(join(root, 'a.txt'), 'x'), /symlink/);
  assert.equal(existsSync(victim), false);
  writeFileSync(join(outside, 'kept.txt'), 'mine');
  symlinkSync(join(outside, 'kept.txt'), join(root, 'b.txt'));
  assert.throws(() => safeWrite(join(root, 'b.txt'), 'x'), /symlink/);
  assert.equal(readFileSync(join(outside, 'kept.txt'), 'utf8'), 'mine');
  symlinkSync(outside, join(root, 'dir'));
  assert.equal(linkOnPath(join(root, 'dir/c.txt'), root), join(root, 'dir'));
  assert.throws(() => createFile(join(root, 'dir/c.txt'), 'x', { root }), /symlink/);
  safeWrite(join(root, 'plain.txt'), 'one');
  safeWrite(join(root, 'plain.txt'), 'two');
  assert.equal(readFileSync(join(root, 'plain.txt'), 'utf8'), 'two');
});

test('copy-template refuses a dangling symlink at a destination and writes nothing through it', () => {
  const { root, victim } = scene();
  symlinkSync(victim, join(root, 'package.json'));
  const plan = copyTemplate(root);
  assert.deepEqual(plan.find((p) => p.path === 'package.json'), { action: 'refuse', path: 'package.json' });
  assert.equal(existsSync(victim), false);
  assert.ok(existsSync(join(root, SETTINGS)), 'the other files are still copied');
  const cli = spawnSync(process.execPath, [COPY, root, '--beside'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /refuse package\.json/);
  assert.equal(existsSync(victim), false);
});

test('copy-template refuses every file under a symlinked folder', () => {
  const { root, outside } = scene();
  symlinkSync(outside, join(root, '.claude'));
  const plan = copyTemplate(root);
  assert.equal(plan.find((p) => p.path === SETTINGS).action, 'refuse');
  assert.deepEqual(readdirSync(outside), []);
});

test('copy-template refuses a destination that is a link, or sits under one', () => {
  const { root, outside } = scene();
  symlinkSync(outside, join(root, 'app'));
  for (const dest of [join(root, 'app'), join(root, 'app', 'nested')]) {
    const plan = copyTemplate(dest);
    assert.ok(plan.length > 0 && plan.every((p) => p.action === 'refuse'), dest);
    const cli = spawnSync(process.execPath, [COPY, dest], { encoding: 'utf8' });
    assert.equal(cli.status, 1, dest);
    assert.match(cli.stdout, /refused/);
  }
  assert.deepEqual(readdirSync(outside), []);
});

test('xplat-package fill --out refuses a dangling symlink', () => {
  const { root, victim } = scene();
  project({ [SETTINGS]: {}, 'in.txt': '@VERSION@' }, root);
  symlinkSync(victim, join(root, 'out.txt'));
  const run = runBin('xplat-package', ['fill', 'in.txt', '--version', '2.0.0', '--out', 'out.txt'], { cwd: root });
  assert.notEqual(run.status, 0);
  assert.equal(existsSync(victim), false);
});

test('xplat-package fill --out refuses a symlinked parent folder, inside the project or outside it', () => {
  const { root, outside } = scene();
  project({ [SETTINGS]: {}, 'in.txt': '@VERSION@' }, root);
  symlinkSync(outside, join(root, 'dist'));
  const inside = runBin('xplat-package', ['fill', 'in.txt', '--version', '2.0.0', '--out', 'dist/out.txt'], { cwd: root });
  assert.notEqual(inside.status, 0);
  assert.match(inside.stderr, /symlink/);
  const away = join(root, '..', 'away');
  symlinkSync(outside, away);
  const beyond = runBin('xplat-package', ['fill', 'in.txt', '--version', '2.0.0', '--out', join(away, 'out.txt')], { cwd: root });
  assert.notEqual(beyond.status, 0);
  assert.match(beyond.stderr, /symlink/);
  assert.deepEqual(readdirSync(outside), []);
  const plain = runBin('xplat-package', ['fill', 'in.txt', '--version', '2.0.0', '--out', join(root, '..', 'plain.txt')], { cwd: root });
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(readFileSync(join(root, '..', 'plain.txt'), 'utf8'), '2.0.0');
});

test('fill --out refuses a root-owned link that is not one of the system links', () => {
  const stub = (linkAt) => {
    const realpathSync = (p) => p;
    realpathSync.native = (p) => (p === '/tmp' ? '/private/tmp' : p);
    return { lstatSync: (p) => ({ isSymbolicLink: () => p === linkAt, uid: 0 }), realpathSync };
  };
  assert.throws(() => refuseRedirect('/opt/linked/out.txt', stub('/opt/linked')), /symlink/);
  if (process.platform === 'darwin') assert.doesNotThrow(() => refuseRedirect('/tmp/out.txt', stub('/tmp')));
  else assert.throws(() => refuseRedirect('/tmp/out.txt', stub('/tmp')), /symlink/);
});

test('writeStamp refuses a dangling symlink at the stamp', () => {
  const { root, victim } = scene();
  mkdirSync(join(root, 'native'));
  symlinkSync(victim, join(root, 'native', STAMP));
  assert.throws(() => writeStamp(join(root, 'native'), 'prod', 'abc', root), /symlink/);
  assert.equal(existsSync(victim), false);
});

test('xplat-env stamp refuses a generated folder that is a link', () => {
  const { root, outside } = scene();
  project({ [SETTINGS]: {}, 'config/environments.json': environments(), 'app.json': '{"a":1}' }, root);
  symlinkSync(outside, join(root, 'native'));
  const r = runBin('xplat-env', ['stamp', 'native', '--env', 'prod', '--inputs', 'app.json'], { cwd: root });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /symlink/);
  assert.throws(() => writeStamp(join(root, 'native'), 'prod', 'abc', root), /symlink/);
  assert.deepEqual(readdirSync(outside), []);
  const real = join(scene().outside, 'native');
  mkdirSync(real);
  assert.doesNotThrow(() => writeStamp(real, 'prod', 'abc', root), 'a real folder outside the project is still allowed');
  assert.equal(readFileSync(join(real, STAMP), 'utf8'), 'prod\nabc\n');
});

test('writeExtraction refuses a dangling symlink at an English file', () => {
  const { root, victim } = scene();
  mkdirSync(join(root, 'locales/en'), { recursive: true });
  symlinkSync(victim, join(root, 'locales/en/app.json'));
  assert.throws(() => writeExtraction(join(root, 'locales'), 'en', new Map([['app', { hello: 'Hello' }]])), /symlink/);
  assert.equal(existsSync(victim), false);
});
