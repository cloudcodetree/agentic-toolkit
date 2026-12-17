// The run folder's layout: <run>/<scenario>/<size>/result.json, with verdicts.json beside it once
// judged. The judge, the report, the step list and the issue filer all read it through here.
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const isDir = path => { try { return statSync(path).isDirectory(); } catch { return false; } };
const isLink = path => { try { return lstatSync(path).isSymbolicLink(); } catch { return false; } };

/** Every result folder in the run: [{ id, size, dir }], sorted. A scenario or size folder that is a
 *  link is never followed, since the judge and the report write into it: it is left out of the
 *  list and its path is pushed onto `links`, so the caller can refuse or report it. */
export function resultDirs(runDir, links = []) {
  if (!isDir(runDir)) return [];
  const out = [];
  for (const id of readdirSync(runDir).sort()) {
    if (isLink(join(runDir, id))) { links.push(join(runDir, id)); continue; }
    if (!isDir(join(runDir, id))) continue;
    for (const size of readdirSync(join(runDir, id)).sort()) {
      const dir = join(runDir, id, size);
      if (isLink(dir)) links.push(dir);
      else if (isDir(dir) && existsSync(join(dir, 'result.json'))) out.push({ id, size, dir });
    }
  }
  return out;
}

/** Throws when the run holds a linked result folder: a reader must not pass a run it did not read. */
export function refuseLinkedResults(links) {
  if (links.length) throw new Error(`${links.join(', ')} ${links.length === 1 ? 'is a symlink' : 'are symlinks'} in the run folder. Results there are not read. Remove the link and run again.`);
}

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

/** Every result in the run with its verdicts, or null where the judge has not written them. */
export function readRun(runDir) {
  const links = [];
  const dirs = resultDirs(runDir, links);
  refuseLinkedResults(links);
  return dirs.map(({ dir }) => ({
    dir,
    result: readJson(join(dir, 'result.json')),
    verdicts: existsSync(join(dir, 'verdicts.json')) ? readJson(join(dir, 'verdicts.json')) : null,
  }));
}
