// No script writes through a symlink, existing or dangling (plugins/CONVENTIONS.md). Each case
// plants a link that points outside the project and checks the outside file is never touched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { judge } from '../bin/lib/judge.mjs';
import { createFile, linkOnPath, safeWrite } from '../bin/lib/safe-write.mjs';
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
