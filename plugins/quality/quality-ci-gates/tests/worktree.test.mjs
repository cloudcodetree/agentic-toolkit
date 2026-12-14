// gate-worktree and the SessionStart hook, on real repositories with linked worktrees. Landing by
// pull request runs the installed push gate with a stand-in reviewer and a stand-in gh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { BIN, env, git, PLUGIN, put, repo, run, standIns, tempDir } from './helpers.mjs';

const PASS = 'cat >/dev/null; echo "VERDICT: pass"';
const wt = (dir, name, ...extra) => {
  const at = path.join(dir, '.claude/worktrees', name);
  git(dir, 'worktree', 'add', '-q', ...extra, '-b', `worktree-${name}`, at);
  return at;
};
const gw = (cwd, args, extraEnv = {}) => run('gate-worktree', args, { cwd, extraEnv });

function project(config = {}) {
  const dir = repo({
    config,
    origin: true,
    files: { '.gitignore': 'node_modules\n.claude/worktrees\nlocal.settings\nbuild-*\n', '.claude/settings.json': JSON.stringify({ worktree: { symlinkDirectories: ['node_modules'] } }), '.worktreeinclude': 'local.settings\n' },
  });
  put(dir, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
  put(dir, 'local.settings', 'mine\n');
  return dir;
}

test('setup: shared folders are linked, listed files copied; --check agrees; the main checkout needs nothing', () => {
  const dir = project();
  const w = wt(dir, 'a');
  const r = gw(w, ['setup']);
  assert.equal(r.code, 0, r.out);
  assert.ok(lstatSync(path.join(w, 'node_modules')).isSymbolicLink());
  assert.equal(readFileSync(path.join(w, 'local.settings'), 'utf8'), 'mine\n');
  assert.equal(gw(w, ['setup', '--check']).code, 0);
  assert.equal(git(w, 'status', '--porcelain'), '', 'the link is ignored, so status stays clean');
  assert.match(gw(dir, ['setup']).out, /main checkout: nothing to link/);
});

test('setup: a linked folder git does not ignore is named, with the fix', () => {
  const dir = project();
  put(dir, '.gitignore', 'node_modules/\n.claude/worktrees\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'slash');
  const w = wt(dir, 'slash');
  const r = gw(w, ['setup']);
  assert.match(r.out, /node_modules is linked but git does not ignore it.*add "node_modules" without a trailing slash/);
  put(w, '.gitignore', 'node_modules\n.claude/worktrees\n');
  assert.doesNotMatch(gw(w, ['setup']).out, /does not ignore/);
});

test('setup: a .worktreeinclude entry that leaves the main checkout is refused and named', () => {
  const dir = project();
  const outside = put(path.dirname(dir), 'id_key', 'secret\n');
  symlinkSync(outside, path.join(dir, 'linked.key'));
  mkdirSync(path.join(dir, 'sub'));
  const w = wt(dir, 'i');
  put(w, '.worktreeinclude', ['local.settings', '../id_key', outside, 'sub/../local.settings', 'linked.key', ''].join('\n'));
  const r = gw(w, ['setup']);
  assert.equal(r.code, 1, r.out);
  for (const entry of ['../id_key', outside, 'sub/../local.settings', 'linked.key']) {
    assert.equal(r.out.split('\n').filter((l) => l.includes(`.worktreeinclude entry ${entry}:`)).length, 1, `one line names ${entry}\n${r.out}`);
  }
  assert.ok(!existsSync(path.join(path.dirname(w), 'id_key')), 'nothing copied beside the worktree');
  assert.ok(!existsSync(path.join(w, 'linked.key')), 'a link out of the checkout is not copied');
  assert.equal(readFileSync(path.join(w, 'local.settings'), 'utf8'), 'mine\n', 'a plain entry is still copied');
});

test('setup: a real folder with files is named and left; a detached checkout gets nothing', () => {
  const dir = project();
  const w = wt(dir, 'b');
  put(w, 'node_modules/own/file.js', 'x\n');
  const r = gw(w, ['setup']);
  assert.equal(r.code, 1);
  assert.match(r.out, /node_modules is a real folder with files/);
  const detached = path.join(tempDir(), 'review');
  git(dir, 'worktree', 'add', '-q', '--detach', detached, 'HEAD');
  const d = gw(detached, ['setup']);
  assert.equal(d.code, 1);
  assert.match(d.out, /detached HEAD/);
  assert.ok(!existsSync(path.join(detached, 'node_modules')));
});

test('setup: a submodule is linked to the main checkout\'s copy and marked skip-worktree', () => {
  const root = tempDir();
  const sub = path.join(root, 'sub');
  mkdirSync(sub);
  git(sub, 'init', '-q', '-b', 'main');
  put(sub, 'lib.c', 'int x;\n');
  git(sub, 'add', '-A'); git(sub, 'commit', '-q', '-m', 'sub');
  const dir = project();
  spawnSync('git', ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'vendor/sub'], { cwd: dir, env: env() });
  git(dir, 'commit', '-q', '-m', 'submodule');
  const w = wt(dir, 'c');
  assert.equal(gw(w, ['setup']).code, 0);
  assert.ok(lstatSync(path.join(w, 'vendor/sub')).isSymbolicLink());
  assert.match(git(w, 'ls-files', '-v', 'vendor/sub'), /^S /);
  assert.equal(git(w, 'config', '--get', 'fetch.recurseSubmodules'), 'false');
  assert.equal(spawnSync('git', ['status', '--porcelain'], { cwd: w, env: env() }).status, 0);
});

test('land --local: rebased onto main and main fast-forwarded; a busy main checkout stops it', () => {
  const dir = project({ worktree: { clear_after_land: ['build-*'] } });
  const w = wt(dir, 'd');
  put(w, 'feature.txt', 'f\n');
  git(w, 'add', '-A'); git(w, 'commit', '-q', '-m', 'feature');
  mkdirSync(path.join(w, 'build-out'));
  put(dir, '.worktreeinclude', 'edited in main\n');
  const busy = gw(w, ['land', '--local']);
  assert.equal(busy.code, 1);
  assert.match(busy.out, /main checkout has uncommitted changes/);
  git(dir, 'checkout', '-q', '.worktreeinclude');
  const r = gw(w, ['land', '--local']);
  assert.equal(r.code, 0, r.out);
  assert.equal(git(dir, 'log', '-1', '--format=%s', 'main'), 'feature');
  assert.ok(!existsSync(path.join(w, 'build-out')), 'an ignored build folder is cleared after landing');
  assert.match(gw(w, ['land', '--local']).out, /nothing new/);
});

/** A stand-in gh over a bare origin. `late` pushes one more commit to the branch just after merging. */
function ghStandIn(origin, { late = false } = {}) {
  const state = tempDir('gh-state-');
  const push = late ? `
              b="refs/heads/$(cat "${state}/branch")"
              c=$(echo late | git --git-dir="${origin}" commit-tree "$b^{tree}" -p "$b") && git --git-dir="${origin}" update-ref "$b" "$c" || exit 1` : '';
  const bin = standIns({ gh: `
case "$1 $2" in
  "auth status") exit 0 ;;
  "pr list") [ -f "${state}/pr" ] && cat "${state}/pr"; exit 0 ;;
  "pr create") while [ $# -gt 0 ]; do [ "$1" = --head ] && echo "$2" > "${state}/branch"; shift; done
               echo "1 https://example.invalid/pr/1" > "${state}/pr"; exit 0 ;;
  "pr merge") git --git-dir="${origin}" update-ref refs/heads/main "refs/heads/$(cat "${state}/branch")" && rm "${state}/pr" || exit 1${push}
              exit 0 ;;
esac
exit 1` });
  return { bin, state };
}

function hookedProject() {
  const dir = project();
  spawnSync(process.execPath, [path.join(PLUGIN, 'skills/set-up-ci-gates/scripts/install.mjs'), '--hooks', '--apply', '--hooks-path'], { cwd: dir, env: env() });
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '--no-verify', '-m', 'hooks'); git(dir, 'push', '-q', '--no-verify', 'origin', 'main');
  return dir;
}

test('land: merged by pull request only on the gate\'s own pass line for this commit', () => {
  const dir = hookedProject();
  const origin = path.join(dir, '..', 'origin.git');
  const { bin } = ghStandIn(origin);
  const w = wt(dir, 'e');
  put(w, 'feature.js', 'export const f = 1;\n');
  git(w, 'add', '-A'); git(w, 'commit', '-q', '--no-verify', '-m', 'feature');
  const PATH = `${bin}${path.delimiter}${process.env.PATH}`;
  const skipped = gw(w, ['land'], { PATH, QUALITY_CI_GATES_BIN: BIN, SKIP_REVIEW: '1' });
  assert.equal(skipped.code, 1, skipped.out);
  assert.match(skipped.out, /printed no pass line .* is open, not merged/);
  assert.notEqual(git(dir, 'rev-parse', 'origin/main'), git(w, 'rev-parse', 'HEAD'));
  const r = gw(w, ['land'], { PATH: `${standIns({ claude: PASS })}${path.delimiter}${PATH}`, QUALITY_CI_GATES_BIN: BIN });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /1 commit\(s\) from worktree-e merged/);
  assert.equal(git(dir, 'rev-parse', 'main'), git(w, 'rev-parse', 'HEAD'), 'the main checkout followed');
  assert.match(r.out, /remote branch worktree-e deleted/);
  assert.equal(spawnSync('git', ['--git-dir', origin, 'rev-parse', '--verify', '-q', 'refs/heads/worktree-e'], { env: env() }).status, 1, 'the merged branch is gone from the remote');
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '-q', 'refs/remotes/origin/worktree-e'], { cwd: dir, env: env() }).status, 1, 'and from the tracking refs');
});

test('land: a commit pushed to the branch after the merge keeps the remote branch', () => {
  const dir = hookedProject();
  const origin = path.join(dir, '..', 'origin.git');
  const { bin } = ghStandIn(origin, { late: true });
  const w = wt(dir, 'late');
  put(w, 'feature.js', 'export const f = 1;\n');
  git(w, 'add', '-A'); git(w, 'commit', '-q', '--no-verify', '-m', 'feature');
  const merged = git(w, 'rev-parse', 'HEAD');
  const r = gw(w, ['land'], { PATH: `${standIns({ claude: PASS })}${path.delimiter}${bin}${path.delimiter}${process.env.PATH}`, QUALITY_CI_GATES_BIN: BIN });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /remote branch worktree-late kept: it moved after the merge/);
  const tip = spawnSync('git', ['--git-dir', origin, 'rev-parse', 'refs/heads/worktree-late'], { env: env(), encoding: 'utf8' }).stdout.trim();
  assert.ok(tip && tip !== merged, 'the late commit is still on the remote');
});

test('remove: uncommitted work and unlanded branches are kept; landed ones go', () => {
  const dir = project();
  const w = wt(dir, 'f');
  put(w, 'wip.txt', 'x\n');
  const dirty = gw(dir, ['remove', w]);
  assert.equal(dirty.code, 1);
  assert.match(dirty.out, /uncommitted changes/);
  git(w, 'add', '-A'); git(w, 'commit', '-q', '-m', 'wip');
  const kept = gw(dir, ['remove', w]);
  assert.equal(kept.code, 1);
  assert.match(kept.out, /branch worktree-f kept/);
  assert.ok(!existsSync(w));
  const w2 = wt(dir, 'g');
  assert.equal(gw(dir, ['remove', w2]).code, 0);
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '-q', 'worktree-g'], { cwd: dir, env: env() }).status, 1);
});

test('remove: a branch merged on the host, fetched but not pulled, counts as landed', () => {
  const dir = project();
  const origin = path.join(dir, '..', 'origin.git');
  const w = wt(dir, 'hosted');
  put(w, 'x.txt', 'x\n'); git(w, 'add', '-A'); git(w, 'commit', '-q', '--no-verify', '-m', 'hosted');
  git(w, 'push', '-q', '--no-verify', 'origin', 'worktree-hosted');
  spawnSync('git', ['--git-dir', origin, 'update-ref', 'refs/heads/main', 'refs/heads/worktree-hosted'], { env: env() });
  git(dir, 'fetch', '-q', 'origin');
  const r = gw(dir, ['remove', w]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /branch worktree-hosted deleted \(on origin\/main\)/);
});

test('sweep: only idle worktrees whose branch main already holds', () => {
  const dir = project();
  const idle = wt(dir, 'idle');
  const fresh = wt(dir, 'fresh');
  const busy = wt(dir, 'busy');
  put(busy, 'x.txt', 'x\n'); git(busy, 'add', '-A'); git(busy, 'commit', '-q', '-m', 'unlanded');
  const old = new Date(Date.now() - 48 * 3600_000);
  for (const w of [idle, busy]) utimesSync(path.join(git(w, 'rev-parse', '--path-format=absolute', '--git-dir'), 'logs/HEAD'), old, old);
  const r = gw(dir, ['sweep']);
  assert.equal(r.code, 0);
  assert.match(r.out, /swept idle/);
  assert.ok(!existsSync(idle));
  assert.ok(existsSync(fresh) && existsSync(busy));
});

test('remove: ignored files that may be work stop it; copies, links and build folders do not', () => {
  const dir = project({ worktree: { clear_after_land: ['build-*'] } });
  const w = wt(dir, 'env');
  put(w, 'local.settings', 'edited here\n');
  put(w, 'build-out/app.js', 'x\n');
  symlinkSync(path.join(dir, 'node_modules'), path.join(w, 'node_modules'));
  const r = gw(dir, ['remove', w]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /would be lost: local\.settings\. Copy out what you need, then --discard/);
  assert.ok(existsSync(w));
  put(w, 'local.settings', 'mine\n');
  assert.equal(gw(dir, ['remove', w]).code, 0, 'a file identical to the main checkout\'s copy is not work');
  assert.ok(existsSync(path.join(dir, 'node_modules/pkg/index.js')), 'the linked folder\'s target stays');
  const w2 = wt(dir, 'env2');
  put(w2, 'local.settings', 'edited here\n');
  assert.equal(gw(dir, ['remove', '--discard', w2]).code, 0);
  assert.ok(!existsSync(w2));
});

test('remove: a copy counts only against a regular file in main; a folder is judged by its files', () => {
  const dir = project();
  put(dir, '.gitignore', 'node_modules\n.claude/worktrees\nlocal.settings\nbuild-*\n.local/\n');
  git(dir, 'commit', '-q', '-am', 'ignore .local');
  put(dir, '.local/config', 'shared\n');
  const folder = wt(dir, 'folder');
  put(folder, '.local/config', 'shared\n');
  assert.equal(gw(dir, ['remove', folder]).code, 0, 'an ignored folder holding only copies is not work');
  const linked = wt(dir, 'linked');
  put(linked, 'local.settings', 'the only copy\n');
  rmSync(path.join(dir, 'local.settings'));
  symlinkSync(path.join(linked, 'local.settings'), path.join(dir, 'local.settings'));
  const r = gw(dir, ['remove', linked]);
  assert.equal(r.code, 1, 'a main-side link to the file is not a copy');
  assert.match(r.out, /would be lost: local\.settings/);
  rmSync(path.join(dir, 'local.settings'));
  mkdirSync(path.join(dir, 'local.settings'));
  const odd = gw(dir, ['remove', linked]);
  assert.equal(odd.code, 1, 'a folder where main has the file is work, not a crash');
  assert.match(odd.out, /would be lost: local\.settings/);
});

test('sweep: a worktree on a branch without the session prefix is never touched', () => {
  const dir = project();
  const other = path.join(dir, '.claude/worktrees', 'other');
  git(dir, 'worktree', 'add', '-q', '-b', 'feature-x', other);
  const old = new Date(Date.now() - 48 * 3600_000);
  utimesSync(path.join(git(other, 'rev-parse', '--path-format=absolute', '--git-dir'), 'logs/HEAD'), old, old);
  assert.equal(gw(dir, ['sweep']).code, 0);
  assert.ok(existsSync(other));
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '-q', 'feature-x'], { cwd: dir, env: env() }).status, 0);
});

test('sweep: an idle landed worktree holding ignored work is kept and named', () => {
  const dir = project({ worktree: { clear_after_land: ['build-*'] } });
  const edited = wt(dir, 'edited');
  const copied = wt(dir, 'copied');
  const built = wt(dir, 'built');
  const notes = wt(dir, 'notes');
  put(edited, 'local.settings', 'edited here\n');
  put(copied, 'local.settings', 'mine\n');
  put(built, 'build-out/app.js', 'x\n');
  put(notes, 'build-notes.txt', 'a file named like a build folder\n');
  const old = new Date(Date.now() - 48 * 3600_000);
  for (const w of [edited, copied, built, notes]) utimesSync(path.join(git(w, 'rev-parse', '--path-format=absolute', '--git-dir'), 'logs/HEAD'), old, old);
  const r = gw(dir, ['sweep']);
  assert.equal(r.code, 0, r.out);
  assert.ok(existsSync(edited) && existsSync(notes), r.out);
  assert.match(r.out, /kept edited, notes: landed and idle, but ignored files there would be lost/);
  assert.ok(!existsSync(copied) && !existsSync(built), r.out);
});

test('sweep: a worktree whose folder was deleted loses its record; its branch goes only when main holds it', () => {
  const dir = project();
  const landed = wt(dir, 'landed');
  const unlanded = wt(dir, 'unlanded');
  put(unlanded, 'x.txt', 'x\n'); git(unlanded, 'add', '-A'); git(unlanded, 'commit', '-q', '-m', 'unlanded');
  git(dir, 'branch', 'feature-x');
  const elsewhere = path.join(path.dirname(dir), 'sibling-wt');
  git(dir, 'worktree', 'add', '-q', '-b', 'worktree-sibling', elsewhere);
  for (const w of [landed, unlanded, elsewhere]) rmSync(w, { recursive: true, force: true });
  const r = gw(dir, ['sweep']);
  assert.equal(r.code, 0, r.out);
  assert.equal(git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length, 1, 'only the main checkout is listed');
  assert.match(r.out, /3 worktree record\(s\) for deleted folders cleared/);
  const has = (b) => spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${b}`], { cwd: dir, env: env() }).status === 0;
  assert.ok(!has('worktree-landed') && !has('worktree-sibling'), 'landed session branches go');
  assert.ok(has('worktree-unlanded'), 'a branch with commits main lacks stays');
  assert.ok(has('feature-x'), 'a branch without the session prefix is never touched');
  assert.match(r.out, /branch worktree-unlanded kept/);
});

const HOOK = path.join(PLUGIN, 'hooks/worktree-start.sh');
const hook = (cwd) => spawnSync('bash', [HOOK], { input: JSON.stringify({ cwd, hook_event_name: 'SessionStart' }), env: env(), encoding: 'utf8' });

test('session start hook: silent unless turned on; then sets a worktree up and says when main changed its rules', () => {
  const off = project();
  const w0 = wt(off, 'h');
  assert.equal(hook(w0).stdout, '');
  assert.ok(!existsSync(path.join(w0, 'node_modules')));
  const dir = project({ worktree: { session_start: true } });
  const w = wt(dir, 'i');
  put(dir, 'CLAUDE.md', 'new rule\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'rules');
  const r = hook(w);
  assert.equal(r.status, 0);
  assert.ok(lstatSync(path.join(w, 'node_modules')).isSymbolicLink());
  assert.match(r.stdout, /main changed CLAUDE\.md since this worktree branched/);
});

test('session start hook: without jq it fails open with one line', () => {
  const dir = project({ worktree: { session_start: true } });
  const bare = standIns({});
  const r = spawnSync('/bin/bash', [HOOK], { input: '{}', env: env({ PATH: bare, CLAUDE_PROJECT_DIR: dir }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /jq was not found/);
});
