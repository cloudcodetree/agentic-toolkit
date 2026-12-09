// The run folder's layout: <run>/<scenario>/<size>/result.json, with verdicts.json beside it once
// judged. The judge, the report, the step list and the issue filer all read it through here.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const isDir = path => { try { return statSync(path).isDirectory(); } catch { return false; } };

/** Every result folder in the run: [{ id, size, dir }], sorted. */
export function resultDirs(runDir) {
  if (!isDir(runDir)) return [];
  const out = [];
  for (const id of readdirSync(runDir).sort()) {
    if (!isDir(join(runDir, id))) continue;
    for (const size of readdirSync(join(runDir, id)).sort()) {
      const dir = join(runDir, id, size);
      if (existsSync(join(dir, 'result.json'))) out.push({ id, size, dir });
    }
  }
  return out;
}

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));

/** Every result in the run with its verdicts, or null where the judge has not written them. */
export function readRun(runDir) {
  return resultDirs(runDir).map(({ dir }) => ({
    dir,
    result: readJson(join(dir, 'result.json')),
    verdicts: existsSync(join(dir, 'verdicts.json')) ? readJson(join(dir, 'verdicts.json')) : null,
  }));
}
