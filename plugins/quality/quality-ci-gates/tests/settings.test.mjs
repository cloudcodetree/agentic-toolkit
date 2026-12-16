// A settings file the gates cannot read stops them: it never turns into the defaults, which run no
// checks. gate-run --from refuses an empty or missing command list unless told an empty one is fine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../bin/lib/common.mjs';
import { git, put, repo, run } from './helpers.mjs';

const CONFIG = '.claude/quality-ci-gates.json';

/** A repository whose committed settings file holds `text` as written. */
function withSettings(text) {
  const dir = repo();
  put(dir, CONFIG, text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--no-verify', '-m', 'settings');
  return dir;
}

test('settings: a file JSON cannot parse throws, it never becomes the defaults', () => {
  const dir = withSettings('{ "pre_push": { "commands": ["true"], } }\n');
  assert.throws(() => loadConfig(dir), /quality-ci-gates\.json cannot be read/);
});

test('settings: a value of the wrong type, a list at the top or an empty file throws', () => {
  assert.throws(() => loadConfig(withSettings('{ "pre_push": { "commands": "npm test" } }\n')), /pre_push\.commands should be a list/);
  assert.throws(() => loadConfig(withSettings('["not", "settings"]\n')), /should hold one JSON object/);
  assert.throws(() => loadConfig(withSettings('  \n')), /is empty/);
});

test('settings: no file at all still means the defaults', () => {
  const config = loadConfig(repo());
  assert.equal(config._file, null);
  assert.deepEqual(config.pre_push.commands, []);
});

test('gate-scan and gate-pre-commit stop with exit 2 on a broken settings file', () => {
  const dir = withSettings('{ "content": { "presets": ["private-facts"], } }\n');
  put(dir, 'a.txt', 'x\n');
  git(dir, 'add', '-A');
  const scan = run('gate-scan', ['--staged'], { cwd: dir });
  assert.equal(scan.code, 2, scan.out);
  assert.match(scan.out, /cannot be read/);
  const commit = run('gate-pre-commit', [], { cwd: dir });
  assert.equal(commit.code, 2, commit.out);
  assert.match(commit.out, /cannot be read/);
});

test('gate-run --from: a broken file, no file, a missing key or an empty list is exit 2, never a pass', () => {
  const broken = withSettings('{ "pre_push": { "commands": ["true"], } }\n');
  const r = run('gate-run', ['--from', 'pre_push.commands'], { cwd: broken });
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /cannot be read/);

  const none = run('gate-run', ['--from', 'pre_push.commands'], { cwd: repo() });
  assert.equal(none.code, 2, none.out);
  assert.match(none.out, /no settings file/);

  const missing = run('gate-run', ['--from', 'pre_push.commands'], { cwd: repo({ config: { main_branch: 'main' } }) });
  assert.equal(missing.code, 2, missing.out);
  assert.match(missing.out, /pre_push\.commands is not set in .*quality-ci-gates\.json/);

  const empty = repo({ config: { pre_push: { commands: [] } } });
  const refused = run('gate-run', ['--from', 'pre_push.commands'], { cwd: empty });
  assert.equal(refused.code, 2, refused.out);
  assert.match(refused.out, /pre_push\.commands is empty/);
  const allowed = run('gate-run', ['--from', 'pre_push.commands', '--allow-empty'], { cwd: empty });
  assert.equal(allowed.code, 0, allowed.out);
  assert.match(allowed.out, /is empty: nothing to run/);
});

test('gate-run --from --config reads the named file, so CI can run the base branch\'s list', () => {
  const dir = repo({ config: { pre_push: { commands: ['false'] } } });
  const base = put(repo(), 'base.json', JSON.stringify({ pre_push: { commands: ['true'] } }));
  assert.equal(run('gate-run', ['--from', 'pre_push.commands'], { cwd: dir }).code, 1);
  const r = run('gate-run', ['--from', 'pre_push.commands', '--config', base], { cwd: dir });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /PASS 1 check/);
});
