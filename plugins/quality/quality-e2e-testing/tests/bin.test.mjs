import assert from 'node:assert/strict';
import { accessSync, constants, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { BIN, runBin, tempDir, writeTree } from './helpers.mjs';

const commands = readdirSync(BIN).filter(name => name.startsWith('e2e-'));

test('every command is executable, carries the plugin prefix and answers --help', () => {
  assert.deepEqual(commands.sort(), ['e2e-issues', 'e2e-judge', 'e2e-report', 'e2e-run', 'e2e-select', 'e2e-serve', 'e2e-steps']);
  for (const name of commands) {
    accessSync(join(BIN, name), constants.X_OK);
    const help = runBin(name, ['--help'], { cwd: tempDir() });
    assert.equal(help.status, 0, `${name}: ${help.stderr}`);
    assert.match(help.stdout, new RegExp(`^usage: ${name}`));
  }
});

test('a project with no scenarios gets one line saying what to do, and exit 2', () => {
  const project = writeTree(tempDir(), { 'package.json': '{}' });
  const run = runBin('e2e-run', [], { cwd: project, env: { E2E_ALL: '1' } });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /^e2e-run: no scenario folder at e2e\/scenarios: run the set-up-e2e skill first\n$/);
});

test('e2e-run with nothing selected runs nothing and exits 0', () => {
  const project = writeTree(tempDir(), {
    'package.json': '{}',
    'e2e/scenarios/home.json': { id: 'home', title: 'Home', sizes: ['phone'], steps: [{ check: 'The first screen loads whole' }] },
  });
  const run = runBin('e2e-run', [], { cwd: project, env: { E2E_ONLY: 'other' } });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\[e2e\] nothing ran/);
});

test('e2e-steps reads a run and exits 1 when a step failed', () => {
  const project = writeTree(tempDir(), {
    'package.json': '{}',
    'e2e/out/run/home/phone/result.json': { scenario: 'home', size: 'phone', crashed: false, checks: [],
      steps: [{ verb: 'open', label: '/', ok: true }, { verb: 'tap', label: 'Go', ok: false, error: 'no visible match' }] },
  });
  const steps = runBin('e2e-steps', [], { cwd: project });
  assert.equal(steps.status, 1);
  assert.equal(steps.stdout, 'home @phone: open | tap FAILED: no visible match\n');
});
