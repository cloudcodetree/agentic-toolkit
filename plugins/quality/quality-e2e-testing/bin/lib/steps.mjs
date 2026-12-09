// What each scenario did, one line per scenario and size: each step's verb, and FAILED with its
// error where a step failed. The quickest read of a run before the judge spends tokens.
import { loadConfig } from './config.mjs';
import { readRun } from './run-dir.mjs';

export function stepsLine(result) {
  const head = `${result.scenario} @${result.size}`;
  if (result.skipped) return `${head}: skipped, ${result.skipped}`;
  const verbs = result.steps.map(s => s.verb + (s.ok ? '' : ` FAILED: ${s.error}`)).join(' | ');
  return `${head}: ${verbs}${result.crashed ? ' | CRASHED' : ''}`;
}

/** e2e-steps [id ...]: every result, or only the scenarios named. Exit 1 when any step failed. */
export function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  const ids = argv.filter(arg => !arg.startsWith('--'));
  const entries = readRun(config.outDir).filter(e => !ids.length || ids.includes(e.result.scenario));
  if (!entries.length) {
    console.log(`e2e-steps: no results in ${config.outDir}`);
    process.exitCode = 1;
    return;
  }
  for (const { result } of entries) console.log(stepsLine(result));
  process.exitCode = entries.some(e => e.result.crashed || e.result.steps.some(s => !s.ok)) ? 1 : 0;
}
