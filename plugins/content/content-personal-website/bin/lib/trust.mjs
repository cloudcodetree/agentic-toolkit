// site-trust: show the commands .claude/content-personal-website.json asks this plugin's hook to run,
// and, with --yes, trust them for this project. The hook runs a command only while its trust record
// matches it, so a changed command, a changed project file it names, or, in a git work tree, any
// change to a tracked file other than a post or image in the posts folder, needs trusting again.
// The record is ~/.claude/content-personal-website.trust.json: { "<project>": { "<setting>": "<sha256>" } }.
//
// Canonical form. hooks/validate-post-index.py builds the same bytes; change both together.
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
//   excludes is [postsDir] (default content/posts), the folder the hook validates. A value that is not
//     a printable ASCII string, is blank or starts with -, takes the default. Otherwise spaces round it
//     are cut and empty and . segments dropped. Nothing is trusted when the value starts with / or has
//     a .. segment, when nothing is left (the project root), when the path, with every symlink in it
//     resolved, is the real project path or outside it, or when it exists and is not a folder.
//   index is "<postsDir>/<indexFile>" (default index.json), the one post index left out. indexFile
//     takes the default and is cut the same way as postsDir. Nothing is trusted when it starts with /,
//     has a .. segment or is left empty; when its last segment's extension (as below) is not .json;
//     when that segment, lowercased, names executable config: package.json, package-lock.json,
//     npm-shrinkwrap.json, composer.json, deno.json, vercel.json, now.json, netlify.json,
//     firebase.json, wrangler.json, lerna.json, nx.json, turbo.json, angular.json, project.json,
//     app.json, (ts|js)config*.json, *.config.json or .*rc.json; when the path, with every symlink in
//     it resolved, is outside the project; or when it exists, read without following a symlink, and is
//     not a regular file.
//   tree is null when neither the real project path nor any folder above it holds a .git entry: then
//   only the named files are covered. Otherwise it is [excludes, data extensions, index, "<sha256 hex>"]:
//     data extensions is [".md", ".mdx", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]. No config
//       format is one, so package.json and the like stay bound.
//     Run from the real project path, with no shell and every GIT_* variable removed from the
//     environment, one git call: `git -c core.fsmonitor=false -c core.hooksPath=/dev/null
//     --no-optional-locks ls-files -s -z -- .`. It reads the index only, so no filter runs. Each
//     NUL-separated record is "<mode> <object> <stage>\t<path>", the path relative to the project.
//     A record is a data file, and left out, when all hold: its path is under an exclude (the exclude
//     then "/") or is one; the part of its last segment from the last "." on, not at the start of the
//     segment, lowercased (ASCII), is a data extension; its mode is not 120000; and the path, read
//     without following a symlink, is not a symlink. The record whose path is index, whose mode is
//     100644 or 100755, and whose path, read without following a symlink, is a regular file or
//     missing, is left out too. Every other record is kept, in order.
//     The hex is the sha256 of, for each kept record: path NUL mode NUL state NUL, where state is
//     "file <sha256 hex of its bytes>", "link <link target>", "missing" or "other", read from the work
//     tree without following a symlink. When git is missing, fails or times out, nothing is trusted.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLUGIN = 'content-personal-website';
const SETTINGS = path.join('.claude', `${PLUGIN}.json`);
const COMMANDS = {
  validateCommand: (s) => s?.validateCommand,
};
const DEFAULT_POSTS = 'content/posts';
const DEFAULT_INDEX = 'index.json';
const DATA_EXTENSIONS = ['.md', '.mdx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];
const CONFIG_NAMES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'composer.json', 'deno.json', 'vercel.json',
  'now.json', 'netlify.json', 'firebase.json', 'wrangler.json', 'lerna.json', 'nx.json', 'turbo.json', 'angular.json',
  'project.json', 'app.json'];
const GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '--no-optional-locks'];
const GIT_TIMEOUT_MS = 60000;

/** Compact JSON with every character outside printable ASCII escaped: what the hook hashes, and what is shown. */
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
 * The folder the hook validates, whose data files are left out of the tree hash: { paths } or, when
 * it is the project root, outside the project or an existing non-folder, { error } with a one-line reason.
 */
export function excludes(project, settings) {
  const root = fs.realpathSync.native(project);
  const value = settings?.postsDir;
  let rel = DEFAULT_POSTS;
  let shown = canonical(DEFAULT_POSTS);
  if (typeof value === 'string' && /^[\x20-\x7e]*$/.test(value) && value.trim() && !value.trim().startsWith('-')) {
    const v = value.trim();
    const parts = v.split('/').filter((p) => p !== '' && p !== '.');
    shown = canonical(value);
    if (v.startsWith('/') || parts.includes('..')) return { error: `postsDir ${shown} is outside the project` };
    if (!parts.length) return { error: `postsDir ${shown} is the project root` };
    rel = parts.join('/');
  }
  let real;
  try { real = resolveLoose(path.join(root, ...rel.split('/'))); } catch (error) {
    return { error: `postsDir ${shown} cannot be resolved (${error.code || error.message})` };
  }
  if (real === root) return { error: `postsDir ${shown} is the project root` };
  if (!real.startsWith(root + path.sep)) return { error: `postsDir ${shown} is outside the project` };
  let st = null;
  try { st = fs.statSync(real); } catch { /* not there yet */ }
  if (st && !st.isDirectory()) return { error: `postsDir ${shown} is not a folder` };
  const index = indexPath(root, rel, settings?.indexFile);
  if (index.error) return { error: index.error };
  return { paths: [rel], index: index.path };
}

/** True when a file name, lowercased, is one a tool loads as config, so it can never be the post index. */
export const configName = (base) => CONFIG_NAMES.includes(base) || /^(ts|js)config.*\.json$/.test(base)
  || /\.config\.json$/.test(base) || /^\..*rc\.json$/.test(base);

/** The post index left out of the tree hash: { path }, or { error } with a one-line reason. */
function indexPath(root, posts, value) {
  let name = DEFAULT_INDEX;
  let shown = canonical(DEFAULT_INDEX);
  if (typeof value === 'string' && /^[\x20-\x7e]*$/.test(value) && value.trim() && !value.trim().startsWith('-')) {
    const v = value.trim();
    const parts = v.split('/').filter((p) => p !== '' && p !== '.');
    shown = canonical(value);
    if (v.startsWith('/') || parts.includes('..') || !parts.length) return { error: `indexFile ${shown} is not a file in the posts folder` };
    name = parts.join('/');
  }
  const rel = `${posts}/${name}`;
  const base = name.slice(name.lastIndexOf('/') + 1).replace(/[A-Z]/g, (c) => c.toLowerCase());
  if (extension(base) !== '.json') return { error: `indexFile ${shown} is not a .json file` };
  if (configName(base)) return { error: `indexFile ${shown} names executable config, so it cannot be left out` };
  const full = path.join(root, ...rel.split('/'));
  let real;
  try { real = resolveLoose(full); } catch (error) {
    return { error: `indexFile ${shown} cannot be resolved (${error.code || error.message})` };
  }
  if (!real.startsWith(root + path.sep)) return { error: `indexFile ${shown} leads outside the project` };
  let st = null;
  try { st = fs.lstatSync(full); } catch { /* not there yet */ }
  if (st && !st.isFile()) return { error: `indexFile ${shown} is a symlink or not a regular file` };
  return { path: rel };
}

/** True when a tracked record is the post index: a regular file, in the index and on disk. */
function isIndex(rel, mode, index, full) {
  if (index === null || rel.toString('latin1') !== index || (mode !== '100644' && mode !== '100755')) return false;
  try { return fs.lstatSync(full).isFile(); } catch { return true; }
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
 * The state of the tracked files, less the data files under the excluded paths and the post index:
 * null when the project is not in a git work tree, else { excludes, index, hash, count, left }.
 * Throws when git is missing or fails.
 */
export function treeState(project, skip, index = null, timeoutMs = GIT_TIMEOUT_MS) {
  const root = fs.realpathSync.native(project);
  if (!inGitTree(root)) return null;
  const listed = git(root, ['ls-files', '-s', '-z', '--', '.'], Date.now() + timeoutMs);
  const digest = crypto.createHash('sha256');
  const base = Buffer.from(root + path.sep);
  let count = 0;
  let left = 0;
  for (const record of splitNul(listed)) {
    const tab = record.indexOf(9);
    if (tab === -1) throw new Error('git printed an index line with no path');
    const mode = record.subarray(0, record.indexOf(32)).toString('latin1');
    const rel = record.subarray(tab + 1);
    const full = Buffer.concat([base, rel]);
    if (isData(rel, mode, skip, full) || isIndex(rel, mode, index, full)) { left++; continue; }
    count++;
    digest.update(rel).update('\0').update(mode).update('\0').update(fileState(full)).update('\0');
  }
  return { excludes: skip, index, hash: digest.digest('hex'), count, left };
}

const treeEntry = (tree) => (tree ? [tree.excludes, DATA_EXTENSIONS, tree.index, tree.hash] : null);

const defaults = (project) => excludes(project, {});

export const commandHash = (project, list, files = commandFiles(project, list), tree = treeState(project, defaults(project).paths, defaults(project).index)) =>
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

export function cli(argv) {
  process.exitCode = main(argv);
}

function main(argv) {
  const unknown = argv.filter((a) => a !== '--yes');
  if (unknown.length) { console.error('usage: site-trust [--yes]'); return 2; }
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
  try { tree = treeState(project, skip.paths, skip.index); } catch (error) {
    console.error(`cannot read the git state of the project (${error.message}); nothing can be trusted until git works here`);
    return 2;
  }
  if (tree) {
    console.log(`git work tree: every tracked file is bound (${tree.count} now), except data files under ${tree.excludes.map((p) => canonical(p)).join(' and ')} (${tree.left} now).`);
    console.log(`  A data file ends in ${DATA_EXTENSIONS.join(' ')}. A symlink is never one. Code and other files there stay bound.`);
    console.log(`  The post index ${canonical(tree.index)} is left out too, while it is a regular file. Pointing indexFile elsewhere needs trusting again.`);
    console.log('  Any commit, pull, checkout or edit that changes a tracked file makes the record stale: run site-trust again after each pull.');
  } else {
    console.log('not a git work tree: only the files each command names are bound, not files they load.');
  }
  const entry = {};
  let open = 0;
  for (const [name, pick] of Object.entries(COMMANDS)) {
    const value = pick(settings);
    if (value === undefined || value === null) continue;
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
    if (open) console.log('Read each command, each file it names and the files it loads. To let the hook run them in this project: site-trust --yes');
    return 0;
  }
  try { writeTrust(file, { ...trust, [project]: entry }); } catch (error) { console.error(`cannot write the trust record: ${error.message}`); return 2; }
  console.log(`trusted ${Object.keys(entry).length} command(s) in ${file}`);
  return 0;
}
