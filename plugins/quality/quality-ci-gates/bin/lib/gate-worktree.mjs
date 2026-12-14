// gate-worktree setup [--check] | land [--local] | remove <path> [--discard] | sweep | session-start
//
// One git worktree per Claude session, so a half-edited file is never in a neighbour's status.
// Create one with `claude -w <name>` or EnterWorktree; Claude Code puts it under .claude/worktrees/
// on a branch named worktree-<name>.
//   setup          makes a linked worktree usable without a second copy of anything downloaded:
//                  each folder in .claude/settings.json `worktree.symlinkDirectories` and in
//                  `worktree.link` becomes a link to the main checkout's copy; each submodule is
//                  linked and marked skip-worktree (a linked worktree's `git submodule update`
//                  rewrites config the main checkout shares) and fetch.recurseSubmodules is set
//                  false; each plain file named in .worktreeinclude is copied when missing, unless
//                  the entry is absolute, has a `..` segment or resolves outside the main checkout:
//                  that entry is refused and named on one line. A link
//                  already right is left; a real folder with files, a file or a link elsewhere is
//                  named and left. A detached worktree (the push gate's review checkout) gets
//                  nothing. --check changes nothing and exits 1 when something is missing.
//   land           rebases the branch onto <remote>/<main> and pushes it, so the push gate judges
//                  exactly its commits, then opens or finds its pull request and merges it with gh,
//                  but only on the gate's own pass line for this commit, then fast-forwards the main
//                  checkout's main. A push with no pass line (SKIP_REVIEW=1, no hooks) leaves the
//                  pull request open, unmerged. When the branch is already on the remote, the push
//                  sends nothing and runs no hook, so the push hook is run on the branch directly.
//   land --local   rebases onto the local main and fast-forwards it: no push, no pull request, no
//                  gate run until main itself is pushed.
//   remove         removes a worktree and deletes its branch when main, or the remote main as last
//                  fetched, holds it. Uncommitted changes, and ignored files that may be work (not
//                  a linked folder, a build to clear, or a copy of the main checkout's file), stop
//                  it unless --discard. A branch with commits neither holds is kept and named.
//   sweep          removes session worktrees, under `worktree.folder` on a `worktree.branch_prefix`
//                  branch, whose branch main already holds and that sat `worktree.sweep_idle_hours`
//                  with no checkout or commit. It goes through remove, so one holding ignored work
//                  is kept and named. It does not fetch. Never the one you stand in. Then clears
//                  records of deleted worktree folders and deletes landed session branches. Always
//                  exits 0.
//   session-start  the plugin's SessionStart hook: setup in a session worktree, sweep in the main
//                  checkout, and one line when main changed the files in `worktree.watch_paths`
//                  since this worktree branched. Silent unless `worktree.session_start` is true.
// Exit 0 done, 1 stopped (one sentence says why), 2 not a git checkout or bad usage.
import { spawnSync } from 'node:child_process';
import { constants as fsConstants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkoutInfo, git, gitOut, loadConfig, main, matcher, parseArgs, repoRoot, sayer } from './common.mjs';

const say = sayer('worktree');
const branchOf = (dir) => git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']).out.trim();
const dirty = (dir, extra = []) => git(dir, ['status', '--porcelain', ...extra]).out.trim() !== '';

function sharedDirs(root, config) {
  let fromSettings = [];
  const settings = path.join(root, '.claude', 'settings.json');
  if (existsSync(settings)) {
    try { fromSettings = JSON.parse(readFileSync(settings, 'utf8')).worktree?.symlinkDirectories ?? []; } catch (error) {
      throw new Error(`cannot read ${settings}: ${error.message}`);
    }
  }
  return [...new Set([...fromSettings, ...config.worktree.link])];
}

const submodules = (root) => (existsSync(path.join(root, '.gitmodules'))
  ? git(root, ['config', '-f', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']).out.split('\n').filter(Boolean).map((l) => l.split(' ').slice(1).join(' '))
  : []);

const lstatOrNull = (p) => { try { return lstatSync(p); } catch { return null; } };
const within = (dir, p) => p === dir || p.startsWith(`${dir}${path.sep}`);

/** Why a .worktreeinclude entry is refused, else ''. An entry must stay inside the main checkout:
 *  no absolute path, no `..` segment, and its real path (links followed) under the checkout's. */
export function includeRefusal(rel, main, mainReal = realpathSync(main)) {
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return 'an absolute path';
  if (rel.split(/[\\/]/).includes('..')) return 'a .. segment';
  const from = path.join(main, rel);
  if (!lstatOrNull(from)) return '';
  let real;
  try { real = realpathSync(from); } catch { return 'a link that leads nowhere'; }
  return within(mainReal, real) ? '' : 'it leads outside the main checkout';
}

export function setup(root, config, { check = false, quiet = false } = {}) {
  const info = checkoutInfo(root);
  const note = (t) => { if (!quiet) say(t); };
  if (info.isMain) { note(`${root} is the main checkout: nothing to link`); return 0; }
  if (!branchOf(root)) { note(`${root} is on a detached HEAD (a review checkout or an inspection): nothing linked`); return 1; }
  const main = info.mainCheckout;
  let status = 0;
  const problem = (t) => { say(t); status = 1; };
  const linkDir = (rel) => {
    const from = path.join(main, rel); const to = path.join(root, rel);
    let st = null; try { st = lstatSync(to); } catch { /* missing */ }
    if (!existsSync(from)) return note(`${rel}: not in the main checkout, skipped`);
    if (st?.isSymbolicLink()) return readlinkSync(to) === from ? note(`${rel}: linked`) : problem(`${rel} links somewhere else: left alone`);
    if (st?.isDirectory() && readdirSync(to).length) return problem(`${rel} is a real folder with files: move or delete it, then run setup again`);
    if (st && !st.isDirectory()) return problem(`${rel} is a file: left alone`);
    if (check) return problem(`${rel}: not linked`);
    if (st) rmSync(to, { recursive: true });
    mkdirSync(path.dirname(to), { recursive: true });
    symlinkSync(from, to);
    note(`${rel} -> main checkout`);
  };
  for (const rel of sharedDirs(root, config)) {
    linkDir(rel);
    // A pattern with a trailing slash, such as node_modules/, matches only a folder, never this link.
    if (lstatOrNull(path.join(root, rel))?.isSymbolicLink() && !git(root, ['check-ignore', '-q', rel]).ok) {
      say(`${rel} is linked but git does not ignore it, so it shows as untracked: add "${rel}" without a trailing slash to .gitignore`);
    }
  }
  const subs = submodules(root);
  for (const sm of subs) {
    linkDir(sm);
    const skipped = git(root, ['ls-files', '-v', '--', sm]).out.startsWith('S');
    if (existsSync(path.join(root, sm)) && lstatSync(path.join(root, sm)).isSymbolicLink() && !skipped) {
      if (check) problem(`${sm}: not skip-worktree`);
      else if (git(root, ['update-index', '--skip-worktree', sm]).ok) note(`${sm}: skip-worktree`);
      else problem(`${sm}: could not mark skip-worktree`);
    }
  }
  if (subs.length && git(root, ['config', '--get', 'fetch.recurseSubmodules']).out.trim() !== 'false') {
    if (check) problem('fetch.recurseSubmodules: not false');
    else git(root, ['config', 'fetch.recurseSubmodules', 'false']);
  }
  const include = path.join(root, '.worktreeinclude');
  if (existsSync(include)) {
    const mainReal = realpathSync(main); const rootReal = realpathSync(root);
    for (const rel of readFileSync(include, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !/[*?[]/.test(l))) {
      const why = includeRefusal(rel, main, mainReal);
      if (why) { problem(`.worktreeinclude entry ${rel}: ${why}: refused`); continue; }
      const from = path.join(main, rel); const to = path.join(root, rel);
      if (!existsSync(from) || !statSync(from).isFile()) continue;
      if (lstatOrNull(to)) continue;
      if (check) { problem(`${rel}: missing`); continue; }
      mkdirSync(path.dirname(to), { recursive: true });
      if (!within(rootReal, realpathSync(path.dirname(to)))) { problem(`.worktreeinclude entry ${rel}: its folder in this worktree leads outside it: refused`); continue; }
      copyFileSync(from, to, fsConstants.COPYFILE_EXCL);
      note(`${rel}: copied`);
    }
  }
  return status;
}

function clearBuilds(root, config) {
  for (const pattern of config.worktree.clear_after_land) {
    const test = matcher([pattern]);
    for (const name of readdirSync(root)) {
      const at = path.join(root, name);
      if (!test(name) || lstatSync(at).isSymbolicLink() || !lstatSync(at).isDirectory()) continue;
      if (!git(root, ['check-ignore', '-q', name]).ok) continue;
      rmSync(at, { recursive: true, force: true });
      say(`${name}: cleared`);
    }
  }
}

const PASSED = /^\[gate-pre-push\] passed for \S+\.\.([0-9a-f]{40,64})$/;

/** The gate's pass line for HEAD in a push's output, else the one kept from an earlier run. */
export function gatePassed(root, output) {
  const head = gitOut(root, ['rev-parse', 'HEAD']);
  const kept = path.join(checkoutInfo(root).gitDir, 'quality-ci-gates-land-passed');
  const lines = output.split('\n').filter((l) => PASSED.test(l));
  const last = lines.at(-1);
  if (last && PASSED.exec(last)[1] === head) {
    writeFileSync(kept, `${head} ${last}\n`);
    return last;
  }
  if (existsSync(kept)) {
    const [sha, ...rest] = readFileSync(kept, 'utf8').trim().split(' ');
    if (sha === head) return rest.join(' ');
  }
  return '';
}

function land(root, config, { local }) {
  const info = checkoutInfo(root);
  const mainDir = info.mainCheckout;
  const M = config.main_branch; const R = config.remote;
  if (info.isMain) { say(`${root} is the main checkout: nothing to land`); return 1; }
  const branch = branchOf(root);
  if (!branch) { say('detached HEAD: check out a branch first'); return 1; }
  if (branch === M) { say(`this worktree is on ${M}: nothing to land`); return 1; }
  if (dirty(root)) { say(`uncommitted changes in ${root}: commit them first`); return 1; }
  if (branchOf(mainDir) !== M) { say(`the main checkout is on '${branchOf(mainDir) || 'no branch'}', not ${M}: another session moved it`); return 1; }

  if (local) {
    const ahead = Number(gitOut(root, ['rev-list', '--count', `${M}..${branch}`]));
    if (!ahead) { say(`nothing new on ${branch}`); return 0; }
    if (dirty(mainDir, ['--untracked-files=no'])) { say('the main checkout has uncommitted changes: another session is mid-edit; run again shortly'); return 1; }
    if (!git(root, ['rebase', '-q', M]).ok) {
      git(root, ['rebase', '--abort']);
      say(`${branch} conflicts with ${M}: run git rebase ${M} here, resolve, git rebase --continue, then land again`);
      return 1;
    }
    if (!git(mainDir, ['merge', '--ff-only', '-q', branch]).ok) { say(`${M} moved while landing: run again`); return 1; }
    say(`${ahead} commit(s) from ${branch} are on ${M}, not pushed`);
    clearBuilds(root, config);
    return 0;
  }

  if (spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' }).status !== 0) { say('gh is not signed in (or not installed): run gh auth login'); return 1; }
  if (!git(mainDir, ['fetch', '-q', '--prune', R]).ok) { say(`could not fetch ${R}`); return 1; }
  const unpushed = Number(git(mainDir, ['rev-list', '--count', `${R}/${M}..${M}`]).out.trim() || 0);
  if (unpushed) { say(`the main checkout's ${M} has ${unpushed} unpushed commit(s): push them first (gate-status --flush there), then land`); return 1; }
  if (!git(root, ['rebase', '-q', `${R}/${M}`]).ok) {
    git(root, ['rebase', '--abort']);
    say(`rebase onto ${R}/${M} stopped on a conflict: run git rebase ${R}/${M} here, resolve, git rebase --continue, then land again`);
    return 1;
  }
  const count = Number(gitOut(root, ['rev-list', '--count', `${R}/${M}..HEAD`]));
  if (!count) { say(`nothing new on ${branch}`); return 0; }
  const push = spawnSync('git', ['-C', root, 'push', '--force-with-lease', '-u', R, branch], { encoding: 'utf8' });
  let out = `${push.stdout}${push.stderr}`;
  const show = (text) => { for (const line of text.split('\n')) if (/^\[(gate-pre-push|gate-review|gate-scan)\] /.test(line)) process.stdout.write(`${line}\n`); };
  show(out);
  if (push.status !== 0) { say('the push was refused (above): fix it, commit, land again'); return 1; }
  if (!gatePassed(root, out) && /Everything up-to-date/.test(out)) {
    // The branch went out earlier unjudged (SKIP_REVIEW=1, or no hooks then). A push that sends
    // nothing runs no check, so the push hook is run here on the whole branch.
    const hook = path.resolve(root, gitOut(root, ['rev-parse', '--git-path', 'hooks/pre-push']));
    if (existsSync(hook)) {
      const head = gitOut(root, ['rev-parse', 'HEAD']);
      const again = spawnSync(hook, [R, R], { cwd: root, encoding: 'utf8', input: `refs/heads/${branch} ${head} refs/heads/${branch} ${'0'.repeat(head.length)}\n` });
      const text = `${again.stdout}${again.stderr}`;
      show(text);
      if (again.status === 0) out += `\n${text}`;
    }
  }
  const passed = gatePassed(root, out);
  const gh = (args) => spawnSync('gh', args, { cwd: root, encoding: 'utf8' });
  const findOpen = () => gh(['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number,url', '-q', '.[] | "\\(.number) \\(.url)"']).stdout.split('\n')[0].trim();
  let open = findOpen();
  if (!open) {
    const title = count === 1 ? gitOut(root, ['log', '-1', '--format=%s']) : `${branch}: ${count} commits`;
    const body = `${gitOut(root, ['log', '--reverse', '--format=- %s', `${R}/${M}..HEAD`])}\n\nGate: ${passed || 'no pass line, so this pull request was left unmerged'}\n`;
    const made = gh(['pr', 'create', '--base', M, '--head', branch, '--title', title, '--body', body]);
    if (made.status !== 0) { process.stdout.write(made.stderr); say('gh could not open the pull request (above): land again'); return 1; }
    open = findOpen();
    if (!open) { say('gh opened the pull request but cannot list it: land again'); return 1; }
  }
  const [number, url] = open.split(' ');
  if (!passed) {
    say(`the gate printed no pass line for this push (SKIP_REVIEW=1, or no hooks here): ${url ?? 'the pull request'} is open, not merged`);
    return 1;
  }
  const tip = gitOut(root, ['rev-parse', 'HEAD']);
  const merged = gh(['pr', 'merge', number, '--merge']);
  if (merged.status !== 0) { process.stdout.write(merged.stderr); say(`GitHub would not merge ${url} (above): land again`); return 1; }
  say(`${count} commit(s) from ${branch} merged: ${url}`);
  // Deleted only while it still points at what was merged: a commit pushed after the merge stays.
  // The push gate passes a delete untouched, so this needs no --no-verify.
  if (git(mainDir, ['push', '-q', `--force-with-lease=refs/heads/${branch}:${tip}`, R, '--delete', branch]).ok) say(`remote branch ${branch} deleted`);
  else say(`remote branch ${branch} kept: it moved after the merge, or the delete failed`);
  git(mainDir, ['fetch', '-q', '--prune', R]);
  if (!git(mainDir, ['merge', '--ff-only', '-q', `${R}/${M}`]).ok) {
    say(`landed, but the main checkout's ${M} could not fast-forward to ${R}/${M}: clear what is in the way there and run git merge --ff-only ${R}/${M}`);
    return 1;
  }
  clearBuilds(root, config);
  say(`this worktree can go: gate-worktree remove ${root}`);
  return 0;
}

export function remove(target, config, { discard, quiet = false }) {
  const note = (t) => { if (!quiet) say(t); };
  const root = repoRoot(target);
  if (!root) { say(`${target} is not in a git checkout`); return 2; }
  const info = checkoutInfo(root);
  if (info.isMain) { say(`${root} is the main checkout, not a worktree`); return 2; }
  if (!discard && dirty(root)) { note(`uncommitted changes in ${root}: commit them, or --discard`); return 1; }
  const branch = branchOf(root);
  const repo = info.mainCheckout;
  const work = discard ? [] : ignoredWork(root, repo, config);
  if (work.length) {
    const named = work.slice(0, 3).join(', ') + (work.length > 3 ? ` and ${work.length - 3} more` : '');
    note(`ignored files in ${root} would be lost: ${named}. Copy out what you need, then --discard`);
    return 1;
  }
  if (!git(repo, ['worktree', 'remove', '--force', root]).ok) { say(`git worktree remove failed for ${root}`); return 1; }
  git(repo, ['worktree', 'prune']);
  note(`${path.basename(root)} removed`);
  if (!branch || branch === config.main_branch) return 0;
  // Landed if main holds it, or the remote's main as last fetched: a pull request merged on the
  // host reaches the local main only when someone pulls.
  const holder = [config.main_branch, `refs/remotes/${config.remote}/${config.main_branch}`]
    .find((ref) => git(repo, ['merge-base', '--is-ancestor', branch, ref]).ok);
  if (holder && git(repo, ['branch', '-D', branch]).ok) {
    note(`branch ${branch} deleted (on ${holder.replace('refs/remotes/', '')})`);
    return 0;
  }
  say(`branch ${branch} kept: it has commits ${config.main_branch} lacks (land them, or git branch -D ${branch})`);
  return 1;
}

const IGNORED_LIMIT = 20_000;

/** Ignored entries in a worktree that removal would delete and that may be someone's work: the
 *  dirty check never sees them. Not counted: a linked folder, a top-level clear_after_land build
 *  folder, a file whose main-checkout twin is a regular file with the same bytes (setup copied it
 *  in). A folder counts when any file in it does. Past IGNORED_LIMIT entries, or when a comparison
 *  fails, the entry counts. */
function ignoredWork(root, main, config) {
  const disposable = matcher(config.worktree.clear_after_land);
  let seen = 0;
  const copied = (rel) => lstatSync(path.join(main, rel), { throwIfNoEntry: false })?.isFile()
    && readFileSync(path.join(main, rel)).equals(readFileSync(path.join(root, rel)));
  const holdsWork = (rel) => {
    if (++seen > IGNORED_LIMIT) return true;
    try {
      const st = lstatSync(path.join(root, rel), { throwIfNoEntry: false });
      if (!st || st.isSymbolicLink()) return false;
      if (st.isFile()) return !copied(rel);
      if (!st.isDirectory()) return true;
      return readdirSync(path.join(root, rel)).some((name) => holdsWork(path.join(rel, name)));
    } catch { return true; }
  };
  const listed = git(root, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']).out.split('\0');
  return listed.filter((rel) => rel && !(/^[^/]+\/$/.test(rel) && disposable(rel.slice(0, -1))))
    .map((rel) => rel.replace(/\/$/, '')).filter(holdsWork);
}

export function sweep(repo, config, here = process.cwd()) {
  const info = checkoutInfo(repo);
  const folder = path.join(info.mainCheckout, config.worktree.folder) + path.sep;
  const base = git(repo, ['rev-parse', '-q', '--verify', `refs/remotes/${config.remote}/${config.main_branch}`]).ok ? `${config.remote}/${config.main_branch}` : config.main_branch;
  const idle = config.worktree.sweep_idle_hours * 3600_000;
  const gone = []; const kept = [];
  let entry = {};
  const list = `${git(repo, ['worktree', 'list', '--porcelain']).out}\n`;
  for (const line of list.split('\n')) {
    if (line.startsWith('worktree ')) entry = { path: line.slice(9) };
    else if (line.startsWith('branch ')) entry.branch = line.slice(7);
    else if (line === '' && entry.path) {
      const p = entry.path;
      const ok = p.startsWith(folder) && entry.branch?.startsWith(`refs/heads/${config.worktree.branch_prefix}`) && !`${path.resolve(here)}${path.sep}`.startsWith(`${p}${path.sep}`)
        && git(p, ['rev-list', '--count', `${base}..HEAD`]).out.trim() === '0';
      if (ok) {
        const reflog = path.join(git(p, ['rev-parse', '--path-format=absolute', '--git-dir']).out.trim(), 'logs', 'HEAD');
        const quiet = existsSync(reflog) && Date.now() - statSync(reflog).mtimeMs >= idle;
        if (quiet && ignoredWork(p, info.mainCheckout, config).length) kept.push(path.basename(p));
        else if (quiet && remove(p, config, { discard: false, quiet: true }) === 0 && !existsSync(p)) gone.push(path.basename(p));
      }
      entry = {};
    }
  }
  if (gone.length) say(`swept ${gone.join(', ')}`);
  if (kept.length) say(`kept ${kept.join(', ')}: landed and idle, but ignored files there would be lost (gate-worktree remove names them)`);
  clearDeleted(repo, config, base, list);
  return 0;
}

// A worktree folder deleted without git (a temp folder cleared, rm -r) leaves a record that keeps
// its branch checked out. Clear those records, then delete each session branch with no worktree
// that the base already holds. Branches without the session prefix are never touched.
function clearDeleted(repo, config, base, list) {
  const orphaned = new Set();
  let entry = {};
  for (const line of list.split('\n')) {
    if (line.startsWith('worktree ')) entry = {};
    else if (line.startsWith('branch refs/heads/')) entry.branch = line.slice(18);
    else if (line.startsWith('prunable') && entry.branch) orphaned.add(entry.branch);
  }
  const pruned = git(repo, ['worktree', 'prune', '-v']);
  const cleared = `${pruned.out}${pruned.err}`.split('\n').filter((l) => l.startsWith('Removing ')).length;
  if (cleared) say(`${cleared} worktree record(s) for deleted folders cleared`);
  const live = new Set(git(repo, ['worktree', 'list', '--porcelain']).out.split('\n')
    .filter((l) => l.startsWith('branch refs/heads/')).map((l) => l.slice(18)));
  const prefix = config.worktree.branch_prefix;
  const deleted = [];
  for (const branch of git(repo, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']).out.split('\n')) {
    if (!branch || !branch.startsWith(prefix) || branch === config.main_branch || live.has(branch)) continue;
    if (git(repo, ['merge-base', '--is-ancestor', branch, base]).ok) {
      if (git(repo, ['branch', '-D', branch]).ok) deleted.push(branch);
    } else if (orphaned.has(branch)) {
      say(`branch ${branch} kept: its folder is gone but it has commits ${base} lacks (land them, or git branch -D ${branch})`);
    }
  }
  if (deleted.length) say(`landed branch(es) deleted: ${deleted.join(', ')}`);
}

function sessionStart(cwd) {
  const root = repoRoot(cwd);
  if (!root) return 0;
  const config = loadConfig(root);
  if (!config.worktree.session_start) return 0;
  const info = checkoutInfo(root);
  if (info.isMain) return sweep(root, config, cwd);
  if (!branchOf(root)) return 0;
  setup(root, config, { quiet: true });
  const M = config.main_branch;
  const base = git(root, ['merge-base', 'HEAD', M]).out.trim();
  if (base) {
    const moved = git(root, ['diff', '--name-only', base, M]).out.split('\n').filter(Boolean).filter(matcher(config.worktree.watch_paths));
    if (moved.length) say(`${M} changed ${moved.slice(0, 5).join(', ')}${moved.length > 5 ? ` and ${moved.length - 5} more` : ''} since this worktree branched: git rebase ${M} to take them`);
  }
  return 0;
}

export const cli = (argv) => main('worktree', () => {
  const { flags, words } = parseArgs(argv, ['cwd']);
  const [what, target] = words;
  if (what === 'session-start') { try { return sessionStart(flags.cwd ?? process.cwd()); } catch { return 0; } }
  const root = repoRoot();
  if (!root) { say('not in a git checkout'); return 2; }
  const config = loadConfig(root);
  if (what === 'setup') return setup(root, config, { check: !!flags.check });
  if (what === 'land') return land(root, config, { local: !!flags.local });
  if (what === 'remove' && target) return remove(path.resolve(target), config, { discard: !!flags.discard });
  if (what === 'sweep') return sweep(root, config);
  say('usage: gate-worktree setup [--check] | land [--local] | remove <path> [--discard] | sweep | session-start');
  return 2;
});
