// gate-pre-commit [--repo <dir>] [--config <file>]
//
// The pre-commit step, on the index, never the working tree, so a neighbour's unsaved file cannot
// block a commit:
//   1. With `worktree.main_checkout_commits` set to "refuse-sessions", a commit made by a Claude
//      session (CLAUDECODE=1) in the main checkout is refused on any branch. It backs up a
//      tool-call guard that never sees an edit made with sed or a shell redirect.
//   2. The content scans: credentials, forbidden paths and line rules, licence headers on new files.
//      A credential stops here, before it reaches local history, where every later push would
//      refuse the branch until the history was rewritten.
//   3. `pre_commit.commands`, side by side.
// There is no skip switch: `git commit --no-verify` is the only way past, and the push gate reads
// every pushed commit again. Exit 0 pass, 1 refused, 2 could not judge.
import { checkoutInfo, loadConfig, main, parseArgs, repoRoot, sayer } from './common.mjs';
import { runAll } from './gate-run.mjs';
import { runScans } from './gate-scan.mjs';

export const cli = (argv) => main('gate-pre-commit', async () => {
  const say = sayer('pre-commit');
  const { flags } = parseArgs(argv, ['repo', 'config']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const config = loadConfig(repo, flags.config);

  if (config.worktree.main_checkout_commits === 'refuse-sessions' && process.env.CLAUDECODE === '1' && checkoutInfo(repo).isMain) {
    say('BLOCKED: a Claude session commits in its own worktree, not in the main checkout: run gate-worktree setup in a session worktree and commit there');
    return 1;
  }
  const status = runScans(repo, '--staged', config, ['secrets', 'content', 'headers']);
  if (status === 1) say('BLOCKED: see the findings above. Rotate a real credential; it is in your history only if you commit it.');
  if (status === 2) say('BLOCKED: a scan could not run (above): a gate that cannot judge does not pass');
  if (status) return status;

  const commands = config.pre_commit.commands;
  if (commands.length) {
    const { failed } = await runAll(commands, { cwd: repo });
    for (const f of failed) say(`FAIL ${f.word}\n${f.out.trimEnd()}`);
    if (failed.length) { say(`BLOCKED: ${failed.length} of ${commands.length} pre-commit check(s) failed`); return 1; }
  }
  return 0;
});
