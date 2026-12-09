// ai-video-trust: show the commands .claude/content-ai-video.json asks this plugin's hooks to run,
// and, with --yes, trust them for this project. A hook runs a command only while its trust record
// matches it, so a changed command, a changed project file it names, or, in a git work tree, any
// change to a tracked file other than a data file the capture hook writes, needs trusting again.
// Usage: ai-video-trust [--yes]
// The record is ~/.claude/content-ai-video.trust.json: { "<project>": { "<setting>": "<sha256>" } }.
//
// Canonical form. hooks/balance-on-stop.py and hooks/capture-generations.py build the same bytes;
// change all three together.
//   Only a command whose every argument is printable ASCII (0x20 to 0x7E) can be trusted.
//   The hash is the sha256 hex of compact JSON [argv, files, tree], with every character outside 0x20
//   to 0x7E written as a lowercase \uXXXX escape (UTF-16 units; JSON's own short escapes such as \n stay).
//   files lists, in argv order, each argument that names an existing regular file. An argument is
//   resolved as given when absolute, else as <real project path>/<arg>, with symlinks resolved by the OS:
//     [i, "in", "<path relative to the real project path, / separated>", "<sha256 hex of its bytes>"]
//       when its real path is inside the project;
//     [i, "out", "<real path>"]
//       when its real path is outside the project, whether the argument is absolute or relative. Bound
//       by path only, since files outside the project are not repo-controlled, but a symlink in the
//       project that the repo points somewhere else changes the real path.
//   excludes is [ledger, capture dir]: paths.ledger (default production/generations.jsonl) and
//     hooks.capture.dir (default production/outputs), the paths the capture hook writes. A value that is
//     not a printable ASCII string, is blank or starts with -, takes the default. Otherwise spaces round
//     it are cut and empty and . segments dropped. Nothing is trusted when a value starts with / or has
//     a .. segment, when nothing is left (the project root), when the path, with every symlink in it
//     resolved, is the real project path or outside it, when the ledger's extension (as below) is not
//     .jsonl or it is an existing folder, or when the capture dir exists and is not a folder.
//   tree is null when neither the real project path nor any folder above it holds a .git entry: then
//   only the named files are covered. Otherwise it is [excludes, data extensions, "<sha256 hex>"]:
//     data extensions is [".jsonl", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp4", ".mov", ".webm",
//       ".wav", ".mp3", ".m4a"]. No config format is one, so package.json and the like stay bound.
//     Run from the real project path, with no shell and every GIT_* variable removed from the
//     environment, one git call: `git -c core.fsmonitor=false -c core.hooksPath=/dev/null
//     --no-optional-locks ls-files -s -z -- .`. It reads the index only, so no filter runs. Each
//     NUL-separated record is "<mode> <object> <stage>\t<path>", the path relative to the project.
//     A record is a data file, and left out, when all hold: its path is an exclude or under one (the
//     exclude then "/"); the part of its last segment from the last "." on, not at the start of the
//     segment, lowercased (ASCII), is a data extension; its mode is not 120000; and the path, read
//     without following a symlink, is not a symlink. Every other record is kept, in order.
//     The hex is the sha256 of, for each kept record: path NUL mode NUL state NUL, where state is
//     "file <sha256 hex of its bytes>", "link <link target>", "missing" or "other", read from the work
//     tree without following a symlink. When git is missing, fails or times out, nothing is trusted.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLUGIN = 'content-ai-video';
const SETTINGS = path.join('.claude', `${PLUGIN}.json`);
const COMMANDS = {
  'hooks.balanceOnStop': (s) => s?.hooks?.balanceOnStop,
  'hooks.capture.fetch': (s) => s?.hooks?.capture?.fetch,
};
const DEFAULT_LEDGER = 'production/generations.jsonl';
const DEFAULT_DIR = 'production/outputs';
const DATA_EXTENSIONS = ['.jsonl', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.mov', '.webm', '.wav', '.mp3', '.m4a'];
const GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '--no-optional-locks'];
const GIT_TIMEOUT_MS = 60000;

/** Compact JSON with every character outside printable ASCII escaped: what the hooks hash, and what is shown. */
export function canonical(value) {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** True when every argument is printable ASCII, so nothing in it is invisible or a look-alike. */
export const printable = (list) => list.every((a) => /^[\x20-\x7e]*$/.test(a));

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** The files entry of the canonical form. Throws when a project file cannot be read. */
export function commandFiles(project, list) {
  const root = fs.realpathSync.native(project);
  const files = [];
  list.forEach((arg, i) => {
    const absolute = path.isAbsolute(arg);
    const full = absolute ? arg : `${root}${path.sep}${arg}`;
    let real;
    try {
      if (!fs.statSync(full).isFile()) return;
      real = fs.realpathSync.native(full);
    } catch { return; }
    if (real.startsWith(root + path.sep)) {
      files.push([i, 'in', real.slice(root.length + 1).split(path.sep).join('/'), sha256(fs.readFileSync(real))]);
    } else {
      files.push([i, 'out', real]);
    }
  });
  return files;
}

/** The path with every symlink in it resolved, even where the end of it does not exist yet. */
function resolveLoose(full, depth = 0) {
  if (depth > 40) throw new Error('too many symlinks');
  try { return fs.realpathSync.native(full); } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; }
  const parent = path.dirname(full);
  if (parent === full) return full;
  const at = path.join(resolveLoose(parent, depth + 1), path.basename(full));
  let link = null;
  try { if (fs.lstatSync(at).isSymbolicLink()) link = fs.readlinkSync(at); } catch { /* missing: kept as named */ }
  return link === null ? at : resolveLoose(path.resolve(path.dirname(at), link), depth + 1);
}

/** The part of a path's last segment from its last ".", ASCII lowercased, or "" when there is none. */
function extension(rel) {
  const base = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).replace(/[A-Z]/g, (c) => c.toLowerCase()) : '';
}

/**
 * One excluded path from settings: { path }, or { error } when it is the project root or outside it,
 * when a folder is an existing non-folder, or when the ledger is not a .jsonl file.
 */
function excluded(root, name, value, fallback, ledger) {
  let rel = fallback;
  let shown = canonical(fallback);
  if (typeof value === 'string' && /^[\x20-\x7e]*$/.test(value) && value.trim() && !value.trim().startsWith('-')) {
    const v = value.trim();
    const parts = v.split('/').filter((p) => p !== '' && p !== '.');
    shown = canonical(value);
    if (v.startsWith('/') || parts.includes('..')) return { error: `${name} ${shown} is outside the project` };
    if (!parts.length) return { error: `${name} ${shown} is the project root` };
    rel = parts.join('/');
  }
  let real;
  try { real = resolveLoose(path.join(root, ...rel.split('/'))); } catch (error) {
    return { error: `${name} ${shown} cannot be resolved (${error.code || error.message})` };
  }
  if (real === root) return { error: `${name} ${shown} is the project root` };
  if (!real.startsWith(root + path.sep)) return { error: `${name} ${shown} is outside the project` };
  let st = null;
  try { st = fs.statSync(real); } catch { /* not there yet */ }
  if (ledger && (extension(rel) !== '.jsonl' || st?.isDirectory())) return { error: `${name} ${shown} is not a .jsonl file` };
  if (!ledger && st && !st.isDirectory()) return { error: `${name} ${shown} is not a folder` };
  return { path: rel };
}

/**
 * The paths the hooks write, whose data files are left out of the tree hash: { paths } or, when one is
 * the project root or outside it, { error } with a one-line reason.
 */
export function excludes(project, settings) {
  const root = fs.realpathSync.native(project);
  const paths = [];
  for (const [name, value, fallback, ledger] of [
    ['paths.ledger', settings?.paths?.ledger, DEFAULT_LEDGER, true],
    ['hooks.capture.dir', settings?.hooks?.capture?.dir, DEFAULT_DIR, false],
  ]) {
    const one = excluded(root, name, value, fallback, ledger);
    if (one.error) return { error: one.error };
    paths.push(one.path);
  }
  return { paths };
}

/** True when a tracked path is a data file under an excluded path, as the canonical form says. */
function isData(rel, mode, skip, full) {
  if (mode === '120000') return false;
  const name = rel.toString('latin1');
  if (!skip.some((p) => name === p || name.startsWith(`${p}/`))) return false;
  if (!DATA_EXTENSIONS.includes(extension(name))) return false;
  try { return !fs.lstatSync(full).isSymbolicLink(); } catch { return true; }
}

/** True when the folder, or one above it, holds a .git entry. */
function inGitTree(root) {
  for (let dir = root; ; dir = path.dirname(dir)) {
    try { fs.lstatSync(path.join(dir, '.git')); return true; } catch { /* keep looking */ }
    if (path.dirname(dir) === dir) return false;
  }
}

function git(root, args, deadline) {
  const timeout = deadline - Date.now();
  if (timeout <= 0) throw new Error('git timed out');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const res = spawnSync('git', [...GIT, ...args], { cwd: root, env, timeout, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.error) throw new Error(`git failed: ${res.error.code || res.error.message}`);
  if (res.status !== 0) throw new Error(`git exited ${res.status}: ${String(res.stderr).trim().split('\n').pop()}`);
  return res.stdout;
}

function splitNul(buf) {
  const out = [];
  for (let start = 0; start < buf.length;) {
    let end = buf.indexOf(0, start);
    if (end === -1) end = buf.length;
    if (end > start) out.push(buf.subarray(start, end));
    start = end + 1;
  }
  return out;
}

function fileState(file) {
  let st;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return 'missing'; throw error; }
  if (st.isSymbolicLink()) return Buffer.concat([Buffer.from('link '), fs.readlinkSync(file, { encoding: 'buffer' })]);
  if (st.isFile()) return `file ${sha256(fs.readFileSync(file))}`;
  return 'other';
}

/**
 * The state of the tracked files, less the data files under the excluded paths: null when the project
 * is not in a git work tree, else { excludes, hash, count, left }. Throws when git is missing or fails.
 */
export function treeState(project, skip, timeoutMs = GIT_TIMEOUT_MS) {
  const root = fs.realpathSync.native(project);
  if (!inGitTree(root)) return null;
  const index = git(root, ['ls-files', '-s', '-z', '--', '.'], Date.now() + timeoutMs);
  const digest = crypto.createHash('sha256');
  const base = Buffer.from(root + path.sep);
  let count = 0;
  let left = 0;
  for (const record of splitNul(index)) {
    const tab = record.indexOf(9);
    if (tab === -1) throw new Error('git printed an index line with no path');
    const mode = record.subarray(0, record.indexOf(32)).toString('latin1');
    const rel = record.subarray(tab + 1);
    const full = Buffer.concat([base, rel]);
    if (isData(rel, mode, skip, full)) { left++; continue; }
    count++;
    digest.update(rel).update('\0').update(mode).update('\0').update(fileState(full)).update('\0');
  }
  return { excludes: skip, hash: digest.digest('hex'), count, left };
}

const treeEntry = (tree) => (tree ? [tree.excludes, DATA_EXTENSIONS, tree.hash] : null);

export const commandHash = (project, list, files = commandFiles(project, list), tree = treeState(project, excludes(project, {}).paths)) =>
  sha256(canonical([list, files, treeEntry(tree)]));

const validCommand = (v) => Array.isArray(v) && v.length > 0 && v.every((a) => typeof a === 'string' && a) && !v[0].startsWith('-');

function findProject(start) {
  let dir = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(dir, SETTINGS))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readTrust(file) {
  let st;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  if (!st.isFile()) throw new Error(`${file} is a symlink or not a file; refusing to use it`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${file} is not a JSON object`);
  return data;
}

function writeTrust(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let st = null;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (st && !st.isFile()) throw new Error(`${file} is a symlink or not a file; refusing to write it`);
  const body = `${JSON.stringify(data, null, 2)}\n`;
  if (!st) { fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 }); return; }
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, body, { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(tmp, file); } catch (error) { fs.rmSync(tmp, { force: true }); throw error; }
}

export function main(argv) {
  const unknown = argv.filter((a) => a !== '--yes');
  if (unknown.length) { console.error('usage: ai-video-trust [--yes]'); return 2; }
  const yes = argv.includes('--yes');
  const found = findProject(process.cwd());
  if (!found) { console.error(`no ${SETTINGS} in this folder or above; nothing to trust`); return 2; }
  const project = fs.realpathSync(found);
  let settings;
  try { settings = JSON.parse(fs.readFileSync(path.join(project, SETTINGS), 'utf8')); } catch (error) {
    console.error(`cannot read ${SETTINGS}: ${error.message}`); return 2;
  }
  const file = path.join(os.homedir(), '.claude', `${PLUGIN}.trust.json`);
  let trust;
  try { trust = readTrust(file); } catch (error) { console.error(`cannot read the trust record: ${error.message}`); return 2; }
  const known = trust[project] && typeof trust[project] === 'object' ? trust[project] : {};

  console.log(`project: ${project}`);
  const skip = excludes(project, settings);
  if (skip.error) {
    console.error(`refused: ${skip.error}; nothing can be trusted until it names a folder inside the project`);
    return 2;
  }
  let tree;
  try { tree = treeState(project, skip.paths); } catch (error) {
    console.error(`cannot read the git state of the project (${error.message}); nothing can be trusted until git works here`);
    return 2;
  }
  if (tree) {
    console.log(`git work tree: every tracked file is bound (${tree.count} now), except data files under ${tree.excludes.map((p) => canonical(p)).join(' and ')} (${tree.left} now).`);
    console.log(`  A data file ends in ${DATA_EXTENSIONS.join(' ')}. A symlink is never one. Code and other files there stay bound.`);
    console.log('  Any commit, pull, checkout or edit that changes a tracked file makes the record stale: run ai-video-trust again after each pull.');
  } else {
    console.log('not a git work tree: only the files each command names are bound, not files they load.');
  }
  const entry = {};
  let open = 0;
  for (const [name, pick] of Object.entries(COMMANDS)) {
    const value = pick(settings);
    if (value === undefined || value === null || value === false) continue;
    if (!validCommand(value)) { console.log(`${name}: invalid, the hook ignores it: ${canonical(value)}`); continue; }
    if (!printable(value)) {
      console.log(`${name}: refused: an argument holds a character outside printable ASCII, which can hide what runs: ${canonical(value)}`);
      continue;
    }
    let files;
    try { files = commandFiles(project, value); } catch (error) {
      console.log(`${name}: refused: cannot read a file it names (${error.message}): ${canonical(value)}`);
      continue;
    }
    const hash = commandHash(project, value, files, tree);
    entry[name] = hash;
    const state = known[name] === hash ? 'trusted' : known[name] ? 'changed since trusted' : 'not trusted';
    if (state !== 'trusted') open++;
    console.log(`${name}: ${state}: ${canonical(value)}`);
    for (const [, where, file, sum] of files) {
      console.log(where === 'in' ? `  file ${canonical(file)} sha256 ${sum}` : `  outside the project, bound by path only: ${canonical(file)}`);
    }
  }
  if (!Object.keys(entry).length) { console.log('no commands to trust'); return 0; }
  if (!yes) {
    if (open) console.log('Read each command, each file it names and the files it loads. To let the hooks run them in this project: ai-video-trust --yes');
    return 0;
  }
  try { writeTrust(file, { ...trust, [project]: entry }); } catch (error) { console.error(`cannot write the trust record: ${error.message}`); return 2; }
  console.log(`trusted ${Object.keys(entry).length} command(s) in ${file}`);
  return 0;
}
