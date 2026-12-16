// One harness for every hook test: pipe a JSON hook event to a hook and read back allow or block.
// It holds no tests itself.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

export const PLUGIN = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
export const RUN = join(PLUGIN, 'hooks', 'run.sh');
export const BASH = spawnSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim() || '/bin/bash';

const made = [];
process.on('exit', () => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

// A throwaway folder, removed when the test process ends.
export function tempDir() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'guardrails-')));
  made.push(dir);
  return dir;
}

// A home folder for the hooks, so a test never reads or writes the user's own trust record.
export const HOME = tempDir();

// The environment a hook runs in: no user git config, no unlock variable, no inherited project, a throwaway home.
export function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const name of ['GUARDRAILS_UNLOCK', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT', 'GIT_DIR', 'GIT_WORK_TREE']) {
    delete env[name];
  }
  return {
    ...env,
    HOME,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Tester',
    GIT_AUTHOR_EMAIL: 'tester@localhost',
    GIT_COMMITTER_NAME: 'Tester',
    GIT_COMMITTER_EMAIL: 'tester@localhost',
    ...extra,
  };
}

export function git(dir, ...args) {
  const done = spawnSync('git', args, { cwd: dir, env: cleanEnv(), encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${done.stderr}`);
  return done.stdout;
}

export function put(dir, name, content = 'x\n') {
  mkdirSync(dirname(join(dir, name)), { recursive: true });
  writeFileSync(join(dir, name), content);
  return join(dir, name);
}

// A throwaway project. `repo` makes it a git repository on `branch`, with one commit unless `commit` is false.
// `settings` is written to .claude/quality-guardrails.json: an object, or a string to write as it stands.
export function project({ settings, repo = false, branch = 'main', commit = true } = {}) {
  const dir = tempDir();
  if (repo) {
    git(dir, 'init', '-q', '-b', branch);
    if (commit) {
      put(dir, 'README.md', 'start\n');
      git(dir, 'add', 'README.md');
      git(dir, 'commit', '-q', '-m', 'start');
    }
  }
  if (settings !== undefined) {
    put(dir, '.claude/quality-guardrails.json', typeof settings === 'string' ? settings : JSON.stringify(settings));
  }
  return dir;
}

// Run guardrails-trust in a project, as the user would. Returns { status, stdout, stderr }.
export function trustCli(dir, args = [], env = {}) {
  return spawnSync(process.execPath, [join(PLUGIN, 'bin', 'guardrails-trust'), ...args], {
    cwd: dir, env: cleanEnv(env), encoding: 'utf8',
  });
}

// Run a command in a pseudo-terminal and type `answer` when it asks "Type yes". Prints what the terminal showed.
const PTY = `
import os, pty, select, sys
answer, argv = sys.argv[1], sys.argv[2:]
pid, fd = pty.fork()
if pid == 0:
    os.execv(argv[0], argv)
out, sent = b"", False
while True:
    ready, _, _ = select.select([fd], [], [], 30)
    if not ready:
        break
    try:
        data = os.read(fd, 4096)
    except OSError:
        break
    if not data:
        break
    out += data
    if not sent and b"Type yes" in out:
        os.write(fd, (answer + "\\n").encode())
        sent = True
_, status = os.waitpid(pid, 0)
sys.stdout.write(out.decode("utf-8", "replace"))
sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1)
`;

// Run guardrails-trust --yes at a terminal, as the user would, and answer its question. Returns { status, output }.
export function trustTty(dir, answer = 'yes', env = {}) {
  const cli = [process.execPath, join(PLUGIN, 'bin', 'guardrails-trust'), '--yes'];
  const done = spawnSync('python3', ['-I', '-c', PTY, answer, ...cli], { cwd: dir, env: cleanEnv(env), encoding: 'utf8' });
  return { status: done.status, output: done.stdout + done.stderr };
}

// Trust the project's current commands, as the user would after reading them.
export function trust(dir) {
  const done = trustTty(dir);
  if (done.status !== 0) throw new Error(`guardrails-trust --yes failed: ${done.output}`);
  return done.output;
}

// Run one hook on one event. Returns { decision: 'allow' | 'block', reason, status, stdout, stderr }.
export function hook(name, event, { dir, cwd, env = {}, bare = false } = {}) {
  const where = cwd || dir;
  const input = typeof event === 'string' ? event : JSON.stringify({ session_id: 'session-1', cwd: where, ...event });
  const environment = bare ? env : cleanEnv({ CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: PLUGIN, ...env });
  const done = spawnSync(BASH, [RUN, name], { input, cwd: where, env: environment, encoding: 'utf8' });
  let decision = 'allow';
  let reason = '';
  if (done.status === 2) {
    decision = 'block';
    reason = done.stderr;
  } else {
    try {
      const reply = JSON.parse(done.stdout).hookSpecificOutput;
      if (reply.permissionDecision === 'deny') {
        decision = 'block';
        reason = reply.permissionDecisionReason;
      }
    } catch {
      // no JSON reply means the call was allowed
    }
  }
  return { decision, reason, status: done.status, stdout: done.stdout, stderr: done.stderr };
}

export const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
export const write = (file_path, content = 'x\n') => ({ tool_name: 'Write', tool_input: { file_path, content } });
export const edit = (file_path, new_string, old_string = 'old') => ({
  tool_name: 'Edit',
  tool_input: { file_path, old_string, new_string },
});
export const multiEdit = (file_path, ...texts) => ({
  tool_name: 'MultiEdit',
  tool_input: { file_path, edits: texts.map((text) => ({ old_string: 'old', new_string: text })) },
});
export const notebookEdit = (notebook_path, new_source) => ({
  tool_name: 'NotebookEdit',
  tool_input: { notebook_path, new_source, cell_type: 'code', edit_mode: 'replace' },
});

// One line per case: [want, label or shell command, event]. With no event the label is run as a Bash command.
// `options` is the hook options, or a function that returns them when the case runs.
export function cases(name, options, rows) {
  for (const [want, label, event] of rows) {
    test(`${name} ${want}: ${label.replace(/\s+/g, ' ').slice(0, 110)}`, () => {
      const got = hook(name, event || bash(label), typeof options === 'function' ? options() : options);
      assert.equal(got.decision, want, got.reason || got.stderr || 'no message');
      if (want === 'block') {
        assert.match(got.reason, new RegExp(`^${name}`), 'a block names the guard');
        assert.ok(got.reason.length > 120, 'a block says what, why and what to do instead');
      }
    });
  }
}
