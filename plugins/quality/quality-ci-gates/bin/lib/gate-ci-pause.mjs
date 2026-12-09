// gate-ci-pause pause | resume | status [--repo <dir>]
//
// Turns the repository's GitHub workflows off for a while, to stop spending runner minutes, and
// back on. `pause` disables every active workflow not named in `ci_pause.keep` and writes down
// which it turned off; `resume` turns back on exactly those, so a workflow that was already off
// stays off. The record lives in <git common dir>/quality-ci-gates/ci-paused.txt. Needs gh, signed
// in. Exit 0 done, 1 a gh call failed, 2 bad usage.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkoutInfo, loadConfig, main, parseArgs, repoRoot, sayer } from './common.mjs';

/** `gh workflow list --all` output to [{ name, state }]. */
export function parseWorkflows(text) {
  return text.split('\n').filter(Boolean).map((l) => l.split('\t')).filter((p) => p.length >= 2).map(([name, state]) => ({ name, state }));
}

export const cli = (argv) => main('gate-ci-pause', () => {
  const say = sayer('ci-pause');
  const { flags, words } = parseArgs(argv, ['repo']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const keep = loadConfig(repo).ci_pause.keep;
  const dir = path.join(checkoutInfo(repo).commonDir, 'quality-ci-gates');
  mkdirSync(dir, { recursive: true });
  const record = path.join(dir, 'ci-paused.txt');
  const recorded = existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean) : [];
  const gh = (args) => spawnSync('gh', args, { cwd: repo, encoding: 'utf8' });
  const what = words[0] ?? 'status';

  if (what === 'pause') {
    const list = gh(['workflow', 'list', '--all']);
    if (list.status !== 0) { say(`gh could not list the workflows: ${(list.stderr || list.error?.message || '').trim()}`); return 1; }
    const paused = new Set(recorded);
    let status = 0;
    for (const { name, state } of parseWorkflows(list.stdout)) {
      if (keep.includes(name)) { say(`${name}: kept on (ci_pause.keep)`); continue; }
      if (state !== 'active') { say(`${name} was not active (${state}): left alone`); continue; }
      if (gh(['workflow', 'disable', name]).status === 0) { paused.add(name); say(`disabled ${name}`); } else { say(`could not disable ${name}`); status = 1; }
    }
    writeFileSync(record, [...paused].map((n) => `${n}\n`).join(''));
    return status;
  }
  if (what === 'resume') {
    if (!recorded.length) { say('nothing recorded as paused'); return 0; }
    const failed = recorded.filter((name) => {
      const done = gh(['workflow', 'enable', name]).status === 0;
      say(done ? `enabled ${name}` : `could not enable ${name}`);
      return !done;
    });
    if (failed.length) { writeFileSync(record, failed.map((n) => `${n}\n`).join('')); return 1; }
    rmSync(record, { force: true });
    return 0;
  }
  if (what === 'status') {
    const list = gh(['workflow', 'list', '--all']);
    process.stdout.write(list.stdout ?? '');
    if (recorded.length) say(`paused by gate-ci-pause: ${recorded.join(', ')}`);
    return list.status === 0 ? 0 : 1;
  }
  say('usage: gate-ci-pause pause | resume | status');
  return 2;
});
