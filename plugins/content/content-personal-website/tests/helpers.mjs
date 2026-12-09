// Shared test helpers: run a bin command, make a starter site in a temp folder.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(PLUGIN, 'bin');
export const HOSTING_TEMPLATE = path.join(PLUGIN, 'templates', 'hosting-edge');

export function run(command, args, cwd, env = {}) {
  return spawnSync(process.execPath, [path.join(BIN, command), ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
}

export function tempDir(prefix = 'cpw-') {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/** A fresh starter site from the template, made with site-init. */
export function makeSite(extra = []) {
  const dir = tempDir('cpw-site-');
  const target = path.join(dir, 'site');
  const r = run('site-init', [target, '--name', 'Test Site', '--origin', 'https://site.test', '--author', 'Pat Example', ...extra], dir);
  if (r.status !== 0) throw new Error(`site-init failed: ${r.stderr}`);
  return { root: target, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export function node(file, args, cwd, env = {}) {
  return spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
}

function git(dir, home, args) {
  const res = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1' } });
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
}

/**
 * Make dir a git repo with a local identity. home stands in for the user's home, so no global config
 * applies. The test home folders, the no-git PATH folder and the marker file stay out of every commit.
 */
export function gitInit(dir, home) {
  git(dir, home, ['init', '-q']);
  git(dir, home, ['config', 'user.email', 'test@example.test']);
  git(dir, home, ['config', 'user.name', 'Test']);
  git(dir, home, ['config', 'commit.gpgsign', 'false']);
  mkdirSync(path.join(dir, '.git', 'info'), { recursive: true });
  appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '/home/\n/.test-home/\n/nogit-bin/\n/ran\n');
}

/** Stage every file and commit, as a pull that lands new commits would. */
export function gitCommit(dir, home, message = 'change') {
  git(dir, home, ['add', '-A']);
  git(dir, home, ['commit', '-q', '-m', message]);
}

/** A PATH with node and python3 and nothing else, so git is missing. */
export function pathWithoutGit(dir) {
  const bin = path.join(dir, 'nogit-bin');
  mkdirSync(bin);
  const python = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim();
  symlinkSync(process.execPath, path.join(bin, 'node'));
  symlinkSync(python, path.join(bin, 'python3'));
  return bin;
}
