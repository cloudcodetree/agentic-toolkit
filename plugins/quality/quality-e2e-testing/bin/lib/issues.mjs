// Certain findings filed as GitHub issues with the gh command line: one open issue per finding
// signature, under one label. A run comments when a finding comes back and says "Passing again"
// once when a scenario that ran no longer finds it. A run never closes an issue: a person does.
import { spawnSync } from 'node:child_process';
import { loadConfig } from './config.mjs';
import { findingsOf } from './findings.mjs';
import { redactUrlsIn } from './redact.mjs';
import { readRun } from './run-dir.mjs';

export const LABEL = 'e2e';
export const marker = sig => `<!-- e2e-signature: ${sig} -->`;
export const signatureIn = body => /<!-- e2e-signature: (\S+) -->/.exec(body ?? '')?.[1] ?? null;
const PASSING = 'Passing again';
const detail = f => [`**Kind:** ${f.kind}`, `**Where:** ${f.scenario} @${f.size}, step ${f.step}`, '', '```', redactUrlsIn(f.detail).slice(0, 4000), '```'].join('\n');
const lastSays = (issue, start) => (issue.comments?.at(-1)?.body ?? '').startsWith(start);

/** What to do: a new issue per new signature; a comment when a finding is back after passing (or
 *  on its first recurrence); one "Passing again" when a scenario that ran no longer finds it.
 *  `ran` holds "<scenario>/<size>" for every result in this run. */
export function plan(found, open, ran, runUrl) {
  const bySig = new Map(open.map(issue => [signatureIn(issue.body), issue]).filter(([sig]) => sig));
  const actions = [], seen = new Set();
  for (const f of found) {
    if (seen.has(f.signature)) continue;
    seen.add(f.signature);
    const issue = bySig.get(f.signature);
    if (!issue) {
      actions.push({ create: { title: `e2e: ${f.kind} in ${f.scenario} @${f.size}, step ${f.step}`, body: `${marker(f.signature)}\n${detail(f)}\n\nRun: ${runUrl}` } });
    } else if (!issue.comments?.length || lastSays(issue, PASSING)) {
      actions.push({ comment: issue.number, body: `Found again in ${runUrl}.\n\n${detail(f)}` });
    }
  }
  for (const [sig, issue] of bySig) {
    const [scenario, size] = sig.split('/');
    if (seen.has(sig) || !ran.has(`${scenario}/${size}`) || lastSays(issue, PASSING)) continue;
    actions.push({ comment: issue.number, body: `${PASSING} since ${runUrl}.` });
  }
  return actions;
}

function runGh(args) {
  const run = spawnSync('gh', args, { encoding: 'utf8' });
  if (run.error) throw new Error(`gh is not available: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${run.stderr.trim()}`);
  return run.stdout;
}

export function apply(actions, gh = runGh) {
  for (const a of actions) {
    if (a.create) gh(['issue', 'create', '--label', LABEL, '--title', a.create.title, '--body', a.create.body]);
    else gh(['issue', 'comment', String(a.comment), '--body', a.body]);
  }
}

/** e2e-issues [run folder] [--file]: files on CI, or anywhere with --file. */
export function main(argv, env = process.env, gh = runGh) {
  if (!env.GITHUB_ACTIONS && !argv.includes('--file')) {
    console.log('e2e-issues: not on CI, nothing filed (pass --file to file from here)');
    return;
  }
  const runDir = argv.find(arg => !arg.startsWith('--')) ?? loadConfig(undefined, env).outDir;
  const entries = readRun(runDir).filter(e => !e.result.canary && !e.result.skipped);
  const found = entries.flatMap(e => findingsOf(e.result).certain);
  const ran = new Set(entries.map(e => `${e.result.scenario}/${e.result.size}`));
  gh(['label', 'create', LABEL, '--color', 'B60205', '--description', 'Found by the end-to-end run', '--force']);
  const open = JSON.parse(gh(['issue', 'list', '--label', LABEL, '--state', 'open', '--limit', '200', '--json', 'number,body,comments']));
  const runUrl = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : 'a local run';
  const actions = plan(found, open, ran, runUrl);
  apply(actions, gh);
  console.log(`e2e-issues: ${actions.filter(a => a.create).length} filed, ${actions.filter(a => a.comment).length} comments`);
}
