// gate-autopush schedule | push <sha> <branch> [--after <seconds>] | sync <sha>   [--repo <dir>]
//
// Batched autopush, for a checkout where every commit should reach the remote through the push gate
// without anyone typing `git push`. Off unless `autopush.enabled` is true.
//   schedule  (post-commit) pins HEAD's sha and pushes it after `autopush.delay_minutes` in the
//             background. A newer commit cancels a push still waiting and restarts the clock, so a
//             burst of commits costs one gate run. Pinned, because git resolves a branch name after
//             the pre-push review, and a commit made while a review runs would ride along unjudged.
//             A session worktree's branch (worktree.branch_prefix) never autopushes: it lands with
//             gate-worktree land. NO_AUTOPUSH=1 skips it. Never fails a commit.
//   push      the background half: waits, merges the remote's branch in first when it moved (sync),
//             then `git push <remote> <sha>:refs/heads/<branch>`. Writes to the autopush log.
//   sync      prints the commit to push: <sha> when the remote's branch is an ancestor, nothing when
//             <sha> is already there, or a merge of the remote's branch into <sha>, worked out by
//             git merge-tree and only fast-forwarded into the checkout, so a conflict or an
//             uncommitted file in the way touches nothing. Never a rebase: commits keep their ids.
// The log and the waiting push's pid live in <git dir>/quality-ci-gates/. gate-status reads them.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutInfo, git, gitOut, loadConfig, main, parseArgs, repoRoot, sayer } from './common.mjs';

const SHIM = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'gate-autopush');

export function autopushFiles(repo) {
  const dir = path.join(checkoutInfo(repo).gitDir, 'quality-ci-gates');
  mkdirSync(dir, { recursive: true });
  return { log: path.join(dir, 'autopush.log'), pid: path.join(dir, 'autopush.pid') };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Cancels a push still waiting. Returns true when one was cancelled. */
export function cancelPending(repo) {
  const { pid } = autopushFiles(repo);
  if (!existsSync(pid)) return false;
  const id = Number(readFileSync(pid, 'utf8'));
  rmSync(pid, { force: true });
  if (id && alive(id)) { try { process.kill(id); return true; } catch { return false; } }
  return false;
}

/** The commit to push for <sha>, or '' when it is already on the remote. Throws one sentence when it cannot. */
export function sync(repo, sha, branch, remote) {
  const fetched = git(repo, ['fetch', '-q', '--no-recurse-submodules', remote, branch]);
  const theirs = git(repo, ['rev-parse', '-q', '--verify', `refs/remotes/${remote}/${branch}`]).out.trim();
  if (!fetched.ok || !theirs) return sha;
  if (theirs === sha) return '';
  if (git(repo, ['merge-base', '--is-ancestor', theirs, sha]).ok) return sha;
  if (git(repo, ['merge-base', '--is-ancestor', sha, theirs]).ok) return '';
  if (gitOut(repo, ['rev-parse', 'HEAD']) !== sha) throw new Error(`a newer commit is on ${branch}: its own push merges ${remote}/${branch}`);
  const tree = git(repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', sha, theirs]);
  if (!tree.ok) {
    const files = tree.out.split('\n').slice(1).filter(Boolean);
    throw new Error(`${branch} and ${remote}/${branch} conflict in ${files.join(' ')}: run git pull --no-rebase here and resolve`);
  }
  const merge = gitOut(repo, ['commit-tree', tree.out.split('\n')[0], '-p', sha, '-p', theirs, '-m', `Merge remote-tracking branch '${remote}/${branch}'`]);
  const ff = git(repo, ['merge', '--ff-only', '-q', merge], { env: { ...process.env, NO_AUTOPUSH: '1' } });
  if (!ff.ok) throw new Error(`${branch} could not take ${remote}/${branch}'s changes, an uncommitted file is in the way: commit it, or git pull --no-rebase here`);
  return merge;
}

/** Pushes <sha> to <branch> now, writing to stdout. Returns 0 pushed or nothing to push, 1 failed. */
export function pushNow(repo, sha, branch, config) {
  const say = sayer('autopush');
  process.stdout.write(`=== ${new Date().toISOString().replace('T', ' ').slice(0, 19)} autopush ${branch} (${sha.slice(0, 12)}) ===\n`);
  let to;
  try { to = sync(repo, sha, branch, config.remote); } catch (error) {
    say(error.message);
    say(`PUSH FAILED for ${branch} (${config.remote}/${branch} could not be merged first)`);
    return 1;
  }
  if (!to) { say(`pushed nothing: ${branch} is already on ${config.remote}`); return 0; }
  const done = spawnSync('git', ['-C', repo, 'push', config.remote, `${to}:refs/heads/${branch}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (done.status === 0) { say(`pushed ${branch}`); return 0; }
  say(`PUSH FAILED for ${branch} (the gate refused it, or the network; above)`);
  return 1;
}

function schedule(repo, config) {
  const say = sayer('post-commit');
  if (process.env.NO_AUTOPUSH === '1' || !config.autopush.enabled) return 0;
  const branch = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).out.trim();
  if (!branch) return 0;
  if (branch.startsWith(config.worktree.branch_prefix)) {
    say(`worktree branch ${branch}: no autopush; land it with gate-worktree land`);
    return 0;
  }
  const sha = gitOut(repo, ['rev-parse', 'HEAD']);
  const { log, pid } = autopushFiles(repo);
  if (existsSync(log) && readFileSync(log, 'utf8').split('\n').length > 4000) renameSync(log, `${log}.1`);
  cancelPending(repo);
  const delay = Math.max(0, Math.floor(config.autopush.delay_minutes));
  const fd = openSync(log, 'a');
  const child = spawn(process.execPath, [SHIM, 'push', sha, branch, '--after', String(delay * 60), '--repo', repo],
    { detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, NO_AUTOPUSH: '1' } });
  writeFileSync(pid, String(child.pid));
  child.unref();
  say(delay ? `autopush of ${branch} in ${delay} min (a newer commit restarts the clock; gate-status --flush pushes now)`
    : `autopush of ${branch} started (gate-status shows the outcome)`);
  return 0;
}

export const cli = (argv) => main('gate-autopush', async () => {
  const { flags, words } = parseArgs(argv, ['repo', 'after']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) return words[0] === 'schedule' ? 0 : 2;
  const config = loadConfig(repo);
  const [what, sha, branch] = words;
  if (what === 'schedule') return schedule(repo, config);
  if (what === 'push' && sha && branch) {
    const wait = Number(flags.after ?? 0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait * 1000));
    const { pid } = autopushFiles(repo);
    if (existsSync(pid) && Number(readFileSync(pid, 'utf8')) === process.pid) rmSync(pid, { force: true });
    return pushNow(repo, sha, branch, config);
  }
  if (what === 'sync' && sha) {
    const head = git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).out.trim();
    if (!head) throw new Error('detached HEAD');
    const to = sync(repo, gitOut(repo, ['rev-parse', '--verify', `${sha}^{commit}`]), head, config.remote);
    if (to) process.stdout.write(`${to}\n`);
    return 0;
  }
  throw new Error('usage: gate-autopush schedule | push <sha> <branch> [--after <seconds>] | sync <sha>');
});
