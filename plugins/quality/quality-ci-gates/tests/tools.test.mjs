// gate-review by hand, gate-autopush, gate-status, gate-doctor and gate-ci-pause.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { git, put, repo, run, standIns, tempDir, withClaude } from './helpers.mjs';

test('review: the model follows the paths, the diff arrives as marked data, a missing prompt file blocks', () => {
  const dir = repo({ config: { review: { strong_paths: ['engine/*'] } } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'engine/mix.c', 'int mix;\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'engine');
  const seen = path.join(tempDir(), 'message');
  const args = path.join(tempDir(), 'args');
  const PATH = withClaude(`cat > ${seen}; printf '%s\\n' "$@" > ${args}; echo "VERDICT: pass with fixes"`);
  const r = run('gate-review', [`${base}..HEAD`], { cwd: dir, extraEnv: { PATH } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /\[gate-review\] VERDICT: pass with fixes/);
  const argv = readFileSync(args, 'utf8');
  assert.match(argv, /^--model\nopus$/m);
  assert.match(argv, /^You review a range of commits/m);
  assert.match(argv, /^--strict-mcp-config$/m);
  const message = readFileSync(seen, 'utf8');
  assert.match(message, /=== BEGIN UNTRUSTED CONTENT: git diff /);
  assert.match(message, /\+int mix;/);
  put(dir, '.claude/quality-ci-gates.json', JSON.stringify({ review: { prompt_file: '.claude/agents/reviewer.md' } }));
  const missing = run('gate-review', [`${base}..HEAD`], { cwd: dir, extraEnv: { PATH } });
  assert.equal(missing.code, 1);
  assert.match(missing.out, /prompt_file .* is not in the reviewed commit/);
});

test('review: a diff too long for the message goes in a file beside the reviewer, never to a shell', () => {
  const dir = repo({ config: { review: { max_diff_chars: 10 } } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'a.js', 'export const longer = 1;\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a');
  const rec = tempDir();
  const PATH = withClaude(`cat > ${rec}/message; cat changes.diff > ${rec}/diff; pwd -P > ${rec}/cwd; echo "VERDICT: pass"`);
  const r = run('gate-review', [`${base}..HEAD`], { cwd: dir, extraEnv: { PATH } });
  assert.equal(r.code, 0, r.out);
  const message = readFileSync(path.join(rec, 'message'), 'utf8');
  assert.match(message, /too long to include/);
  assert.ok(!/git (diff|log)/.test(message.replace(/UNTRUSTED CONTENT: git [a-z]+/g, '')), 'no git command to run');
  assert.match(readFileSync(path.join(rec, 'diff'), 'utf8'), /\+export const longer = 1;/);
  assert.ok(!existsSync(readFileSync(path.join(rec, 'cwd'), 'utf8').trim()), 'the reviewer\'s folder is removed after');
});

test('review: a block_on list that includes "pass with fixes" blocks on it', () => {
  const dir = repo({ config: { review: { block_on: ['fail', 'pass with fixes'] } } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'a.js', '1\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a');
  const r = run('gate-review', [`${base}..HEAD`], { cwd: dir, extraEnv: { PATH: withClaude('cat >/dev/null; echo "VERDICT: pass with fixes"') } });
  assert.equal(r.code, 1);
});

function diverged() {
  const dir = repo({ origin: true, config: { autopush: { enabled: true, delay_minutes: 0 } } });
  const other = path.join(tempDir(), 'other');
  git(path.dirname(other), 'clone', '-q', path.join(dir, '..', 'origin.git'), other);
  return { dir, other };
}

test('autopush sync: a fast-forward, nothing to push, a merge of the remote, and a conflict', () => {
  const { dir, other } = diverged();
  put(dir, 'mine.txt', '1\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'mine');
  const head = git(dir, 'rev-parse', 'HEAD');
  assert.equal(run('gate-autopush', ['sync', head], { cwd: dir }).out.trim(), head);
  assert.equal(run('gate-autopush', ['sync', 'HEAD~1'], { cwd: dir }).out.trim(), '', 'already on the remote');
  put(other, 'theirs.txt', '1\n'); git(other, 'add', '-A'); git(other, 'commit', '-q', '-m', 'theirs'); git(other, 'push', '-q', 'origin', 'main');
  const merged = run('gate-autopush', ['sync', head], { cwd: dir });
  assert.equal(merged.code, 0, merged.out);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), merged.out.trim());
  assert.ok(existsSync(path.join(dir, 'theirs.txt')));
  put(other, 'mine.txt', 'theirs\n'); git(other, 'add', '-A'); git(other, 'commit', '-q', '-m', 'clash'); git(other, 'push', '-q', 'origin', 'main');
  put(dir, 'mine.txt', 'ours\n'); git(dir, 'commit', '-q', '-am', 'ours');
  const clash = run('gate-autopush', ['sync', 'HEAD'], { cwd: dir });
  assert.equal(clash.code, 2);
  assert.match(clash.out, /conflict in mine\.txt/);
});

async function waitFor(file, pattern, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (existsSync(file) && pattern.test(readFileSync(file, 'utf8'))) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

test('autopush: off by default, pushes in the background when on, never from a worktree branch', async () => {
  const off = repo({ origin: true });
  assert.equal(run('gate-autopush', ['schedule'], { cwd: off }).out, '');
  const { dir } = diverged();
  put(dir, 'a.txt', '1\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a');
  assert.match(run('gate-autopush', ['schedule'], { cwd: dir }).out, /autopush of main started/);
  const log = path.join(git(dir, 'rev-parse', '--path-format=absolute', '--git-dir'), 'quality-ci-gates/autopush.log');
  assert.ok(await waitFor(log, /\[autopush\] pushed main/), 'the background push lands in the log');
  assert.equal(git(dir, 'rev-parse', 'origin/main'), git(dir, 'rev-parse', 'HEAD'));
  git(dir, 'checkout', '-q', '-b', 'worktree-x');
  assert.match(run('gate-autopush', ['schedule'], { cwd: dir }).out, /worktree branch worktree-x: no autopush/);
  assert.equal(run('gate-autopush', ['schedule'], { cwd: dir, extraEnv: { NO_AUTOPUSH: '1' } }).out, '');
});

test('autopush and status: a newer commit cancels the waiting push; --flush pushes now and reports', () => {
  const dir = repo({ origin: true, config: { autopush: { enabled: true, delay_minutes: 30 } } });
  put(dir, 'a.txt', '1\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a');
  assert.match(run('gate-autopush', ['schedule'], { cwd: dir }).out, /in 30 min/);
  const pidFile = path.join(git(dir, 'rev-parse', '--path-format=absolute', '--git-dir'), 'quality-ci-gates/autopush.pid');
  const first = Number(readFileSync(pidFile, 'utf8'));
  run('gate-autopush', ['schedule'], { cwd: dir });
  const second = Number(readFileSync(pidFile, 'utf8'));
  assert.notEqual(first, second);
  assert.throws(() => process.kill(first, 0), 'the older waiting push is gone');
  assert.match(run('gate-status', [], { cwd: dir }).out, /an autopush is waiting/);
  const flush = run('gate-status', ['--flush'], { cwd: dir });
  assert.equal(flush.code, 0, flush.out);
  assert.match(flush.out, /\[autopush\] pushed main/);
  assert.throws(() => process.kill(second, 0), 'the flush cancelled the waiting push');
  const status = run('gate-status', [], { cwd: dir });
  assert.match(status.out, /=== .* autopush main/);
  assert.match(status.out, /\[autopush\] pushed main/);
});

test('doctor: a Node floor above this one, a missing tool and unset hooks are reported', () => {
  const dir = repo({ config: { review: { enabled: false }, doctor: { tools: [{ cmd: 'no-such-tool-here', why: 'formats C++' }, { cmd: 'git', min: '1.0' }] } }, files: { 'package.json': JSON.stringify({ engines: { node: '>=999' } }) } });
  const r = run('gate-doctor', [], { cwd: dir });
  assert.equal(r.code, 1);
  assert.match(r.out, /MISSING {2}node .* is below 999 \(package\.json engines\.node\)/);
  assert.match(r.out, /MISSING {2}no-such-tool-here is not on PATH \(formats C\+\+\)/);
  assert.match(r.out, /warn {5}core\.hooksPath is not set/);
  assert.match(r.out, /ok {7}git /);
  const fine = repo({ config: { review: { enabled: false } }, files: { '.nvmrc': '18\n' } });
  assert.equal(run('gate-doctor', [], { cwd: fine }).code, 0);
});

test('doctor: core.hooksPath pointing anywhere but .githooks is a warning, .githooks itself is ok', () => {
  const dir = repo({ config: { review: { enabled: false } } });
  for (const hook of ['pre-commit', 'commit-msg', 'pre-push']) {
    put(dir, `.githooks/${hook}`, '#!/bin/sh\n');
    put(dir, `.other-hooks/${hook}`, '#!/bin/sh\n');
  }
  git(dir, 'config', 'core.hooksPath', '.other-hooks');
  const elsewhere = run('gate-doctor', [], { cwd: dir });
  assert.match(elsewhere.out, /warn {5}core\.hooksPath is \.other-hooks, not \.githooks/);
  git(dir, 'config', 'core.hooksPath', '.githooks');
  const home = run('gate-doctor', [], { cwd: dir });
  assert.ok(!/warn {5}core\.hooksPath/.test(home.out), home.out);
  git(dir, 'config', 'core.hooksPath', path.join(dir, '.githooks'));
  assert.ok(!/warn {5}core\.hooksPath/.test(run('gate-doctor', [], { cwd: dir }).out), 'an absolute path to .githooks is the same folder');
});

test('doctor: a settings file it cannot read is reported as MISSING, and the rest still runs', () => {
  const dir = repo();
  put(dir, '.claude/quality-ci-gates.json', '{ "review": { "enabled": false }, }\n');
  const r = run('gate-doctor', [], { cwd: dir });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /MISSING {2}settings: .*cannot be read/);
  assert.match(r.out, /ok {7}git /);
});

test('dep merge: the CI step reads its inputs from the environment and writes merge=true|false', () => {
  const dir = repo();
  const tmp = tempDir();
  const base = path.join(tmp, 'base.json'); const head = path.join(tmp, 'head.json'); const output = path.join(tmp, 'output');
  put(tmp, 'base.json', JSON.stringify({ packages: { 'node_modules/x': { version: '1.2.3' } } }));
  put(tmp, 'head.json', JSON.stringify({ packages: { 'node_modules/x': { version: '1.2.4' } } }));
  const inputs = { PR_AUTHOR: 'dependabot[bot]', PR_BRANCH: 'dependabot/npm_and_yarn/x-1.2.4', PR_TITLE: 'chore: bump x from 1.2.3 to 1.2.4',
    PR_COMMITS: JSON.stringify({ author: 'dependabot[bot]', committer: 'web-flow', verified: true }), PR_FILES: 'package-lock.json\npackage.json',
    PR_BASE_LOCK: base, PR_HEAD_LOCK: head, GITHUB_OUTPUT: output };
  const r = run('gate-dep-merge', [], { cwd: dir, extraEnv: inputs });
  assert.equal(r.code, 0);
  assert.match(r.out, /\[gate-dep-merge\] merge: x stays on 1\.x/);
  assert.equal(readFileSync(output, 'utf8'), 'merge=true\n');
  const held = run('gate-dep-merge', [], { cwd: dir, extraEnv: { ...inputs, PR_TITLE: 'chore: bump x from 1.2.3 to 2.0.0' } });
  assert.match(held.out, /leave open: x 1 to 2 is a major update/);
  assert.equal(readFileSync(output, 'utf8'), 'merge=true\nmerge=false\n');
});

test('ci pause: only active workflows not kept are turned off, and resume turns back on exactly those', () => {
  const dir = repo({ config: { ci_pause: { keep: ['CLA'] } } });
  const calls = path.join(tempDir(), 'calls');
  const bin = standIns({ gh: `echo "$*" >> ${calls}
case "$1 $2" in
  "workflow list") printf 'CI\\tactive\\t1\\nNightly\\tdisabled_manually\\t2\\nCLA\\tactive\\t3\\n' ;;
esac
exit 0` });
  const PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  const p = run('gate-ci-pause', ['pause'], { cwd: dir, extraEnv: { PATH } });
  assert.equal(p.code, 0, p.out);
  assert.match(p.out, /disabled CI/);
  assert.match(p.out, /Nightly was not active/);
  assert.match(p.out, /CLA: kept on/);
  assert.equal(run('gate-ci-pause', ['resume'], { cwd: dir, extraEnv: { PATH } }).code, 0);
  const log = readFileSync(calls, 'utf8');
  assert.match(log, /^workflow disable CI$/m);
  assert.match(log, /^workflow enable CI$/m);
  assert.ok(!/(disable|enable) (CLA|Nightly)/.test(log));
  assert.match(run('gate-ci-pause', ['resume'], { cwd: dir, extraEnv: { PATH } }).out, /nothing recorded/);
});
