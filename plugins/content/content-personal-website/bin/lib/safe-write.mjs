// Writes that never go through a symlink, existing or dangling. A new file is created with the
// exclusive flag ('wx'), and a file that exists is opened with O_NOFOLLOW, so a link that appears
// between the check and the open still fails.
import fs from 'node:fs';
import path from 'node:path';

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

/** True when something is at `file`, a dangling symlink included. lstat does not follow it. */
export function lexists(file) {
  try { fs.lstatSync(file); return true; } catch { return false; }
}

/** The first symlink at `file` or in a folder between `root` and it, or null. Without `root`,
 *  only `file` itself is checked. Throws when `file` is outside `root`. */
export function linkOnPath(file, root) {
  const full = path.resolve(file);
  if (!root) {
    try { return fs.lstatSync(full).isSymbolicLink() ? full : null; } catch { return null; }
  }
  const base = path.resolve(root);
  const rel = path.relative(base, full);
  if (rel === '') return null;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`${file} is outside ${root}`);
  let at = base;
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    let stat;
    try { stat = fs.lstatSync(at); } catch { return null; }
    if (stat.isSymbolicLink()) return at;
  }
  return null;
}

/** Throws when `file`, or a folder between `root` and it, is a symlink. */
export function refuseLinks(file, root) {
  const link = linkOnPath(file, root);
  if (link) throw new Error(`${link} is a symlink. Refusing to write through it. Remove the link and run again.`);
}

/** True when `file` is `base` or below it. */
export function isInside(base, file) {
  const rel = path.relative(path.resolve(base), path.resolve(file));
  return rel === '' || !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

// The operating system's own links, which a path may pass through: each with the only target it
// may have. Every other symlink on a path is refused, whoever owns it.
export const SYSTEM_LINKS = process.platform === 'darwin'
  ? { '/var': '/private/var', '/tmp': '/private/tmp', '/etc': '/private/etc' }
  : {};

/** `dir` as a real path. Throws when a symlink other than one in SYSTEM_LINKS is on the way to it.
 *  The part of `dir` that does not exist yet is kept as written. `fsx` is for tests. */
export function realDir(dir, fsx = fs) {
  const full = path.resolve(dir);
  let at = path.parse(full).root;
  let found = at;
  const parts = path.relative(at, full).split(path.sep).filter(Boolean);
  let i = 0;
  for (; i < parts.length; i++) {
    at = path.join(at, parts[i]);
    let stat;
    try { stat = fsx.lstatSync(at); } catch { break; }
    if (stat.isSymbolicLink()) {
      const allowed = SYSTEM_LINKS[at];
      if (!allowed || fsx.realpathSync.native(at) !== allowed) throw new Error(`${at} is a symlink on the way to ${full}. Refusing to follow it. Use the real folder.`);
    }
    found = at;
  }
  // realpath.native gives the name as stored on disk, so a case alias resolves to one path.
  return path.join(fsx.realpathSync.native(found), ...parts.slice(i));
}

/** `file` with every link resolved: the deepest existing ancestor's real path, as stored on disk,
 *  then the rest as written; null when that ancestor is a dangling link. Use it to compare places. */
export function realOf(file) {
  let near = path.resolve(file);
  while (!lexists(near) && path.dirname(near) !== near) near = path.dirname(near);
  try { return path.join(fs.realpathSync.native(near), path.relative(near, path.resolve(file))); } catch { return null; }
}

/** Where a run folder is written: { dir, root }. Inside the project, `root` is the project and every
 *  folder below it is checked at each write. Outside it, `dir` is made a real path once, with no
 *  link on the way, and `root` is the deepest strict ancestor of it that exists, never `dir`
 *  itself. Use the returned `dir` for every later write and delete. */
export function trustedPlace(project, dir) {
  if (isInside(project, dir)) return { dir: path.resolve(dir), root: path.resolve(project) };
  const real = realDir(dir);
  // Start above `real`, so the root is always a strict ancestor and `real` itself is checked.
  let root = path.dirname(real);
  while (!lexists(root) && path.dirname(root) !== root) root = path.dirname(root);
  return { dir: real, root };
}

/** Creates a new file, and its folder. Fails on any existing path, a dangling symlink included. */
export function createFile(file, data, { root, mode } = {}) {
  refuseLinks(file, root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data, { flag: 'wx', ...(mode === undefined ? {} : { mode }) });
}

/** Rewrites a file that exists. Refuses a symlink. */
export function updateFile(file, data, { root } = {}) {
  refuseLinks(file, root);
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_TRUNC | NOFOLLOW);
  try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
}

/** Creates the file, or rewrites it when it exists. Refuses a symlink either way. */
export function safeWrite(file, data, options = {}) {
  if (lexists(file)) updateFile(file, data, options);
  else createFile(file, data, options);
}
