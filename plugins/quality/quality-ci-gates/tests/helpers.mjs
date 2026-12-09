// Shared test plumbing: throwaway git repositories, the plugin's scripts, fake credentials built
// from parts so no file holds one whole. Holds no tests itself.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN = realpathSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
export const BIN = path.join(PLUGIN, 'bin');
export const TEMPLATES = path.join(PLUGIN, 'templates');

const made = [];
process.on('exit', () => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A throwaway folder by its real path, removed when the test process ends. */
export function tempDir(prefix = 'ci-gates-') {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

/** The environment every script and git call runs in: no user git config, no session marker, no
 *  inherited repository, no stray switch. */
export function env(extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k.startsWith('GIT_') || k.endsWith('_MUTATION') || k.startsWith('GATE_') || ['CLAUDECODE', 'SKIP_REVIEW', 'NO_AUTOPUSH', 'QUALITY_CI_GATES_BIN'].includes(k)) continue;
    out[k] = v;
  }
  return {
    ...out,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Tester',
    GIT_AUTHOR_EMAIL: 'tester@example.com',
    GIT_COMMITTER_NAME: 'Tester',
    GIT_COMMITTER_EMAIL: 'tester@example.com',
    ...extra,
  };
}

export function git(dir, ...args) {
  const done = spawnSync('git', args, { cwd: dir, env: env(), encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${done.stderr}`);
  return done.stdout.trim();
}

export function put(dir, name, content = 'x\n') {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), content);
  return path.join(dir, name);
}

/** A repository on main with one commit. `config` goes to .claude/quality-ci-gates.json. `origin`
 *  adds a bare remote with main pushed. */
export function repo({ config, files = { 'README.md': 'base\n' }, origin = false } = {}) {
  const root = tempDir();
  const dir = path.join(root, 'repo');
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  for (const [name, content] of Object.entries(files)) put(dir, name, content);
  if (config) put(dir, '.claude/quality-ci-gates.json', JSON.stringify(config, null, 2));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  if (origin) {
    git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
    git(dir, 'remote', 'add', 'origin', path.join(root, 'origin.git'));
    git(dir, 'push', '-q', '-u', 'origin', 'main');
  }
  return dir;
}

/** Runs a gate script with node. */
export function run(script, args = [], { cwd, input, extraEnv = {} } = {}) {
  const done = spawnSync(process.execPath, [path.join(BIN, script), ...args], { cwd, input, env: env(extraEnv), encoding: 'utf8' });
  return { code: done.status, out: `${done.stdout}${done.stderr}` };
}

/** A folder of stand-in commands, each a small shell script, put first on PATH by `pathWith`. */
export function standIns(scripts) {
  const dir = tempDir('stand-ins-');
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(path.join(dir, name), 0o755);
  }
  return dir;
}

export const pathWith = (dir) => `${dir}${path.delimiter}${process.env.PATH}`;

/** A PATH with a stand-in `claude` first. The body reads the message on stdin and prints a transcript. */
export const withClaude = (body) => pathWith(standIns({ claude: body }));

/** A PATH that holds node and the system tools, and no claude CLI. */
export function barePath() {
  const dir = tempDir('bare-');
  symlinkSync(process.execPath, path.join(dir, 'node'));
  return [dir, '/usr/bin', '/bin'].join(path.delimiter);
}

/** Fake credentials, built from parts. */
export const fake = {
  aws: () => ['AK', 'IA', 'QWERTYUIOPASDFGH'].join(''),
  github: () => ['gh', 'p_', 'a'.repeat(36)].join(''),
  stripe: () => ['sk', '_live_', 'b'.repeat(24)].join(''),
  privateKey: () => ['-----BEGIN ', 'RSA PRIVATE', ' KEY-----'].join(''),
};
