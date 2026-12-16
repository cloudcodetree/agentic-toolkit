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

/** The root to check `dir` against: `project` when `dir` is inside it, else `dir` itself, an
 *  output folder set or named outside the project, refused when it is a link. */
export function trustedRoot(project, dir) {
  const full = path.resolve(dir);
  const rel = path.relative(path.resolve(project), full);
  if (rel === '' || !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))) return path.resolve(project);
  refuseLinks(full);
  return full;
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
