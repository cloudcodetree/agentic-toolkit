// gate-pre-push [--repo <dir>]   (git's pre-push hook passes the refs on stdin)
//
// The push gate. For each pushed ref:
//   1. The range: a fast-forward from the remote's old tip, else against the remote's main branch
//      (a new branch, or one rewritten since its last push). No range, or one git cannot list, is a
//      refusal, never "nothing to review".
//   2. A detached worktree at the pushed commit. Every blocking check runs there and reads the
//      settings that commit carries, so the gate judges committed content, never the working tree:
//      a fix sitting uncommitted on disk cannot launder a verdict.
//   3. The content scans on every commit of the range, each commit on its own.
//   4. `pre_push.commands`, side by side in the worktree, with GATE_SINCE set to the range so a
//      check can narrow itself. A run that passed is remembered by the pushed tree, the base, the
//      commits, the settings, the denylist file and this script, so a retried push of the same
//      commits skips straight to the review; an amended message or a new term runs them again.
//   5. The AI review (gate-review).
//   6. `[gate-pre-push] passed for <range>`: the one line a landing script trusts.
// SKIP_REVIEW=1 skips steps 4 and 5 and is written to the skips log; it never skips the scans.
// `git push --no-verify` is the only way past them. Exit 0 every ref passed, 1 any blocked.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commitsOf, pushRange, touchedPaths } from './changes.mjs';
import { checkoutInfo, cleanGitEnv, git, loadConfig, main, matcher, parseArgs, repoRoot, sayer, sha256, ZERO } from './common.mjs';
import { review } from './gate-review.mjs';
import { runAll } from './gate-run.mjs';
import { runScans } from './gate-scan.mjs';
import { denylistText } from './scans.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.dirname(HERE);
const say = sayer('gate-pre-push');

/** The folder for the gate's logs, beside git's own files and shared by every worktree. */
export function stateDir(repo) {
  const dir = path.join(checkoutInfo(repo).commonDir, 'quality-ci-gates');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function remembered(log, key) {
  return existsSync(log) && readFileSync(log, 'utf8').split('\n').includes(key);
}

function remember(log, key) {
  appendFileSync(log, `${key}\n`);
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  if (lines.length > 500) {
    // A temp file of this push's own, then a rename: worktrees share the log, and two trims at once
    // must not write one file.
    const tmp = `${log}.${process.pid}`;
    writeFileSync(tmp, `${lines.slice(-250).join('\n')}\n`);
    renameSync(tmp, log);
  }
}

function addWorktree(repo, sha) {
  const at = mkdtempSync(path.join(tmpdir(), 'gate-review-'));
  rmdirSync(at);
  const r = git(repo, ['worktree', 'add', '--detach', '--quiet', at, sha], { env: cleanGitEnv() });
  if (!r.ok) throw new Error(`could not make a review worktree at ${sha}: ${r.err.trim()}`);
  return at;
}

function dropWorktree(repo, at) {
  if (!at) return;
  const env = cleanGitEnv();
  if (!git(repo, ['worktree', 'remove', '--force', at], { env }).ok) rmSync(at, { recursive: true, force: true });
  git(repo, ['worktree', 'prune'], { env });
}

async function judgeRef({ repo, localRef, localSha, remoteSha, skip }) {
  const base = loadConfig(repo);
  let ranges;
  let commits;
  try {
    ranges = pushRange(repo, remoteSha, localSha, { remote: base.remote, main: base.main_branch });
    commits = commitsOf(repo, ranges.range);
  } catch (error) {
    say(`BLOCKED: could not work out what ${localRef} adds: ${error.message}. Nothing goes out unjudged.`);
    return 1;
  }
  if (!commits.length) return 0;
  const { range, diffRange } = ranges;
  let wt = null;
  try {
    wt = addWorktree(repo, localSha);
    const config = loadConfig(wt);

    if (runScans(repo, range, config) !== 0) {
      say(`BLOCKED: the scans above refused ${range} (git push --no-verify is the only way past them)`);
      return 1;
    }
    if (skip) {
      say(`SKIP_REVIEW=1: checks and review skipped for ${range} (the scans ran)`);
      appendFileSync(path.join(stateDir(repo), 'skips.log'), `${new Date().toISOString()} ${localRef} SKIP_REVIEW=1 ${range}\n`);
      return 0;
    }

    const commands = config.pre_push.commands;
    const when = config.pre_push.commands_when;
    if (commands.length && (!when.length || touchedPaths(repo, diffRange).some(matcher(when)))) {
      const tree = git(repo, ['rev-parse', '--verify', '-q', `${localSha}^{tree}`]).out.trim();
      const mergeBase = git(repo, ['merge-base', ...diffRange.split(/\.\.\.?/)]).out.trim();
      // The commits themselves and the denylist are in the key: an amended message keeps the tree
      // but is a new commit to judge, and a new term must be looked for again.
      const facts = [config._text, readFileSync(fileURLToPath(import.meta.url), 'utf8'), commits.join(' '), denylistText(repo, config.content.denylist_file)];
      const key = tree && mergeBase ? `${tree} ${mergeBase} ${sha256(facts.join('\0'))}` : '';
      const log = path.join(stateDir(repo), 'checks-passed.log');
      if (key && remembered(log, key)) {
        say(`checks passed already for tree ${tree.slice(0, 12)} on base ${mergeBase.slice(0, 12)}: not run again`);
      } else {
        for (const dir of config.pre_push.link_dirs) {
          if (existsSync(path.join(repo, dir)) && !existsSync(path.join(wt, dir))) symlinkSync(path.join(repo, dir), path.join(wt, dir));
        }
        const env = cleanGitEnv({ GATE_SINCE: diffRange, PATH: `${BIN}${path.delimiter}${process.env.PATH}` });
        const { failed, seconds } = await runAll(commands, { cwd: wt, env, jobs: config.pre_push.jobs });
        if (failed.length) {
          for (const f of failed) {
            say(`FAIL ${f.word}`);
            for (const line of f.out.trimEnd().split('\n').slice(-30)) process.stdout.write(`  ${line}\n`);
          }
          say(`BLOCKED: ${failed.length} of ${commands.length} check(s) failed on the pushed commit`);
          return 1;
        }
        say(`${commands.length} check(s) passed in ${seconds} s`);
        if (key) remember(log, key);
      }
    }

    if (config.review.enabled && review({ repo, cwd: wt, range, diffRange, config, say: sayer('gate-review') }) !== 0) return 1;
    say(`passed for ${range}`);
    return 0;
  } catch (error) {
    say(`BLOCKED: ${error.message}`);
    return 1;
  } finally {
    dropWorktree(repo, wt);
  }
}

export const cli = (argv) => main('gate-pre-push', async () => {
  const { flags } = parseArgs(argv, ['repo']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const refs = readFileSync(0, 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).filter((w) => w.length === 4);
  if (git(repo, ['status', '--porcelain']).out.trim()) {
    say('note: the working tree has uncommitted changes; the gate judges committed content only');
  }
  const skip = process.env.SKIP_REVIEW === '1';
  let status = 0;
  for (const [localRef, localSha, , remoteSha] of refs) {
    if (localSha === ZERO) continue;
    status = Math.max(status, await judgeRef({ repo, localRef, localSha, remoteSha, skip }));
  }
  return status;
});
