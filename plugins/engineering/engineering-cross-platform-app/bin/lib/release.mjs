// What every store release needs before a build starts: committed code, a commit the release
// branch already holds, one version across the files that carry it, and a build number that only
// rises.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.error) throw new Error('git is not on PATH');
  // trimEnd only: `git status --porcelain` lines start with a meaningful space.
  return { ok: result.status === 0, out: result.stdout.trimEnd(), err: result.stderr.trim() };
}

/** Uncommitted paths that would ship: everything `git status` lists but the ignored prefixes. */
export function uncommittedShipping(root, shipIgnore) {
  const status = git(root, ['status', '--porcelain', '--untracked-files=all']);
  if (!status.ok) throw new Error(`git status failed: ${status.err}`);
  return status.out.split('\n').filter(Boolean)
    .map((line) => line.slice(3).replace(/^"|"$/g, '').split(' -> ').pop())
    .filter((path) => !shipIgnore.some((prefix) => path.startsWith(prefix)));
}

const REF_PART = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/** `ref` when it is plain `remote/branch` names; throws on anything git could read as an option. */
export function safeRef(ref) {
  const parts = typeof ref === 'string' ? ref.split('/') : [];
  if (!parts.length || !parts.every((part) => REF_PART.test(part) && !part.includes('..'))) {
    throw new Error(`${JSON.stringify(ref)} is not a safe ref: use names of letters, digits, ".", "_" and "-" joined by "/", none starting with "-" or "."`);
  }
  return ref;
}

/** Whether HEAD is already on `ref`. A release built on a branch commit loses its name when the branch is rebased. */
export function onRef(root, ref) {
  safeRef(ref);
  if (!git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', ref]).ok) return { ok: false, why: `${ref} does not exist here (fetch it first)` };
  const ancestor = git(root, ['merge-base', '--is-ancestor', '--', 'HEAD', ref]);
  const head = git(root, ['rev-parse', '--short', 'HEAD']).out;
  return ancestor.ok ? { ok: true, why: `${head} is on ${ref}` } : { ok: false, why: `${head} is not on ${ref}: land it, then release` };
}

const at = (object, path) => path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), object);

/** The version each listed file carries, and whether they agree on one x.y.z. */
export function versions(root, versionFiles) {
  const found = versionFiles.map(({ file, path }) => {
    try {
      return { file, path, version: at(JSON.parse(readFileSync(join(root, file), 'utf8')), path) };
    } catch (error) {
      return { file, path, version: undefined, error: error.message };
    }
  });
  const problems = [];
  for (const f of found) {
    if (f.error) problems.push(`${f.file}: ${f.error}`);
    else if (typeof f.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(f.version)) problems.push(`${f.file} ${f.path} is ${JSON.stringify(f.version)}, not x.y.z`);
  }
  const distinct = [...new Set(found.map((f) => f.version).filter(Boolean))];
  if (distinct.length > 1) problems.push(`the version files disagree: ${found.map((f) => `${f.file}=${f.version}`).join(', ')}`);
  return { version: distinct[0], problems };
}

/** The commit count of HEAD plus an offset: each landed commit gets a number above the last. */
export function buildNumber(root, offset = 0) {
  const count = git(root, ['rev-list', '--count', 'HEAD']);
  if (!count.ok) throw new Error(`git rev-list failed: ${count.err}`);
  return Number(count.out) + Number(offset);
}

const USAGE = 'usage: xplat-release-ready [--ref origin/main] [--fetch] [--local]';

export async function main(argv) {
  await run('release', () => {
    const { options, rest } = parseArgs(argv, ['fetch', 'local']);
    if (rest.length) throw new Error(USAGE);
    const root = findRoot();
    const settings = loadSettings(root);
    const release = settings.release;
    const ref = safeRef(options.ref ?? release.ref);
    const lines = [];
    let failed = 0;
    const say = (ok, text) => { lines.push(`[release] ${ok ? 'PASS' : options.local ? 'NOTE' : 'FAIL'} ${text}`); if (!ok && !options.local) failed += 1; };
    if (options.fetch) {
      const [remote, ...branch] = ref.split('/');
      if (!branch.length) throw new Error(`--fetch needs a remote/branch ref such as origin/main, not ${ref}`);
      const fetched = git(root, ['fetch', '-q', '--', remote, branch.join('/')]);
      if (!fetched.ok) throw new Error(`could not fetch ${ref}: ${fetched.err}`);
    }
    const dirty = uncommittedShipping(root, release.shipIgnore ?? []);
    say(!dirty.length, dirty.length ? `uncommitted files would ship: ${dirty.join(', ')}` : 'nothing uncommitted would ship');
    const where = onRef(root, ref);
    say(where.ok, where.why);
    const { version, problems } = versions(root, release.versionFiles ?? []);
    if (problems.length) for (const problem of problems) say(false, problem);
    else say(true, `version ${version} in ${release.versionFiles.length} file(s)`);
    const number = buildNumber(root, release.buildNumberOffset ?? 0);
    for (const line of lines) console.log(line);
    console.log(`[release] build number ${number}${version ? `, version ${version}` : ''}`);
    return failed ? 1 : 0;
  });
}
