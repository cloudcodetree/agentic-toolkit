// The judge: one headless Claude call per result folder. It reads that folder's screenshots and
// marks each checkpoint pass or doubt, and verdicts.json is written beside result.json.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { resultDirs } from './run-dir.mjs';
import { refuseLinks, safeWrite, trustedPlace } from './safe-write.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_REPLY = 16 * 1024 * 1024;
const WHY_LIMIT = 300;

/** Used when the project has no house-rules file: rules true of almost any screen. */
export const DEFAULT_RULES = [
  '- No emoji used as icons.',
  '- A sheet, menu or dropdown never covers the whole screen.',
  '- No text cut off mid-word without an ellipsis, and nothing overlapping other content.',
].join('\n');

const safeParse = text => { try { return JSON.parse(text); } catch { return null; } };

/** One result's checkpoints, as the judge reads them. */
export const checkpointsOf = result => result.checks.map(c => ({
  id: c.id, sentence: c.sentence, screenshot: c.screenshot, before: c.before,
  console: result.steps.find(s => s.index === c.index)?.consoleErrors ?? [],
}));

export const inputText = checkpoints => checkpoints.map(c => [
  `## ${c.id}`,
  `Screenshot: ${c.screenshot}`,
  `Should show: ${c.sentence}`,
  `Step before it: ${c.before || '(the page opened)'}`,
  `Console errors in that step: ${c.console.length ? c.console.join(' | ') : 'none'}`,
].join('\n')).join('\n\n') + '\n';

/** The command line's JSON reply read into one verdict per id in `ids`, or why it cannot be. */
export function readVerdicts(stdout, ids) {
  const reply = safeParse(stdout);
  if (!reply) return { ok: false, why: 'the reply is not JSON' };
  const answer = reply.structured_output ?? (typeof reply.result === 'string' ? safeParse(reply.result) : null);
  const list = answer?.verdicts;
  if (!Array.isArray(list)) return { ok: false, why: 'no verdicts in the reply' };
  const byId = new Map();
  for (const v of list) {
    if (!ids.includes(v?.id) || byId.has(v.id)) return { ok: false, why: `an unexpected or repeated id ${v?.id}` };
    if (v.verdict !== 'pass' && v.verdict !== 'doubt') return { ok: false, why: `${v.id}: verdict ${v.verdict}` };
    if (typeof v.why !== 'string' || !v.why.trim()) return { ok: false, why: `${v.id}: no reason given` };
    byId.set(v.id, { id: v.id, verdict: v.verdict, why: v.why.trim().slice(0, WHY_LIMIT), rule: typeof v.rule === 'string' ? v.rule : '' });
  }
  if (byId.size !== ids.length) return { ok: false, why: `${ids.length - byId.size} checkpoints without a verdict` };
  return { ok: true, verdicts: ids.map(id => byId.get(id)), usage: reply.usage ?? null };
}

/** One result judged. `ask(dir)` is the Claude call; it is asked at most twice. `root` is the
 *  trusted folder above `dir`: no link between it and the written file is followed. */
export async function judge(result, dir, ask, root) {
  const checkpoints = checkpointsOf(result);
  if (checkpoints.length === 0) return { judged: true, verdicts: [] };
  const ids = checkpoints.map(c => c.id);
  safeWrite(join(dir, 'judge-input.md'), inputText(checkpoints), { root });
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const read = readVerdicts(await ask(dir), ids);
    if (read.ok) return { judged: true, verdicts: read.verdicts, usage: read.usage };
    why = read.why;
  }
  return { judged: false, why };
}

/** The canary's checks are planted wrong: a judge that passes either is not trusted this run. */
export const trusted = checks => checks.length > 0 && checks.every(c => c.verdict === 'doubt');

/** The judge's instructions: the plugin's prompt with the app's name and its house rules. */
export function promptFor(config) {
  const rulesFile = config.inE2e(config.judge.rules);
  const rules = existsSync(rulesFile) ? readFileSync(rulesFile, 'utf8').trim() : DEFAULT_RULES;
  return readFileSync(join(HERE, 'judge-prompt.md'), 'utf8').replace('{{APP}}', () => config.appName).replace('{{HOUSE_RULES}}', () => rules);
}

/** The arguments that keep the call read-only, confined to the result folder, schema-bound and
 *  unsaved. The prompt goes last. */
export const claudeArgs = ({ model, schema, prompt }) => ['-p', '--model', model, '--restricted', '--tools', 'Read',
  '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json', '--json-schema', schema, prompt];

/** The real call, run inside the result folder. A call past `timeoutMs` is stopped and answers
 *  nothing, which judge() asks once more. */
export function askClaude({ cli = 'claude', model, schema, prompt, timeoutMs }) {
  return dir => new Promise(resolve => {
    const child = spawn(cli, claudeArgs({ model, schema, prompt }), { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { if (out.length < MAX_REPLY) out += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', code => { clearTimeout(timer); resolve(code === null ? '' : out); });
  });
}

/** `work(item)` over every item, at most `jobs` at once. */
export async function pool(items, jobs, work) {
  let next = 0;
  const lane = async () => { while (next < items.length) await work(items[next++]); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, lane));
}

/** e2e-judge [run folder] [--only a,b] */
export async function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? new Set(String(argv[onlyAt + 1] ?? '').split(',').filter(Boolean)) : null;
  const named = argv.find((arg, i) => !arg.startsWith('--') && argv[i - 1] !== '--only') ?? config.outDir;
  const { dir: runDir, root } = trustedPlace(config.root, named);
  refuseLinks(runDir, root);
  const links = [];
  const dirs = resultDirs(runDir, links).filter(d => !only || only.has(d.id));
  // A linked folder is never written into, and never passed over in silence.
  for (const link of links) console.error(`e2e-judge: ${link} is a symlink, not judged. Remove the link and run again.`);
  if (links.length) process.exitCode = 1;
  if (!dirs.length) {
    console.log(`e2e-judge: no result.json under ${named}. Run e2e-run first.`);
    process.exitCode = 1;
    return;
  }
  const ask = askClaude({
    cli: env.E2E_CLAUDE || 'claude',
    model: env.E2E_JUDGE_MODEL || config.judge.model,
    schema: readFileSync(join(HERE, 'judge-schema.json'), 'utf8').trim(),
    prompt: promptFor(config),
    timeoutMs: config.judge.timeoutMs,
  });
  const tokens = { input: 0, output: 0 };
  await pool(dirs, Number(env.E2E_JUDGE_JOBS) || config.judge.jobs, async ({ id, size, dir }) => {
    const verdicts = await judge(JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')), dir, ask, root);
    safeWrite(join(dir, 'verdicts.json'), JSON.stringify(verdicts, null, 2), { root });
    const usage = verdicts.usage ?? {};
    tokens.input += (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    tokens.output += usage.output_tokens ?? 0;
    const said = verdicts.judged ? verdicts.verdicts.map(v => v.verdict).join(' ') || 'nothing to judge' : `not judged, ${verdicts.why}`;
    console.log(`judge: ${id} @${size}: ${said}`);
  });
  console.log(`judge: ${dirs.length} folders, about ${tokens.input} input and ${tokens.output} output tokens`);
}
