// Runs the watch-upstream helper against throwaway git repositories. The "remote" is a local bare repository, so no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(PLUGIN, 'skills', 'watch-upstream', 'scripts', 'upstream_kb.py');
const SKIP = (spawnSync('python3', ['--version']).status !== 0 && 'python3 is not installed')
  || (spawnSync('git', ['--version']).status !== 0 && 'git is not installed');

// Ignore the machine's git config so hooks, signing and default branch names cannot change the result.
const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function kb(project, ...args) {
  const r = spawnSync('python3', ['-I', '-B', SCRIPT, '--project', project, ...args], { env: ENV, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// A project with an origin (bare), a writer clone that pushes to it, and the checkout under .upstream/lib.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, 'origin.git');
  const writer = path.join(root, 'writer');
  const project = path.join(root, 'project');
  git(root, 'init', '--quiet', '--bare', '-b', 'main', origin);
  git(root, 'clone', '--quiet', origin, writer);
  git(writer, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  let n = 0;
  const push = (count = 1) => {
    for (let i = 0; i < count; i++) {
      n += 1;
      fs.writeFileSync(path.join(writer, `f${n}.txt`), `${n}\n`);
      git(writer, 'add', '.');
      git(writer, 'commit', '--quiet', '-m', `change ${n}`);
    }
    git(writer, 'push', '--quiet', 'origin', 'main');
    return git(writer, 'rev-parse', 'HEAD');
  };
  push();
  fs.mkdirSync(path.join(project, '.upstream'), { recursive: true });
  const checkout = path.join(project, '.upstream', 'lib');
  git(root, 'clone', '--quiet', origin, checkout);
  const read = (name) => fs.readFileSync(path.join(project, '.upstream-kb', name), 'utf8');
  return { project, checkout, push, read };
}

test('status and acknowledge before any refresh', { skip: SKIP }, (t) => {
  const { project } = setup(t);
  const s = kb(project, 'status');
  assert.equal(s.code, 0);
  assert.equal(s.out, 'upstream: never refreshed. Run refresh.\n');
  const a = kb(project, 'acknowledge');
  assert.equal(a.code, 1);
  assert.match(a.err, /nothing to acknowledge\. Run refresh first\./);
  assert.ok(!fs.existsSync(path.join(project, '.upstream-kb', 'reviewed.json')));
});

test('refresh with no checkouts fails and says where to put one', { skip: SKIP }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const r = kb(root, 'refresh', '--no-fetch');
  assert.equal(r.code, 1);
  assert.match(r.err, /no git checkouts under .*\.upstream\. Clone or link/);
});

test('refresh, acknowledge, then a later refresh counts only the new commits', { skip: SKIP }, (t) => {
  const { project, checkout, push, read } = setup(t);
  const head1 = push();

  const first = kb(project, 'refresh');
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^refreshed 1 repositories, 0 unreviewed commits, 0 warnings\./);
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), head1, 'the clean checkout is fast-forwarded');
  assert.match(read('CHANGES.md'), new RegExp(`## lib \\(origin/main at ${head1.slice(0, 12)}\\)`));
  assert.match(read('CHANGES.md'), /No review baseline yet\. Latest commits:[\s\S]*change 2/);
  assert.match(read('OPPORTUNITIES.md'), /^# Upstream opportunities/);
  const state = JSON.parse(read('state.json'));
  assert.deepEqual(state.heads, { lib: { ref: 'origin/main', head: head1 } });
  assert.match(kb(project, 'status').out, /^upstream: refreshed 0\.0h ago; lib unreviewed\n$/);

  const ack = kb(project, 'acknowledge');
  assert.equal(ack.code, 0, ack.err);
  assert.equal(ack.out, 'acknowledged 1 repositories at their refreshed heads.\n');
  assert.deepEqual(JSON.parse(read('reviewed.json')), state.heads);
  assert.match(kb(project, 'status').out, /; lib 0\n$/);

  fs.appendFileSync(path.join(project, '.upstream-kb', 'OPPORTUNITIES.md'), '\n### a lead\n');
  const head3 = push(2);
  const second = kb(project, 'refresh');
  assert.equal(second.code, 0, second.err);
  assert.match(second.out, /^refreshed 1 repositories, 2 unreviewed commits, 0 warnings\./);
  assert.match(read('CHANGES.md'), /2 unreviewed commits\. 2 files changed[\s\S]*change 4\n[^\n]*change 3/);
  assert.doesNotMatch(read('CHANGES.md'), /change 2/);
  assert.match(read('OPPORTUNITIES.md'), /### a lead/, 'the ledger is never overwritten');
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), head3);
  assert.match(kb(project, 'status').out, /; lib 2\n$/);

  kb(project, 'acknowledge');
  assert.match(kb(project, 'refresh', '--no-fetch').out, /0 unreviewed commits/);
  assert.match(read('CHANGES.md'), /No new commits since the last review\./);
});

test('--if-stale-hours skips a fresh knowledge base', { skip: SKIP }, (t) => {
  const { project, push } = setup(t);
  kb(project, 'refresh');
  const before = fs.readFileSync(path.join(project, '.upstream-kb', 'CHANGES.md'), 'utf8');
  push();
  const r = kb(project, 'refresh', '--if-stale-hours', '24');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^fresh: refreshed 0\.0h ago\. Nothing to do\.\n$/);
  assert.equal(fs.readFileSync(path.join(project, '.upstream-kb', 'CHANGES.md'), 'utf8'), before);
});

test('--no-fetch reads only what is already local', { skip: SKIP }, (t) => {
  const { project, checkout, push } = setup(t);
  const local = git(checkout, 'rev-parse', 'HEAD');
  push();
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(fs.readFileSync(path.join(project, '.upstream-kb', 'state.json'), 'utf8')).heads.lib.head, local);
});

test('a checkout with local changes is left alone and listed', { skip: SKIP }, (t) => {
  const { project, checkout, push, read } = setup(t);
  const local = git(checkout, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(checkout, 'mine.txt'), 'work in progress\n');
  push();
  const r = kb(project, 'refresh');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /1 warnings/);
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), local, 'not fast-forwarded');
  assert.match(read('CHANGES.md'), /## Checkouts not at their remote branch\n\n- lib: local changes or commits, left alone/);
});

test('a checkout with no remote branch is listed and skipped', { skip: SKIP }, (t) => {
  const { project } = setup(t);
  const orphan = path.join(project, '.upstream', 'orphan');
  git(project, 'init', '--quiet', '-b', 'main', orphan);
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^refreshed 1 repositories, 0 unreviewed commits, 1 warnings\./);
  const changes = fs.readFileSync(path.join(project, '.upstream-kb', 'CHANGES.md'), 'utf8');
  assert.match(changes, /- orphan: no remote branch to track/);
  assert.match(changes, /## lib /);
});

test('settings move the folders; a single checkout at the root is named after its folder', { skip: SKIP }, (t) => {
  const { project, checkout } = setup(t);
  const vendor = path.join(project, 'vendor');
  fs.renameSync(checkout, vendor);
  fs.mkdirSync(path.join(project, '.claude'));
  fs.writeFileSync(
    path.join(project, '.claude', 'engineering-feature-delivery.json'),
    JSON.stringify({ upstream: { checkouts: 'vendor', kb: 'notes/upstream', max_commits: 1 } }),
  );
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 0, r.err);
  const changes = fs.readFileSync(path.join(project, 'notes', 'upstream', 'CHANGES.md'), 'utf8');
  assert.match(changes, /## vendor \(origin\/main at /);
  assert.equal((changes.match(/change \d/g) || []).length, 1, 'max_commits limits the log');
  assert.ok(!fs.existsSync(path.join(project, '.upstream-kb')));
});

test('an unreadable settings file warns and falls back to the defaults', { skip: SKIP }, (t) => {
  const { project, read } = setup(t);
  fs.mkdirSync(path.join(project, '.claude'));
  fs.writeFileSync(path.join(project, '.claude', 'engineering-feature-delivery.json'), '{ not json');
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^warning: cannot read .*engineering-feature-delivery\.json: .*Using defaults\./);
  assert.match(read('CHANGES.md'), /## lib /);
});

// Never write through a symlink, existing or dangling (plugins/CONVENTIONS.md).
test('refresh and acknowledge refuse a dangling symlink in the knowledge base', { skip: SKIP }, (t) => {
  const { project } = setup(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, '.upstream-kb'));
  fs.symlinkSync(path.join(outside, 'victim.md'), path.join(project, '.upstream-kb', 'CHANGES.md'));
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink/);
  assert.ok(!fs.existsSync(path.join(outside, 'victim.md')));
  fs.unlinkSync(path.join(project, '.upstream-kb', 'CHANGES.md'));
  assert.equal(kb(project, 'refresh', '--no-fetch').code, 0);
  fs.symlinkSync(path.join(outside, 'reviewed.json'), path.join(project, '.upstream-kb', 'reviewed.json'));
  const a = kb(project, 'acknowledge');
  assert.equal(a.code, 1);
  assert.match(a.err, /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('refresh refuses a knowledge-base folder that links outside the project', { skip: SKIP }, (t) => {
  const { project } = setup(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(project, '.upstream-kb'));
  const r = kb(project, 'refresh', '--no-fetch');
  assert.equal(r.code, 1);
  assert.match(r.err, /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('a kb setting that is absolute or climbs out of the project is refused before any write', { skip: SKIP }, (t) => {
  const { project } = setup(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, '.claude'));
  const settingsFile = path.join(project, '.claude', 'engineering-feature-delivery.json');
  for (const value of [outside, '../escape', 'notes/../../escape', 'notes/..', '.', '']) {
    fs.writeFileSync(settingsFile, JSON.stringify({ upstream: { kb: value } }));
    for (const command of ['refresh', 'status', 'acknowledge']) {
      const r = kb(project, command, ...(command === 'refresh' ? ['--no-fetch'] : []));
      assert.equal(r.code, 1, `${command} with kb ${value}`);
      assert.match(r.err, /^error: .*kb/, `${command} with kb ${value}`);
    }
  }
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.ok(!fs.existsSync(path.join(path.dirname(project), 'escape')));
  fs.writeFileSync(settingsFile, JSON.stringify({ upstream: { kb: './notes//upstream/' } }));
  assert.equal(kb(project, 'refresh', '--no-fetch').code, 0);
  assert.ok(fs.existsSync(path.join(project, 'notes', 'upstream', 'CHANGES.md')));
});

test('refuse_links refuses a path outside the root and returns the checked path inside it', { skip: SKIP }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-kb-root-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const code = [
    'import importlib.util, json, sys',
    'spec = importlib.util.spec_from_file_location("upstream_kb", sys.argv[1])',
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    'root = sys.argv[2]',
    'out = {"inside": m.refuse_links(root + "/kb/./x.md", root)}',
    'for name, p in [("sibling", root + "-other/x.md"), ("climb", root + "/kb/../../x.md")]:',
    '    try:',
    '        m.refuse_links(p, root); out[name] = "allowed"',
    '    except m.LinkRefused:',
    '        out[name] = "refused"',
    'print(json.dumps(out))',
  ].join('\n');
  const r = spawnSync('python3', ['-I', '-B', '-c', code, SCRIPT, root], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    inside: path.join(root, 'kb', 'x.md'),
    sibling: 'refused',
    climb: 'refused',
  });
});
