// Writes for the build scripts that never go through a symlink, existing or dangling. Every folder
// from the project root down to the file is checked with lstat. A new file is created with 'wx';
// a file that exists is opened with O_NOFOLLOW.
import fs from 'node:fs';
import path from 'node:path';

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

/** Throws when `file`, or a folder between `root` and it, is a symlink. */
export function refuseLinks(file, root) {
  const rel = path.relative(path.resolve(root), path.resolve(file));
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`${file} is outside ${root}`);
  let at = path.resolve(root);
  for (const part of rel.split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    let stat;
    try { stat = fs.lstatSync(at); } catch { return; }
    if (stat.isSymbolicLink()) throw new Error(`${at} is a symlink. Refusing to write through it. Remove the link and run again.`);
  }
}

/** Creates or rewrites `file` under `root`, and its folder. Refuses a symlink on the way. */
export function writeFileSafe(file, data, root) {
  refuseLinks(file, root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let exists = true;
  try { fs.lstatSync(file); } catch { exists = false; }
  if (!exists) { fs.writeFileSync(file, data, { flag: 'wx' }); return; }
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_TRUNC | NOFOLLOW);
  try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
}

/** Removes a folder under `root`, refusing when it or a folder above it is a symlink. */
export function removeTree(dir, root) {
  refuseLinks(dir, root);
  fs.rmSync(dir, { recursive: true, force: true });
}
