// git-guard's content scan fails open and loud: when it is skipped or cut short it says so on stderr.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLUGIN, bash, cleanEnv, git, hook, project, put, tempDir } from './harness.mjs';

const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();

// A folder holding one fake `git` script, to put first on the PATH.
function fakeGit(body) {
  const bin = tempDir();
  chmodSync(put(bin, 'git', `#!/bin/sh\n${body}\n`), 0o755);
  return `${bin}:${process.env.PATH}`;
}

// Run git-guard in process with some of its limits lowered, so a test can reach them with small files.
const DRIVER = `
import importlib.util, io, json, sys
spec = importlib.util.spec_from_file_location("git_guard", sys.argv[1])
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
for name, value in json.loads(sys.argv[2]).items():
    setattr(guard, name, value)
sys.stdin = io.StringIO(sys.argv[3])
try:
    guard.body()
except SystemExit:
    pass
`;

function scan(dir, command, limits) {
  const event = JSON.stringify({ session_id: 's', cwd: dir, ...bash(command) });
  const done = spawnSync('python3', ['-I', '-B', '-c', DRIVER, join(PLUGIN, 'hooks/git-guard.py'), JSON.stringify(limits), event], {
    cwd: dir, env: cleanEnv({ CLAUDE_PROJECT_DIR: dir }), encoding: 'utf8',
  });
  return { blocked: done.stdout.includes('"deny"'), stderr: done.stderr };
}

const lines = (count) => Array.from({ length: count }, (_, i) => `line ${i}\n`).join('');

test('a git call with a byte limit still stops at its timeout', () => {
  const dir = project({ repo: true });
  const PATH = fakeGit('case "$*" in *" config "*) exit 1 ;; esac\nexec sleep 30');
  const code = [
    'import json, sys, time',
    `sys.path.insert(0, ${JSON.stringify(join(PLUGIN, 'hooks/lib'))})`,
    'import guardlib',
    'start = time.time()',
    `out = guardlib.git(["diff"], ${JSON.stringify(dir)}, timeout=1, limit=1000)`,
    'print(json.dumps([out, time.time() - start]))',
  ].join('\n');
  const done = spawnSync('python3', ['-I', '-B', '-c', code], { env: cleanEnv({ PATH }), encoding: 'utf8', timeout: 25000 });
  assert.equal(done.status, 0, done.stderr);
  const [out, seconds] = JSON.parse(done.stdout);
  assert.equal(out, null, 'a timed-out call gives no output');
  assert.ok(seconds < 10, `returned after ${seconds.toFixed(1)} s, not when git finished`);
});

test('git-guard says when the content scan could not run', () => {
  const dir = project({ repo: true });
  put(dir, 'notes.txt', 'plain words\n');
  git(dir, 'add', 'notes.txt');
  const PATH = fakeGit(`for a; do [ "$a" = "-U0" ] && exit 1; done\nexec '${realGit}' "$@"`);
  const got = hook('git-guard', bash('git commit -m notes'), { dir, env: { PATH } });
  assert.equal(got.decision, 'allow');
  assert.match(got.stderr, /git-guard: the content scan of the staged changes could not run .* not checked for secret-shaped strings/);
});

test('git-guard says when the content scan reads only part of the diff', () => {
  const dir = project({ repo: true });
  put(dir, 'notes.txt', lines(50));
  git(dir, 'add', 'notes.txt');
  const cut = scan(dir, 'git commit -m notes', { DIFF_LIMIT: 100 });
  assert.equal(cut.blocked, false);
  assert.match(cut.stderr, /content scan read only the first 100 bytes of the staged changes\. The rest was not checked/);
  const whole = scan(dir, 'git commit -m notes', {});
  assert.equal(whole.stderr, '', 'a diff under the limit is scanned with no message');
});

test('git-guard says when the content scan leaves new files unread', () => {
  const dir = project({ repo: true });
  for (const name of ['a.txt', 'b.txt', 'c.txt']) put(dir, name, 'plain words\n');
  const capped = scan(dir, 'git add a.txt b.txt c.txt && git commit -m new', { NEW_FILES_LIMIT: 1 });
  assert.equal(capped.blocked, false);
  assert.match(capped.stderr, /content scan read 1 of 3 new files\. The other 2 were not checked/);

  const budget = scan(dir, 'git add a.txt b.txt c.txt && git commit -m new', { DIFF_LIMIT: 20 });
  assert.match(budget.stderr, /content scan read 1 of 3 new files\. The other 2 were not checked/);

  const big = scan(dir, 'git add a.txt && git commit -m new', { FILE_LIMIT: 5 });
  assert.match(big.stderr, /content scan read only the first 5 bytes of new file 'a\.txt'\. The rest was not checked/);

  const all = scan(dir, 'git add a.txt b.txt c.txt && git commit -m new', {});
  assert.equal(all.stderr, '', 'new files under every limit are scanned with no message');
});

test('git-guard does not count a new file it could not open as read', () => {
  const dir = project({ repo: true });
  symlinkSync('missing-target.txt', join(dir, 'link.txt'));
  const got = scan(dir, 'git add link.txt && git commit -m link', {});
  assert.equal(got.blocked, false);
  assert.match(got.stderr, /content scan read 0 of 1 new files\. The other 1 were not checked/);
});
