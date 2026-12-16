// gate-run <check> [<check> ...] | --from <settings key> [--allow-empty] [--repo <dir>] [--config <file>]
//
// Runs many checks at once and names the ones that failed. A word ending in .mjs or .js runs with
// node, .sh with bash, .py with python3; a word with a space runs through the shell. Every check
// runs even after one fails, so one run reports every failure. A check's output is printed only
// when it fails. `--from pre_push.commands` runs a command list from the settings, the way CI runs
// what the push gate runs; `--config` names the settings file, so CI can read the base branch's.
// With `--from`, no settings file, a key the file does not set, or an empty list is exit 2: a
// required check that runs nothing must not pass. `--allow-empty` lets an empty list pass.
// GATE_JOBS sets how many run at once (default: cores less one, 2 to 8).
// Exit 0 all passed, 1 any failed, 2 nothing to run or the settings cannot be read.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { CONFIG_FILE, loadConfig, main, parseArgs, repoRoot } from './common.mjs';

function lineFor(word) {
  if (/\s/.test(word)) return word;
  if (/\.(mjs|cjs|js)$/.test(word)) return `node ${word}`;
  if (word.endsWith('.sh')) return `bash ${word}`;
  if (word.endsWith('.py')) return `python3 ${word}`;
  return word;
}

function runOne(word, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(lineFor(word), { shell: true, cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { out += c; });
    child.on('close', (code) => resolve({ word, code, out }));
    child.on('error', (error) => resolve({ word, code: 127, out: error.message }));
  });
}

/** Runs every check; resolves to { failed: [{word, out}], seconds }. */
export async function runAll(words, { cwd = process.cwd(), env = process.env, jobs } = {}) {
  const width = Number(jobs) || Number(process.env.GATE_JOBS) || Math.max(2, Math.min(8, availableParallelism() - 1));
  const started = Date.now();
  const failed = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, words.length) }, async () => {
    while (next < words.length) {
      const result = await runOne(words[next++], { cwd, env });
      if (result.code !== 0) failed.push(result);
    }
  }));
  return { failed, seconds: Math.round((Date.now() - started) / 1000) };
}

export const cli = (argv) => main('gate-run', async () => {
  const { flags, words } = parseArgs(argv, ['from', 'repo', 'config']);
  let list = words;
  if (flags.from) {
    const repo = repoRoot(flags.repo ?? process.cwd());
    if (!repo) throw new Error('not in a git checkout');
    const config = loadConfig(repo, flags.config);
    if (!config._file) throw new Error(`no settings file to read ${flags.from} from (${flags.config ?? CONFIG_FILE})`);
    const keys = flags.from.split('.');
    const pick = (obj) => keys.reduce((v, key) => (v !== null && typeof v === 'object' ? v[key] : undefined), obj);
    if (pick(config._given) === undefined) throw new Error(`${flags.from} is not set in ${flags.config ?? CONFIG_FILE}`);
    const value = pick(config);
    if (!Array.isArray(value)) throw new Error(`${flags.from} is not a list in the settings`);
    list = value;
  }
  if (!list.length) {
    if (flags.from && flags['allow-empty']) {
      process.stdout.write(`[gate-run] ${flags.from} is empty: nothing to run\n`);
      return 0;
    }
    process.stdout.write(flags.from ? `[gate-run] ${flags.from} is empty: nothing to run, which is not a pass (--allow-empty if that is intended)\n` : '[gate-run] nothing to run\n');
    return 2;
  }
  const { failed, seconds } = await runAll(list);
  for (const f of failed) process.stdout.write(`FAIL ${f.word}\n${f.out}\n`);
  if (failed.length) { process.stdout.write(`FAIL ${failed.length} of ${list.length}: ${failed.map((f) => f.word).join(', ')}\n`); return 1; }
  process.stdout.write(`PASS ${list.length} check(s) in ${seconds} s\n`);
  return 0;
});
