// gate-status [--flush] [--repo <dir>]
//
// The push gate's recent outcomes without reading the whole autopush log: the last three autopush
// runs (commit, outcome, verdict, the line that blocked), any push waiting to go, and the last five
// pushes that skipped the review. `--flush` cancels a waiting push and pushes HEAD now, in the
// foreground, through the gate, then prints the same summary lines for that run.
// Exit 0, or 1 when --flush could not push.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutInfo, git, main, parseArgs, repoRoot, sayer } from './common.mjs';
import { autopushFiles, cancelPending } from './gate-autopush.mjs';

const SHIM = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'gate-autopush');
const KEY = /^\[(gate-pre-push|gate-review|autopush)\] (BLOCKED|VERDICT|passed|SKIP_REVIEW|docs-only|pushed|PUSH FAILED)|^\[gate-pre-push\] passed/;

/** The runs of an autopush log, newest last: { head, outcome, verdict, blocked }. */
export function summarize(text) {
  const runs = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('=== ')) { runs.push({ head: line, outcome: '', verdict: '', blocked: '' }); continue; }
    const run = runs.at(-1);
    if (!run) continue;
    if (/^\[autopush\] (pushed|PUSH FAILED)/.test(line)) run.outcome = line;
    else if (/^\[gate-review\] (BLOCKED: )?VERDICT: /.test(line)) run.verdict = line;
    else if (/BLOCKED/.test(line) && /^\[(gate-pre-push|gate-review|gate-scan)\]/.test(line) && !run.blocked) run.blocked = line;
  }
  return runs;
}

export const cli = (argv) => main('gate-status', () => {
  const say = sayer('gate');
  const { flags } = parseArgs(argv, ['repo']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const { log, pid } = autopushFiles(repo);

  if (flags.flush) {
    if (cancelPending(repo)) say('cancelled the waiting autopush');
    const branch = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).out.trim();
    if (!branch) throw new Error('detached HEAD: nothing to flush');
    const sha = git(repo, ['rev-parse', 'HEAD']).out.trim();
    const done = spawnSync(process.execPath, [SHIM, 'push', sha, branch, '--repo', repo], { encoding: 'utf8', env: { ...process.env, NO_AUTOPUSH: '1' } });
    const out = `${done.stdout}${done.stderr}`;
    appendFileSync(log, out);
    for (const line of out.split('\n')) if (KEY.test(line)) process.stdout.write(`${line}\n`);
    return done.status === 0 ? 0 : 1;
  }

  const skips = path.join(checkoutInfo(repo).commonDir, 'quality-ci-gates', 'skips.log');
  if (existsSync(skips)) {
    const last = readFileSync(skips, 'utf8').split('\n').filter(Boolean).slice(-5);
    if (last.length) { say('pushes that skipped the review, last five:'); for (const l of last) process.stdout.write(`   ${l}\n`); }
  }
  if (existsSync(pid)) say(`an autopush is waiting for ${git(repo, ['rev-parse', '--short', 'HEAD']).out.trim()} (gate-status --flush pushes now)`);
  if (!existsSync(log)) { say('no autopush log yet'); return 0; }
  for (const run of summarize(readFileSync(log, 'utf8')).slice(-3)) {
    process.stdout.write(`${run.head}\n   ${run.outcome || '[autopush] still running'}\n`);
    if (run.verdict) process.stdout.write(`   ${run.verdict}\n`);
    if (run.blocked) process.stdout.write(`   ${run.blocked}\n`);
  }
  return 0;
});
