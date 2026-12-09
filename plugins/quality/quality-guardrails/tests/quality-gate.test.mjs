import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { cases, git, hook, project, put, tempDir } from './harness.mjs';

const stop = (extra = {}) => ({ hook_event_name: 'Stop', stop_hook_active: false, ...extra });
const gate = (command, extra = {}) => ({ quality_gate: { enabled: true, command, ...extra } });
const runs = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0);

const failing = project({ repo: true, settings: gate('echo "2 passed, 1 failed: sum adds wrong"; exit 1') });
const passing = project({ repo: true, settings: gate('exit 0') });
const off = project({ repo: true, settings: { quality_gate: { command: 'exit 1' } } });
const defaults = project({ repo: true });
const noCommand = project({ repo: true, settings: gate('') });
const slow = project({ repo: true, settings: gate('sleep 20', { timeout_seconds: 1 }) });
const missing = project({ repo: true, settings: gate('no-such-test-runner-here --all') });
const plain = project({ settings: gate('exit 1') });

cases('quality-gate', { dir: failing }, [
  ['block', 'the session stops while the tests fail', stop()],
  ['allow', 'the same stop after the gate already sent the work back', stop({ stop_hook_active: true })],
]);
cases('quality-gate', { dir: passing }, [['allow', 'the session stops while the tests pass', stop()]]);
cases('quality-gate', { dir: off }, [['allow', 'failing tests with the gate off', stop()]]);
cases('quality-gate', { dir: defaults }, [['allow', 'no settings file', stop()]]);
cases('quality-gate', { dir: plain }, [['block', 'failing tests outside a git repository', stop()]]);

test('quality-gate sends the failing output back with what to do', () => {
  const got = hook('quality-gate', stop(), { dir: failing });
  assert.equal(got.status, 2);
  assert.match(got.stderr, /Command: echo .* \(exit 1\)/);
  assert.match(got.stderr, /2 passed, 1 failed: sum adds wrong/);
  assert.match(got.stderr, /Fix the failures, then finish/);
});

test('quality-gate fails open and loud when it cannot run tests', () => {
  const none = hook('quality-gate', stop(), { dir: noCommand });
  assert.equal(none.decision, 'allow');
  assert.match(none.stderr, /no test command found/);

  const timed = hook('quality-gate', stop(), { dir: slow });
  assert.equal(timed.decision, 'allow');
  assert.match(timed.stderr, /did not finish in 1 seconds/);

  const absent = hook('quality-gate', stop(), { dir: missing });
  assert.equal(absent.decision, 'allow');
  assert.match(absent.stderr, /could not start \(exit 127\)/);
});

test('quality-gate skips the run when nothing changed since the last pass', () => {
  const counter = join(tempDir(), 'runs');
  const dir = project({ repo: true, settings: gate(`echo run >> ${counter}`) });
  put(dir, '.gitignore', '.claude/\n');
  git(dir, 'add', '.gitignore');
  git(dir, 'commit', '-q', '-m', 'ignore settings');

  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'allow');
  assert.equal(runs(counter), 1);
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'allow');
  assert.equal(runs(counter), 1, 'an unchanged tree is not tested twice');

  put(dir, 'README.md', 'start\nmore\n');
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'allow');
  assert.equal(runs(counter), 2, 'a changed file is tested again');

  assert.equal(readFileSync(join(dir, '.claude/quality-guardrails-state/.gitignore'), 'utf8'), '*\n');
  assert.ok(existsSync(join(dir, '.claude/quality-guardrails-state/quality-gate.json')));
});

test('quality-gate tests again after a failure, with nothing remembered', () => {
  const counter = join(tempDir(), 'runs');
  const dir = project({ repo: true, settings: gate(`echo run >> ${counter}; exit 3`) });
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'block');
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'block');
  assert.equal(runs(counter), 2);
});

const hasNpm = spawnSync('npm', ['--version'], { encoding: 'utf8' }).status === 0;
test('quality-gate finds the test script in package.json', { skip: !hasNpm }, () => {
  const red = project({ repo: true, settings: gate('') });
  put(red, 'package.json', JSON.stringify({ name: 'red', scripts: { test: 'node -e "process.exit(1)"' } }));
  const got = hook('quality-gate', stop(), { dir: red });
  assert.equal(got.decision, 'block');
  assert.match(got.stderr, /Command: npm test --silent/);

  const green = project({ repo: true, settings: gate('') });
  put(green, 'package.json', JSON.stringify({ name: 'green', scripts: { test: 'node -e "process.exit(0)"' } }));
  assert.equal(hook('quality-gate', stop(), { dir: green }).decision, 'allow');

  const unset = project({ repo: true, settings: gate('') });
  put(unset, 'package.json', JSON.stringify({ name: 'unset', scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
  const skipped = hook('quality-gate', stop(), { dir: unset });
  assert.equal(skipped.decision, 'allow');
  assert.match(skipped.stderr, /no test command found/);
});
