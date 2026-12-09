// Every hook fails open and loud: a missing interpreter, unreadable input or a broken settings
// file prints one line and never blocks. Rules that are on by default stay on.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLUGIN, bash, hook, project, put, tempDir, write } from './harness.mjs';

const ALWAYS = ['secrets-guard', 'git-guard', 'path-guard', 'memory-nudge'];
const OPT_IN = ['token-guard', 'quality-gate', 'audit-log'];
const accessKey = ['AKIA', 'Q7RT2MNB5VXL9DKW'].join('');

// A PATH with nothing on it: no python3. The launcher itself needs no external command.
const emptyPath = tempDir();
const bare = (dir, extra = {}) => ({ dir, bare: true, env: { PATH: emptyPath, CLAUDE_PROJECT_DIR: dir, ...extra } });

test('with no python3 every hook lets the call through and says so', () => {
  const dir = project({ repo: true, settings: {} });
  for (const name of [...ALWAYS, ...OPT_IN]) {
    const got = hook(name, bash('git push --force origin main'), bare(dir));
    assert.equal(got.status, 0, name);
    assert.equal(got.decision, 'allow', name);
    assert.equal(got.stdout, '', name);
    assert.match(got.stderr, new RegExp(`^guardrails/${name}: python3 was not found, so nothing was checked\\.`), name);
    assert.equal(got.stderr.trim().split('\n').length, 1, 'one line');
  }
});

test('with no python3 the session is told at start that no guard is running', () => {
  const got = hook('session-context', { hook_event_name: 'SessionStart' }, bare(project()));
  assert.equal(got.status, 0);
  assert.match(got.stdout, /^\[guardrails\] python3 was not found, so no guard is running in this session\./);
});

test('an opt-in hook with no settings file exits before it needs an interpreter', () => {
  const dir = project();
  for (const name of OPT_IN) {
    const got = hook(name, bash('ls'), bare(dir));
    assert.equal(got.status, 0, name);
    assert.equal(got.stderr, '', name);
    assert.equal(got.stdout, '', name);
  }
});

test('unreadable hook input lets the call through and says so', () => {
  const dir = project({ settings: { token_guard: { enabled: true }, audit_log: { enabled: true }, quality_gate: { enabled: true, command: 'exit 1' } } });
  for (const name of [...ALWAYS, ...OPT_IN]) {
    for (const input of ['', 'not json', '[1, 2]', '"text"']) {
      const got = hook(name, input, { dir });
      assert.equal(got.status, 0, `${name} ${input}`);
      assert.equal(got.decision, 'allow', `${name} ${input}`);
      assert.match(got.stderr, new RegExp(`^guardrails/${name}: `), `${name} ${input}`);
    }
  }
});

test('an event with missing or odd fields is allowed without a crash', () => {
  const dir = project({ settings: { token_guard: { enabled: true } } });
  const odd = [
    {},
    { tool_name: 'Bash' },
    { tool_name: 'Bash', tool_input: null },
    { tool_name: 'Bash', tool_input: { command: 42 } },
    { tool_name: 'Write', tool_input: { file_path: 7, content: ['x'] } },
    { tool_name: 'Edit', tool_input: 'text' },
    { tool_name: 'Read', tool_input: { file_path: null } },
    { tool_name: 42, tool_input: {} },
    { tool_name: 'Bash', tool_input: { command: 'echo ok' }, cwd: '/no/such/folder/here' },
  ];
  for (const name of [...ALWAYS, 'token-guard']) {
    for (const event of odd) {
      const got = hook(name, JSON.stringify(event), { dir });
      assert.equal(got.status, 0, `${name} ${JSON.stringify(event)}`);
      assert.equal(got.decision, 'allow', `${name} ${JSON.stringify(event)}`);
      assert.doesNotMatch(got.stderr, /internal error/, `${name} ${JSON.stringify(event)}`);
    }
  }
});

test('a broken settings file is reported and the default blocks stay on', () => {
  const dir = project({ repo: true, settings: '{ "secrets_guard": { "enabled": false ' });
  const secret = hook('secrets-guard', write(join(dir, 'a.js'), accessKey), { dir });
  assert.equal(secret.decision, 'block');
  assert.match(secret.stderr, /guardrails\/secrets-guard: \.claude\/quality-guardrails\.json could not be read/);

  const push = hook('git-guard', bash('git push -f origin main'), { dir });
  assert.equal(push.decision, 'block');
  const production = hook('path-guard', write(join(dir, '.env.production')), { dir });
  assert.equal(production.decision, 'block');
  const agent = hook('token-guard', { tool_name: 'Agent', tool_input: {} }, { dir });
  assert.equal(agent.decision, 'allow', 'an opt-in guard stays off');
});

test('a setting of the wrong type keeps its default and is reported', () => {
  const dir = project({ settings: { secrets_guard: { enabled: 'no', allow_paths: '*' }, extra: 1 } });
  const got = hook('secrets-guard', write(join(dir, 'a.js'), accessKey), { dir });
  assert.equal(got.decision, 'block');
  assert.match(got.stderr, /'secrets_guard\.enabled' must be true or false, the default is kept/);
  assert.match(got.stderr, /'secrets_guard\.allow_paths' must be a list of strings, the default is kept/);
  assert.match(got.stderr, /unknown key 'extra' is ignored/);
});

test('settings that are not an object are reported and defaults apply', () => {
  const dir = project({ settings: '[]' });
  const got = hook('secrets-guard', write(join(dir, 'a.js'), accessKey), { dir });
  assert.equal(got.decision, 'block');
  assert.match(got.stderr, /must hold a JSON object/);
});

test('a hook name the launcher does not know lets the call through and says so', () => {
  const got = hook('no-such-guard', bash('ls'), { dir: project() });
  assert.equal(got.status, 0);
  assert.match(got.stderr, /no hook named 'no-such-guard'/);
});

test('without CLAUDE_PROJECT_DIR the project is the git top level of the session folder', () => {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME || emptyPath };
  const repo = project({ repo: true, settings: { secrets_guard: { enabled: false } } });
  put(repo, 'src/keep.txt');
  const inRepo = hook('secrets-guard', write(join(repo, 'src/a.js'), accessKey), { dir: repo, cwd: join(repo, 'src'), bare: true, env });
  assert.equal(inRepo.decision, 'allow', 'the settings file at the top level turned the guard off');

  const folder = project({ settings: { secrets_guard: { enabled: false } } });
  put(folder, 'src/keep.txt');
  const inFolder = hook('secrets-guard', write(join(folder, 'src/a.js'), accessKey), { dir: folder, cwd: join(folder, 'src'), bare: true, env });
  assert.equal(inFolder.decision, 'block', 'outside a repository the session folder is the project, so defaults apply');
});

test('the hooks write nothing into the plugin folder', () => {
  const dir = project({ repo: true });
  hook('secrets-guard', write(join(dir, 'a.js'), 'x'), { dir });
  hook('git-guard', bash('git status'), { dir });
  hook('path-guard', bash('echo x > a'), { dir });
  const found = [];
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === '__pycache__' || entry.name.endsWith('.pyc')) found.push(join(folder, entry.name));
      else if (entry.isDirectory()) walk(join(folder, entry.name));
    }
  };
  walk(PLUGIN);
  assert.deepEqual(found, []);
  assert.equal(existsSync(join(PLUGIN, '.claude')), false);
});
