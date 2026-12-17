import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { git, hook, project, put, tempDir, trust } from './harness.mjs';

const start = { hook_event_name: 'SessionStart', source: 'startup' };
const context = (dir, options = {}) => hook('session-context', start, { dir, ...options });

test('session-context prints the branch, the uncommitted count and one line per guard', () => {
  const dir = project({ repo: true });
  put(dir, 'a.txt');
  put(dir, 'b.txt');
  const got = context(dir);
  assert.equal(got.status, 0);
  const out = got.stdout;
  assert.match(out, /^\[guardrails\] branch: main \(protected\) \| uncommitted files: 2$/m);
  assert.match(out, /^\[guardrails\] settings: defaults \(no \.claude\/quality-guardrails\.json\)$/m);
  assert.match(out, /^\[guardrails\] secrets-guard: on$/m);
  assert.match(out, /^\[guardrails\] git-guard: on\. Refuses: force-push to main, master; --no-verify; commits of secret-bearing files; commits that add a secret-shaped string; commits of files over 10 MB\.$/m);
  assert.match(out, /^\[guardrails\] path-guard: on\. Refuses writes to: production config files; the guardrails settings\.$/m);
  assert.match(out, /^\[guardrails\] token-guard: off$/m);
  assert.match(out, /^\[guardrails\] quality-gate: off$/m);
  assert.match(out, /^\[guardrails\] audit-log: off$/m);
  assert.match(out, /^\[guardrails\] memory-nudge: on$/m);
  assert.match(out, /say what was blocked and stop/);
  for (const line of out.trim().split('\n')) assert.match(line, /^\[guardrails\] /);
});

test('session-context names a work branch without the protected mark', () => {
  const dir = project({ repo: true });
  git(dir, 'switch', '-q', '-c', 'feature/login');
  assert.match(context(dir).stdout, /branch: feature\/login \| uncommitted files: 0/);
});

test('session-context says so outside a git repository', () => {
  assert.match(context(project()).stdout, /branch: none \(not a git repository\)/);
});

test('session-context shows what the project turned on', () => {
  const dir = project({
    repo: true,
    settings: {
      protected_branches: ['trunk'],
      git_guard: { block_commits_on_protected: true, max_file_mb: 0 },
      path_guard: { main_checkout_read_only: true },
      token_guard: { enabled: true, slice_only_files: ['docs/decisions.md'] },
      quality_gate: { enabled: true, command: 'make test' },
      audit_log: { enabled: true },
      memory_nudge: { enabled: false },
      secrets_guard: { enabled: false },
    },
  });
  const out = context(dir).stdout;
  assert.match(out, /settings: \.claude\/quality-guardrails\.json$/m);
  assert.match(out, /secrets-guard: off$/m);
  assert.match(out, /git-guard: on\. Refuses: force-push to trunk; .*commits and pushes on a protected branch\.$/m);
  assert.doesNotMatch(out, /files over/);
  assert.match(out, /path-guard: on\. Refuses writes to: .*the main checkout\.$/m);
  assert.match(out, /token-guard: on\. subagents must name a model: on; workflows: refused; slice-only files: 1; flag caps: 0\.$/m);
  assert.match(out, /quality-gate: on, but its test command `make test` is not trusted here, so it does not run\. The user reviews it with guardrails-trust\.$/m);
  assert.match(out, /audit-log: on$/m);
  assert.match(out, /memory-nudge: off$/m);
  assert.match(out, /this is the main checkout, which is read-only for sessions\..*Worktrees now: 0\./);

  put(dir, '.claude/workflow-ok', '');
  assert.match(context(dir).stdout, /workflows: allowed, the flag file exists/);
  trust(dir);
  assert.match(context(dir).stdout, /quality-gate: on, runs the tests before the session stops$/m);
  assert.match(context(dir, { env: { GUARDRAILS_UNLOCK: '1' } }).stdout, /the guardrails settings \(unlocked for this session\)/);
});

test('session-context does not call a worktree the main checkout', () => {
  const dir = project({ repo: true, settings: { path_guard: { main_checkout_read_only: true } } });
  const tree = join(tempDir(), 'tree');
  git(dir, 'worktree', 'add', '-q', tree, '-b', 'work');
  const out = context(dir, { cwd: tree }).stdout;
  assert.match(out, /branch: work \|/);
  assert.doesNotMatch(out, /this is the main checkout/);
});

test('session-context reports a broken or mistyped settings file', () => {
  const broken = context(project({ repo: true, settings: '{ "git_guard": ' })).stdout;
  assert.match(broken, /settings problem: \.claude\/quality-guardrails\.json could not be read .*Defaults are in use\./);
  assert.match(broken, /secrets-guard: on$/m);

  const mistyped = context(project({
    repo: true,
    settings: { git_gaurd: {}, git_guard: { max_file_mb: 'ten', enabled: 'yes' }, protected_branches: 'main' },
  })).stdout;
  assert.match(mistyped, /settings problem: unknown key 'git_gaurd' is ignored/);
  assert.match(mistyped, /settings problem: 'git_guard\.max_file_mb' must be a number, the default is kept/);
  assert.match(mistyped, /settings problem: 'git_guard\.enabled' must be true or false, the default is kept/);
  assert.match(mistyped, /settings problem: 'protected_branches' must be a list of strings, the default is kept/);
  assert.match(mistyped, /git-guard: on\./);
});

test('session-context notes rule files that changed upstream since this branch left', () => {
  const origin = project({ repo: true });
  const clone = join(tempDir(), 'clone');
  git(origin, 'clone', '-q', origin, clone);
  git(clone, 'switch', '-q', '-c', 'work');
  assert.doesNotMatch(context(clone).stdout, /rule files changed/);

  put(origin, 'CLAUDE.md', 'new rule\n');
  put(origin, '.claude/rules/tests.md', 'new rule\n');
  put(origin, 'src/app.js', 'code\n');
  git(origin, 'add', '-A');
  git(origin, 'commit', '-q', '-m', 'rules');
  assert.doesNotMatch(context(clone).stdout, /rule files changed/, 'it never fetches');

  git(clone, 'fetch', '-q', 'origin');
  const out = context(clone).stdout;
  assert.match(out, /rule files changed on origin\/main since this branch's base: \.claude\/rules\/tests\.md, CLAUDE\.md\./);
  assert.match(out, /git rebase origin\/main/);
  assert.doesNotMatch(out, /src\/app\.js/);
});

test('session-context can be turned off', () => {
  const got = context(project({ repo: true, settings: { session_context: { enabled: false } } }));
  assert.equal(got.status, 0);
  assert.equal(got.stdout, '');
});
