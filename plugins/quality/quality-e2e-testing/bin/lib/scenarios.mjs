// The project's scenario files read and selected, shared by e2e-run and e2e-select.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { loadConfig, targetOrigins } from './config.mjs';
import { readScenario } from './scenario.mjs';
import { runGit, select, staleCovers } from './select.mjs';

/** Every scenario file, read. A refused file throws, naming the file and the reason. */
export function loadScenarios(config) {
  if (!existsSync(config.scenarioDir)) throw new Error(`no scenario folder at ${relative(config.root, config.scenarioDir) || '.'}: run the set-up-e2e skill first`);
  const known = { sizes: Object.keys(config.sizes), targets: Object.keys(config.targets), origins: targetOrigins(config) };
  return readdirSync(config.scenarioDir).filter(f => f.endsWith('.json')).sort().map(f => {
    const path = join(config.scenarioDir, f);
    const read = readScenario(readFileSync(path, 'utf8'), f, known);
    if (!read.ok) throw new Error(`${relative(config.root, path)}: ${read.why}`);
    return { ...read.scenario, file: relative(config.root, path).split('\\').join('/') };
  });
}

/** The scenarios for `target` that this run takes, with select's reason. */
export function pick(config, target, env = process.env) {
  const all = loadScenarios(config).filter(s => s.targets.includes(target));
  const chosen = select(all, { env, sourceGlobs: config.sourceGlobs, baseRef: env.E2E_BASE || config.baseRef, git: runGit(config.root) });
  return { ...chosen, scenarios: all.filter(s => chosen.picked.includes(s.id)) };
}

/** e2e-select [--check]: what a run would take and why. With --check, every scenario file is read
 *  and every covers glob is held to the tracked files; exit 1 on any problem. */
export function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  if (argv.includes('--check')) {
    const all = loadScenarios(config);
    let tracked;
    try { tracked = runGit(config.root)(['ls-files', '--cached', '--others', '--exclude-standard']).split('\n').filter(Boolean); } catch {
      throw new Error('--check reads the tracked files with git ls-files, and this folder is not in a git repository');
    }
    const problems = staleCovers(all, tracked);
    for (const problem of problems) console.log(`stale: ${problem}`);
    console.log(`e2e-select: ${all.length} scenario files read, ${problems.length} covers problems`);
    process.exitCode = problems.length ? 1 : 0;
    return;
  }
  const target = env.E2E_TARGET || 'local';
  const { picked, why, uncovered } = pick(config, target, env);
  console.log(`[e2e] ${why}`);
  for (const id of picked) console.log(`  ${id}`);
  if (uncovered.length) console.log(`[e2e] changed, and no scenario covers it: ${uncovered.join(', ')}`);
}
