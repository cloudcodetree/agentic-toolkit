// No script writes through a symlink, existing or dangling (plugins/CONVENTIONS.md). Each case
// plants a link that points outside the project and checks the outside file is never touched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { main as issuesMain } from '../bin/lib/issues.mjs';
import { judge } from '../bin/lib/judge.mjs';
import { dropMedia } from '../bin/lib/report.mjs';
import { resultDirs } from '../bin/lib/run-dir.mjs';
import { prepareOut, record } from '../bin/lib/runner.mjs';
import { loadConfig } from '../bin/lib/config.mjs';
import { createFile, linkOnPath, realDir, safeWrite, trustedPlace } from '../bin/lib/safe-write.mjs';
import { apply, plan } from '../skills/set-up-e2e/scripts/copy-templates.mjs';
import { PLUGIN, runBin, tempDir, writeTree } from './helpers.mjs';

const SCRIPT = join(PLUGIN, 'skills/set-up-e2e/scripts/copy-templates.mjs');

/** A project folder and an outside folder; `victim` is a path in the outside one. */
function scene() {
  const base = tempDir();
  const project = join(base, 'project');
  const outside = join(base, 'outside');
  mkdirSync(project);
  mkdirSync(outside);
  return { project, outside, victim: join(outside, 'victim.txt') };
}

test('safeWrite and createFile refuse a dangling symlink and create nothing outside', () => {
  const { project, victim } = scene();
  const link = join(project, 'a.txt');
  symlinkSync(victim, link);
  assert.throws(() => safeWrite(link, 'x'), /symlink/);
  assert.throws(() => createFile(link, 'x'), /symlink/);
  assert.equal(existsSync(victim), false);
});

test('safeWrite refuses a symlink to an existing file and leaves it as it was', () => {
  const { project, victim } = scene();
  writeFileSync(victim, 'mine\n');
  symlinkSync(victim, join(project, 'a.txt'));
  assert.throws(() => safeWrite(join(project, 'a.txt'), 'x'), /symlink/);
  assert.equal(readFileSync(victim, 'utf8'), 'mine\n');
});

test('with a root, a symlinked folder on the way is refused too', () => {
  const { project, outside } = scene();
  symlinkSync(outside, join(project, 'e2e'));
  assert.equal(linkOnPath(join(project, 'e2e/x.txt'), project), join(project, 'e2e'));
  assert.throws(() => createFile(join(project, 'e2e/x.txt'), 'x', { root: project }), /symlink/);
  assert.equal(existsSync(join(outside, 'x.txt')), false);
  assert.throws(() => createFile(join(project, '../elsewhere.txt'), 'x', { root: project }), /outside/);
});

test('safeWrite creates a new file and rewrites a plain one', () => {
  const { project } = scene();
  const file = join(project, 'sub/a.txt');
  safeWrite(file, 'one');
  safeWrite(file, 'two');
  assert.equal(readFileSync(file, 'utf8'), 'two');
});

test('copy-templates refuses a dangling symlink at a destination and writes nothing through it', () => {
  const { project, victim } = scene();
  mkdirSync(join(project, '.claude'));
  symlinkSync(victim, join(project, '.claude/quality-e2e-testing.json'));
  const steps = plan(project);
  assert.equal(steps.find(s => s.to === '.claude/quality-e2e-testing.json').action, 'refuse');
  apply(project, steps);
  assert.equal(existsSync(victim), false);
  assert.ok(existsSync(join(project, 'e2e/judge-rules.md')), 'the other files are still copied');
  const cli = spawnSync(process.execPath, [SCRIPT, '--to', project, '--beside'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /refused \(symlink\)\s+\.claude\/quality-e2e-testing.json/);
  assert.equal(existsSync(victim), false);
});

test('copy-templates refuses every file under a symlinked folder', () => {
  const { project, outside } = scene();
  symlinkSync(outside, join(project, 'e2e'));
  const steps = plan(project);
  const under = steps.filter(s => s.to.startsWith('e2e/'));
  assert.ok(under.length > 0);
  assert.ok(under.every(s => s.action === 'refuse'));
  apply(project, steps);
  assert.deepEqual(readdirSync(outside), []);
});

test('judge refuses a dangling symlink at judge-input.md', async () => {
  const { project, victim } = scene();
  symlinkSync(victim, join(project, 'judge-input.md'));
  const result = { steps: [{ index: 1, consoleErrors: [] }], checks: [{ id: 'c01', index: 1, sentence: 'It shows', screenshot: 's.png', before: 'tap Add' }] };
  await assert.rejects(judge(result, project, async () => ''), /symlink/);
  assert.equal(existsSync(victim), false);
});

test('e2e-report refuses a dangling symlink at report.html', () => {
  const { project, victim } = scene();
  writeTree(project, { 'package.json': '{}', 'e2e/out/run/a/phone/result.json': { scenario: 'a', size: 'phone', steps: [], checks: [] } });
  symlinkSync(victim, join(project, 'e2e/out/run/report.html'));
  const run = runBin('e2e-report', [join(project, 'e2e/out/run')], { cwd: project });
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /symlink/);
  assert.equal(existsSync(victim), false);
});

// The run folder: the runner, the judge and the report take the project root as the trusted root
// for the default output folder, and the folder itself when it is named or set outside the project.

test('trustedPlace: the project is the root inside it; outside, the real existing ancestor', () => {
  const { project, outside } = scene();
  assert.deepEqual(trustedPlace(project, join(project, 'e2e/out/run')), { dir: join(project, 'e2e/out/run'), root: project });
  const away = trustedPlace(project, join(outside, 'new/run'));
  assert.equal(away.root, realpathSync.native(outside), 'the root is the deepest folder that exists, as a real path');
  assert.equal(away.dir, join(realpathSync.native(outside), 'new/run'));
  assert.notEqual(away.root, away.dir, 'an outside folder is never its own root');
  symlinkSync(outside, join(project, '..', 'linked-out'));
  assert.throws(() => trustedPlace(project, join(project, '..', 'linked-out')), /symlink/);
  assert.throws(() => trustedPlace(project, join(project, '..', 'linked-out', 'run')), /symlink/);
});

test('an outside folder that exists still gets a strict ancestor as its root', () => {
  const { project, outside } = scene();
  const place = trustedPlace(project, outside);
  assert.equal(place.dir, realpathSync.native(outside));
  assert.equal(place.root, realpathSync.native(join(outside, '..')));
});

test('prepareOut makes a fresh real folder, and refuses one swapped for a link', () => {
  const { project, outside } = scene();
  const place = { dir: join(project, 'e2e/out/run'), root: project };
  prepareOut(place, false);
  assert.ok(existsSync(place.dir));
  writeFileSync(join(place.dir, 'old.txt'), 'x');
  prepareOut(place, true);
  assert.ok(existsSync(join(place.dir, 'old.txt')), '--keep keeps the folder');
  prepareOut(place, false);
  assert.deepEqual(readdirSync(place.dir), [], 'without --keep it is emptied and made again');
  rmSync(place.dir, { recursive: true });
  symlinkSync(outside, place.dir);
  assert.throws(() => prepareOut(place, true), /symlink|real folder/);
  assert.throws(() => prepareOut({ dir: outside, root: outside }, true), /strict|ancestor/);
});

test('realDir refuses a root-owned link that is not one of the system links', () => {
  const stub = linkAt => {
    const realpathSync = p => p;
    realpathSync.native = p => (p === '/var' ? '/private/var' : p);
    return { lstatSync: p => ({ isSymbolicLink: () => p === linkAt, uid: 0 }), realpathSync };
  };
  assert.throws(() => realDir('/opt/linked/run', stub('/opt/linked')), /symlink/);
  assert.throws(() => realDir('/home/me/out/run', stub('/home/me/out')), /symlink/);
  if (process.platform === 'darwin') assert.equal(realDir('/var/run-here', stub('/var')), '/var/run-here');
  else assert.throws(() => realDir('/var/run-here', stub('/var')), /symlink/);
});

test('an E2E_OUT with a link among its ancestors is refused before anything is emptied', () => {
  const { project, outside } = scene();
  writeTree(project, { 'package.json': '{}', '.claude/quality-e2e-testing.json': {} });
  writeTree(outside, { 'run/keep.txt': 'mine' });
  symlinkSync(outside, join(project, '..', 'linked'));
  const run = runBin('e2e-run', [], { cwd: project, env: { E2E_ALL: '1', E2E_OUT: join(project, '..', 'linked', 'run') } });
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /symlink/);
  assert.equal(readFileSync(join(outside, 'run/keep.txt'), 'utf8'), 'mine');
});

test('a settings-file dir that leaves the project, through a link or a case alias, is refused', () => {
  const { project, outside } = scene();
  writeTree(project, { 'package.json': '{}' });
  symlinkSync(outside, join(project, 'linked'));
  const settings = dir => writeFileSync(join(project, '.claude/quality-e2e-testing.json'), JSON.stringify({ dir }));
  mkdirSync(join(project, '.claude'));
  for (const dir of ['linked', 'linked/e2e', '../outside', '../OUTSIDE/e2e', outside]) {
    settings(dir);
    assert.throws(() => loadConfig(project, {}), /outside the project/, dir);
  }
  settings('tests/e2e');
  assert.equal(loadConfig(project, {}).e2eDir, join(project, 'tests/e2e'));
  assert.equal(loadConfig(project, { E2E_OUT: outside }).outDir, outside, 'E2E_OUT may point outside');
});

test('record refuses a scenario folder that links outside, before it removes or writes anything', async () => {
  const { project, outside } = scene();
  writeTree(outside, { 'phone/keep.txt': 'mine' });
  mkdirSync(join(project, 'e2e/out/run'), { recursive: true });
  symlinkSync(outside, join(project, 'e2e/out/run/a'));
  const ctx = { outDir: join(project, 'e2e/out/run'), root: project };
  await assert.rejects(record(null, { scenario: { id: 'a' }, size: 'phone' }, ctx), /symlink/);
  assert.equal(readFileSync(join(outside, 'phone/keep.txt'), 'utf8'), 'mine');
});

test('e2e-run refuses an output folder that links outside, before it empties it', () => {
  const { project, outside } = scene();
  writeTree(project, { 'package.json': '{}', '.claude/quality-e2e-testing.json': {} });
  writeTree(outside, { 'run/keep.txt': 'mine' });
  mkdirSync(join(project, 'e2e'));
  symlinkSync(outside, join(project, 'e2e/out'));
  const run = runBin('e2e-run', [], { cwd: project, env: { E2E_ALL: '1' } });
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /symlink/);
  assert.equal(readFileSync(join(outside, 'run/keep.txt'), 'utf8'), 'mine');
});

test('resultDirs never follows a linked scenario or size folder, and names each one', () => {
  const { project, outside } = scene();
  writeTree(outside, { 'phone/result.json': {}, 'b/result.json': {} });
  writeTree(project, { 'run/c/phone/result.json': {} });
  mkdirSync(join(project, 'run/d'));
  symlinkSync(outside, join(project, 'run/a'));
  symlinkSync(join(outside, 'b'), join(project, 'run/d/phone'));
  const links = [];
  assert.deepEqual(resultDirs(join(project, 'run'), links).map(d => d.id), ['c']);
  assert.deepEqual(links, [join(project, 'run/a'), join(project, 'run/d/phone')]);
});

test('a linked result folder fails the readers instead of being left out of the run', () => {
  const { project, outside } = scene();
  const passed = { scenario: 'home', size: 'phone', crashed: false, checks: [], steps: [{ verb: 'open', label: '/', ok: true }] };
  const failed = { ...passed, scenario: 'cart', steps: [{ verb: 'tap', label: 'Go', ok: false, error: 'no visible match' }] };
  writeTree(project, { 'package.json': '{}', 'e2e/out/run/home/phone/result.json': passed });
  writeTree(outside, { 'phone/result.json': failed });
  symlinkSync(outside, join(project, 'e2e/out/run/cart'));
  for (const name of ['e2e-steps', 'e2e-report']) {
    const r = runBin(name, [], { cwd: project });
    assert.notEqual(r.status, 0, name);
    assert.match(r.stderr, /cart.*symlink/, name);
  }
  const calls = [];
  assert.throws(() => issuesMain(['--file', join(project, 'e2e/out/run')], {}, (args) => { calls.push(args); return '[]'; }), /cart.*symlink/);
  assert.deepEqual(calls, [], 'no issue is filed from a partial run');
  assert.deepEqual(readdirSync(outside), ['phone']);
  assert.deepEqual(readdirSync(join(outside, 'phone')), ['result.json']);
});

test('e2e-judge never writes into a scenario folder that links outside', () => {
  const { project, outside } = scene();
  const result = { scenario: 'a', size: 'phone', steps: [{ index: 1, consoleErrors: [] }], checks: [{ id: 'c01', index: 1, sentence: 'It shows', screenshot: 's.png', before: 'tap Add' }] };
  writeTree(project, { 'package.json': '{}', 'e2e/out/run/b/phone/result.json': result });
  writeTree(outside, { 'phone/result.json': result });
  symlinkSync(outside, join(project, 'e2e/out/run/a'));
  const fake = join(project, 'claude-fake.mjs');
  writeFileSync(fake, '#!/usr/bin/env node\nprocess.stdout.write("");\n', { mode: 0o755 });
  const r = runBin('e2e-judge', [], { cwd: project, env: { E2E_CLAUDE: fake } });
  assert.equal(r.status, 1, 'a skipped folder is not a clean judge run');
  assert.match(r.stderr, /run\/a is a symlink.*not judged/);
  assert.deepEqual(readdirSync(join(outside, 'phone')), ['result.json']);
  assert.ok(existsSync(join(project, 'e2e/out/run/b/phone/judge-input.md')), 'the real folder is judged');
});

test('e2e-judge and e2e-report refuse a named run folder that is a link', () => {
  const { project, outside } = scene();
  writeTree(project, { 'package.json': '{}' });
  writeTree(outside, { 'a/phone/result.json': { scenario: 'a', size: 'phone', steps: [], checks: [] } });
  const named = join(project, '..', 'named-run');
  symlinkSync(outside, named);
  for (const name of ['e2e-judge', 'e2e-report']) {
    const run = runBin(name, [named], { cwd: project });
    assert.notEqual(run.status, 0, name);
    assert.match(run.stdout + run.stderr, /symlink/, name);
  }
  assert.deepEqual(readdirSync(outside), ['a']);
  assert.deepEqual(readdirSync(join(outside, 'a/phone')), ['result.json']);
});

test('e2e-report refuses a default output folder that links outside, and leaves its traces', () => {
  const { project, outside } = scene();
  writeTree(project, { 'package.json': '{}' });
  writeTree(outside, { 'run/a/phone/result.json': { scenario: 'a', size: 'phone', steps: [], checks: [] }, 'run/a/phone/trace.zip': 'zip' });
  mkdirSync(join(project, 'e2e'));
  symlinkSync(outside, join(project, 'e2e/out'));
  const run = runBin('e2e-report', [], { cwd: project });
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /symlink/);
  assert.ok(existsSync(join(outside, 'run/a/phone/trace.zip')));
  assert.equal(existsSync(join(outside, 'run/report.html')), false);
});

test('dropMedia skips a path with a link on it', () => {
  const { project, outside } = scene();
  writeTree(outside, { 'trace.zip': 'zip' });
  writeTree(project, { 'run/b/trace.zip': 'zip' });
  symlinkSync(outside, join(project, 'run/a'));
  const skipped = dropMedia([join(project, 'run/a/trace.zip'), join(project, 'run/b/trace.zip')], project);
  assert.deepEqual(skipped, [join(project, 'run/a/trace.zip')]);
  assert.ok(existsSync(join(outside, 'trace.zip')));
  assert.equal(existsSync(join(project, 'run/b/trace.zip')), false);
});
