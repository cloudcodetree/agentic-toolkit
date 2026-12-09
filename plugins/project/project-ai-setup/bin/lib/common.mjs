// Helpers shared by the ai-setup scripts. Standard library only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIB = path.dirname(fileURLToPath(import.meta.url));

export function loadData(name) {
  return JSON.parse(fs.readFileSync(path.join(LIB, name), 'utf8'));
}

// --flag value, --flag=value and bare --switch. Positional arguments go in `_`.
export function parseArgs(argv, switches = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { out._.push(arg); continue; }
    const [key, inline] = arg.slice(2).split(/=(.*)/s, 2);
    if (inline !== undefined) out[key] = inline;
    else if (switches.includes(key)) out[key] = true;
    else if (i + 1 < argv.length) { out[key] = argv[i + 1]; i += 1; }
    else throw new Error(`--${key} needs a value`);
  }
  return out;
}

export const list = (value) => (value === undefined || value === true ? [] : String(value).split(',').map((s) => s.trim()).filter(Boolean));

export function exists(file) {
  try { fs.statSync(file); return true; } catch { return false; }
}

export function isDir(file) {
  try { return fs.statSync(file).isDirectory(); } catch { return false; }
}

export function readText(file, limit = 1024 * 1024) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > limit) return null;
    return fs.readFileSync(file, 'utf8');
  } catch { return null; }
}

// Returns undefined when the file is absent and throws with the file name when it is not valid JSON.
export function readJson(file) {
  const text = readText(file, 8 * 1024 * 1024);
  if (text === null) return undefined;
  try { return JSON.parse(text); } catch (error) { throw new Error(`${file} is not valid JSON: ${error.message}`); }
}

// True when `file` is a symlink, including one that points at nothing. lstat does not follow it.
export function isSymlink(file) {
  try { return fs.lstatSync(file).isSymbolicLink(); } catch { return false; }
}

// Throws a one-line error when `file` is a symlink. Call it before any write that must stay inside the project.
export function refuseSymlink(file) {
  if (isSymlink(file)) throw new Error(`${file} is a symlink. Refusing to write through it. Remove the link and run again.`);
}

// Creates a new file. Never replaces one: the exclusive flag fails on any existing path, a dangling symlink included.
export function createFile(file, text) {
  refuseSymlink(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { flag: 'wx' });
}

// Rewrites a file that exists. Refuses a symlink, and O_NOFOLLOW closes the gap between the check and the open.
export function updateFile(file, text) {
  refuseSymlink(file);
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_TRUNC | (fs.constants.O_NOFOLLOW ?? 0));
  try { fs.writeFileSync(fd, text); } finally { fs.closeSync(fd); }
}

// Creates the file, or rewrites it when it exists. Refuses a symlink either way.
export function writeText(file, text) {
  if (lexists(file)) updateFile(file, text);
  else createFile(file, text);
}

export function writeJson(file, value) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

// True when something is at `file`, a symlink included. Does not follow it.
export function lexists(file) {
  try { fs.lstatSync(file); return true; } catch { return false; }
}

// A simple wildcard test for one path segment: `*` matches any run of characters.
export function wildcard(pattern) {
  const escaped = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${escaped}$`);
}

// True when `rel` exists under `root`. A `*` in the last segment matches any name in that folder.
export function pathMatches(root, rel) {
  if (!rel.includes('*')) return exists(path.join(root, rel));
  const dir = path.join(root, path.dirname(rel));
  const re = wildcard(path.basename(rel));
  try { return fs.readdirSync(dir).some((name) => re.test(name)); } catch { return false; }
}
