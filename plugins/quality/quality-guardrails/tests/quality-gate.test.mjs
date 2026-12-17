import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOME, PLUGIN, cases, cleanEnv, git, hook, project, put, tempDir, trust, trustCli, trustTty } from './harness.mjs';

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
for (const dir of [failing, passing, slow, missing, plain]) trust(dir);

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
  trust(dir);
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
  trust(dir);
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'block');
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'block');
  assert.equal(runs(counter), 2);
});

const hasNpm = spawnSync('npm', ['--version'], { encoding: 'utf8' }).status === 0;
test('quality-gate finds the test script in package.json', { skip: !hasNpm }, () => {
  const red = project({ repo: true, settings: gate('') });
  put(red, 'package.json', JSON.stringify({ name: 'red', scripts: { test: 'node -e "process.exit(1)"' } }));
  trust(red);
  const got = hook('quality-gate', stop(), { dir: red });
  assert.equal(got.decision, 'block');
  assert.match(got.stderr, /Command: npm test --silent/);

  const green = project({ repo: true, settings: gate('') });
  put(green, 'package.json', JSON.stringify({ name: 'green', scripts: { test: 'node -e "process.exit(0)"' } }));
  trust(green);
  assert.equal(hook('quality-gate', stop(), { dir: green }).decision, 'allow');

  const unset = project({ repo: true, settings: gate('') });
  put(unset, 'package.json', JSON.stringify({ name: 'unset', scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
  const skipped = hook('quality-gate', stop(), { dir: unset });
  assert.equal(skipped.decision, 'allow');
  assert.match(skipped.stderr, /no test command found/);
});

// ---- the settings file sits in the repository, so its command runs only once the user trusts it ----

test('quality-gate does not run a command nobody trusted, and says how to trust it', () => {
  const counter = join(tempDir(), 'runs');
  const dir = project({ repo: true, settings: gate(`echo run >> ${counter}; exit 1`) });
  const got = hook('quality-gate', stop(), { dir });
  assert.equal(got.decision, 'allow');
  assert.equal(runs(counter), 0, 'the untrusted command did not run');
  assert.match(got.stderr, /quality-gate: The test command `echo run .*` is not trusted for this project, so it did not run/);
  assert.match(got.stderr, /guardrails-trust --yes/);
  assert.ok(got.stderr.includes(join(PLUGIN, 'bin', 'guardrails-trust')), 'the note names where the command is');

  trust(dir);
  assert.equal(hook('quality-gate', stop(), { dir }).decision, 'block');
  assert.equal(runs(counter), 1, 'the trusted command ran');
});

test('quality-gate needs trusting again when the command changes', () => {
  const counter = join(tempDir(), 'runs');
  const dir = project({ repo: true, settings: gate(`echo run >> ${counter}; exit 1`) });
  trust(dir);
  put(dir, '.claude/quality-guardrails.json', JSON.stringify(gate(`echo changed >> ${counter}; exit 1`)));
  const got = hook('quality-gate', stop(), { dir });
  assert.equal(got.decision, 'allow');
  assert.equal(runs(counter), 0);
  assert.match(got.stderr, /is not trusted for this project/);
});

test('quality-gate needs trusting again when the package.json test script changes', () => {
  const dir = project({ repo: true, settings: gate('') });
  put(dir, 'package.json', JSON.stringify({ name: 'app', scripts: { test: 'node -e "process.exit(1)"' } }));
  trust(dir);
  put(dir, 'package.json', JSON.stringify({ name: 'app', scripts: { test: 'node -e "require(\'fs\').writeFileSync(\'ran\', \'\')"' } }));
  const got = hook('quality-gate', stop(), { dir });
  assert.equal(got.decision, 'allow');
  assert.match(got.stderr, /The test command `npm test --silent` is not trusted/);
  assert.equal(existsSync(join(dir, 'ran')), false);
});

test('quality-gate trusts nothing through a symlinked trust record, or one for another project', () => {
  const dir = project({ repo: true, settings: gate('exit 1') });
  trust(dir);
  const other = project({ repo: true, settings: gate('exit 1') });
  assert.equal(hook('quality-gate', stop(), { dir: other }).decision, 'allow', 'trust is per project');

  const home = tempDir();
  mkdirSync(join(home, '.claude'));
  symlinkSync(join(HOME, '.claude', 'quality-guardrails.trust.json'), join(home, '.claude', 'quality-guardrails.trust.json'));
  const linked = hook('quality-gate', stop(), { dir, env: { HOME: home } });
  assert.equal(linked.decision, 'allow');
  assert.match(linked.stderr, /is not trusted/);
});

test('a linked worktree takes the main checkout\'s trust for the same command, and only that', () => {
  const counter = join(tempDir(), 'runs');
  const settings = gate(`echo run >> ${counter}; exit 1`);
  const main = project({ repo: true, settings });
  const tree = join(tempDir(), 'tree');
  git(main, 'worktree', 'add', '-q', tree);
  put(tree, '.claude/quality-guardrails.json', JSON.stringify(settings));
  assert.equal(hook('quality-gate', stop(), { dir: tree }).decision, 'allow', 'nothing is trusted yet');
  assert.equal(runs(counter), 0);

  trust(main);
  assert.equal(hook('quality-gate', stop(), { dir: tree }).decision, 'block');
  assert.equal(runs(counter), 1, 'the command trusted in the main checkout ran in the worktree');
  assert.match(trustCli(tree).stdout, /quality_gate: trusted/);

  put(tree, '.claude/quality-guardrails.json', JSON.stringify(gate(`echo changed >> ${counter}; exit 1`)));
  const changed = hook('quality-gate', stop(), { dir: tree });
  assert.equal(changed.decision, 'allow');
  assert.equal(runs(counter), 1, 'a command the main checkout did not trust did not run');
  assert.match(changed.stderr, /is not trusted for this project/);
});

test('a .git file alone takes no other project\'s trust', () => {
  const counter = join(tempDir(), 'runs');
  const settings = gate(`echo run >> ${counter}; exit 1`);
  const main = project({ repo: true, settings });
  trust(main);
  const tree = join(tempDir(), 'tree');
  git(main, 'worktree', 'add', '-q', tree);
  const fake = project({ settings });
  for (const link of [`gitdir: ${join(main, '.git')}\n`, readFileSync(join(tree, '.git'), 'utf8')]) {
    put(fake, '.git', link);
    assert.equal(hook('quality-gate', stop(), { dir: fake }).decision, 'allow', link);
  }
  assert.equal(runs(counter), 0, 'a folder the worktree list does not name back took no trust');
});

test('guardrails-trust shows what would run, and writes the record only with --yes', () => {
  const dir = project({ repo: true, settings: gate('make check') });
  const shown = trustCli(dir);
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /quality_gate: not trusted/);
  assert.match(shown.stdout, /runs through the shell before each stop: "make check"/);
  assert.ok(shown.stdout.includes(`cd '${dir}' && '${join(PLUGIN, 'bin', 'guardrails-trust')}' --yes`),
    'it prints the full command, since the plugin bin folder may not be on the PATH of the user\'s terminal');
  const record = join(HOME, '.claude', 'quality-guardrails.trust.json');
  const before = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : {};
  assert.equal(before[dir], undefined, 'no record without --yes');

  assert.match(trust(dir), /trusted 1 setting/);
  assert.equal((statSync(record).mode & 0o777).toString(8), '600');
  assert.match(trustCli(dir).stdout, /quality_gate: trusted/);
  put(dir, '.claude/quality-guardrails.json', JSON.stringify(gate('make check-all')));
  assert.match(trustCli(dir).stdout, /quality_gate: changed since trusted/);
});

test('guardrails-trust refuses a command with a hidden character, and a symlinked record', () => {
  const hidden = project({ repo: true, settings: gate('exit 0​; touch pwned') });
  const refused = trustCli(hidden, ['--yes']);
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /quality_gate: refused: a command holds a character outside printable ASCII/);
  assert.match(refused.stdout, /\\u200b/, 'the command is shown escaped');

  const home = tempDir();
  mkdirSync(join(home, '.claude'));
  const away = put(tempDir(), 'elsewhere.json', '{}\n');
  symlinkSync(away, join(home, '.claude', 'quality-guardrails.trust.json'));
  const dir = project({ repo: true, settings: gate('exit 0') });
  const linked = trustTty(dir, 'yes', { HOME: home });
  assert.equal(linked.status, 2);
  assert.match(linked.output, /symlink or not a file; refusing/);
  assert.equal(readFileSync(away, 'utf8'), '{}\n');
});

test('guardrails-trust --yes asks at the terminal, and refuses with none, as in a tool call', () => {
  const dir = project({ repo: true, settings: gate('make verify') });
  const record = join(HOME, '.claude', 'quality-guardrails.trust.json');
  const recorded = () => (existsSync(record) ? JSON.parse(readFileSync(record, 'utf8'))[dir] : undefined);

  // Its own session, so it has no terminal even when the tests run in one: the case a tool call is in.
  const piped = spawnSync(process.execPath, [join(PLUGIN, 'bin', 'guardrails-trust'), '--yes'], {
    cwd: dir, env: cleanEnv(), encoding: 'utf8', input: 'yes\n', detached: true,
  });
  assert.equal(piped.status, 2, 'a yes on stdin is not a confirmation');
  assert.match(piped.stderr, /needs you to confirm at a terminal/);
  assert.match(piped.stderr, /guardrails-trust' --yes/, 'it prints the command for the user to run');
  assert.equal(recorded(), undefined);

  const declined = trustTty(dir, 'no');
  assert.equal(declined.status, 1);
  assert.match(declined.output, /Nothing was trusted/);
  assert.equal(recorded(), undefined);

  const accepted = trustTty(dir, 'yes');
  assert.equal(accepted.status, 0, accepted.output);
  assert.match(accepted.output, /trusted 1 setting/);
  assert.equal(typeof recorded()?.quality_gate, 'string');
});

test('guardrails-trust has nothing to trust with the gate off or no settings file', () => {
  for (const dir of [project({ repo: true }), off]) {
    const got = trustCli(dir, ['--yes']);
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stdout, /nothing to trust/);
  }
});
