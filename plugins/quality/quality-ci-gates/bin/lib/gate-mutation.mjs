// gate-mutation [--since <range>] [--verbose] [--repo <dir>] [--config <file>]
//
// Every mutation switch still guards something. A check that cannot fail is not a check, and the
// proof that it can fail rots: a refactor deletes the line a switch rewrites and the guard quietly
// guards nothing. A mutation switch is how a test keeps that proof:
//   - the test reads an environment variable NAME_MUTATION and, when it is set, breaks the code it
//     guards on the way in (rewrites one line of the source it loads, swaps one function);
//   - the test's own text documents each value, `NAME_MUTATION=value`, next to what it breaks.
// This script finds the tests (tracked files matching `mutation.tests`), runs each clean (it must
// pass), then once per documented switch, and each must FAIL ON AN ASSERTION. Still green, a dead
// anchor (a message naming "mutation anchor", "anchor not found" or "unknown NAME_MUTATION"), a
// crash and a timeout all fail this check, and so does a switch a test names with no documented value.
// A test that says `mutation-check needs <path>` is skipped where that path is missing, and says so.
// A test that says `mutation-check runs from <dir>` runs from there; others from the repo root.
// --since <range> (or GATE_SINCE) runs only the tests the range changed or that name a changed file
// by its file name; a change to `mutation.shared` (a lockfile, a shared helper) runs them all.
// Runners by extension: .mjs/.js/.cjs node, .sh bash, .py python3.
// Exit 0 every switch guards, 1 a problem, 2 could not run.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { git, gitOut, loadConfig, main, matcher, parseArgs, repoRoot, sayer } from './common.mjs';

const NAMED = /\b([A-Z][A-Z0-9_]*_MUTATION)\b/g;
const DOCUMENTED = /\b([A-Z][A-Z0-9_]*_MUTATION)=([a-z0-9][a-z0-9-]*)\b/g;
const NEEDS = /mutation-check needs ([^\s):'"`\\]+)/;
const RUNS_FROM = /mutation-check runs from ([^\s):'"`\\]+)/;
const DEAD = /mutation anchor|anchor not found|anchor is no longer|unknown [A-Z0-9_]+_MUTATION/i;
const ASSERTED = /AssertionError|ERR_ASSERTION|^\s*not ok\b|^\s*FAIL\b/m;
const RUNNERS = { '.mjs': 'node', '.js': 'node', '.cjs': 'node', '.sh': 'bash', '.py': 'python3' };

/** The switches a test documents, and the names it uses without a documented value. */
export function readSwitches(text) {
  const switches = {};
  for (const [, name, value] of text.matchAll(DOCUMENTED)) {
    switches[name] ??= [];
    if (!switches[name].includes(value)) switches[name].push(value);
  }
  const undocumented = [...new Set([...text.matchAll(NAMED)].map((m) => m[1]))].filter((n) => !switches[n]);
  return { switches, undocumented, needs: NEEDS.exec(text)?.[1], runsFrom: RUNS_FROM.exec(text)?.[1] };
}

/** Whether a test's text names any of these files by file name. */
export function namesAny(text, files) {
  return files.some((f) => {
    const base = path.basename(f);
    const stem = base.replace(/\.[^.]+$/, '');
    return text.includes(base) || new RegExp(`[/'"\`]${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`).test(text);
  });
}

/** How one run is judged: null when it failed on an assertion, else why it does not count. */
export function verdictOf({ code, out, timedOut }) {
  if (timedOut) return 'timed out';
  if (code === 0) return 'still green: the test does not notice this mutation';
  if (DEAD.test(out)) return 'dead anchor: the mutation can no longer be applied';
  if (ASSERTED.test(out)) return null;
  return 'failed without an assertion: a crash is not a guard';
}

const baseEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.endsWith('_MUTATION') && k !== 'GATE_SINCE'));

function runTest(repo, entry, extra, timeoutMs) {
  return new Promise((resolve) => {
    const runner = RUNNERS[path.extname(entry.file)] ?? 'node';
    const child = spawn(runner, [path.relative(entry.cwd, path.join(repo, entry.file))], { cwd: entry.cwd, env: { ...baseEnv(), ...extra } });
    let out = ''; let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { out += c; });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, timedOut }); });
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: 127, out: error.message, timedOut }); });
  });
}

async function pool(items, work) {
  const width = Math.max(1, Math.min(8, availableParallelism() - 1));
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await work(items[i]); }
  }));
  return results;
}

export const cli = (argv) => main('gate-mutation', async () => {
  const say = sayer('gate-mutation');
  const { flags } = parseArgs(argv, ['since', 'repo', 'config']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const config = loadConfig(repo, flags.config).mutation;
  const isTest = matcher(config.tests);
  const tracked = gitOut(repo, ['-c', 'core.quotePath=false', 'ls-files']).split('\n').filter((f) => f && isTest(f) && existsSync(path.join(repo, f)));
  const problems = [];
  let entries = [];
  for (const file of tracked) {
    const text = readFileSync(path.join(repo, file), 'utf8');
    const s = readSwitches(text);
    for (const name of s.undocumented) problems.push(`${file}: names ${name} but documents no ${name}=value, so nothing runs it`);
    if (Object.keys(s.switches).length) entries.push({ file, text, cwd: path.join(repo, s.runsFrom ?? '.'), ...s });
  }
  const total = entries.length;
  const since = flags.since ?? process.env.GATE_SINCE;
  if (since) {
    const r = git(repo, ['diff', '--name-only', '--no-renames', since]);
    if (!r.ok) throw new Error(`cannot read ${since}: ${r.err.trim()}`);
    const changed = r.out.split('\n').filter(Boolean);
    if (!changed.some(matcher(config.shared))) entries = entries.filter((e) => changed.includes(e.file) || namesAny(e.text, changed));
  }
  const skipped = entries.filter((e) => e.needs && !existsSync(path.join(repo, e.needs)));
  entries = entries.filter((e) => !skipped.includes(e));
  const timeout = config.timeout_seconds * 1000;
  const clean = await pool(entries, (e) => runTest(repo, e, {}, timeout));
  const jobs = [];
  entries.forEach((e, i) => {
    if (clean[i].code !== 0 || clean[i].timedOut) { problems.push(`${e.file}: fails with no mutation, so no mutation of it can be judged`); return; }
    for (const [name, values] of Object.entries(e.switches)) for (const value of values) jobs.push({ e, name, value });
  });
  const results = await pool(jobs, (j) => runTest(repo, j.e, { [j.name]: j.value }, timeout));
  results.forEach((result, i) => {
    const { e, name, value } = jobs[i];
    const wrong = verdictOf(result);
    if (flags.verbose) say(`${wrong ? 'FAIL' : 'red '} ${name}=${value} ${e.file}`);
    if (wrong) problems.push(`${name}=${value} (${e.file}): ${wrong}`);
  });
  for (const e of skipped) say(`SKIP ${e.file}: needs ${e.needs}, not built here`);
  if (problems.length) {
    for (const p of problems) say(`FAIL ${p}`);
    say(`${problems.length} problem(s). A mutation that cannot fail guards nothing.`);
    return 1;
  }
  say(since ? `PASS ${jobs.length} switch(es) in ${entries.length} of ${total} test(s), the ones ${since} could break, turn their test red`
    : `PASS all ${jobs.length} switch(es) in ${total} test(s) turn their test red`);
  return 0;
});
