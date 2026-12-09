// gate-dep-merge [--config <file>]   (inputs in the environment, from the CI job)
//
// Whether CI may merge a Dependabot pull request once every other job has passed. A green
// minor-or-patch update merges itself; anything else waits for a person.
//   PR_AUTHOR    the pull request's author login
//   PR_BRANCH    its head branch
//   PR_TITLE     its title
//   PR_COMMITS   one JSON object a line: {"author", "committer", "verified"}
//   PR_FILES     one changed path a line
//   PR_BASE_LOCK, PR_HEAD_LOCK   the lockfile before and after, as files (read as data, never installed)
// It merges only when every one holds:
//   - Dependabot opened it, on a branch of an ecosystem in `dep_merge.ecosystems`. An Actions bump
//     rewrites a workflow, so it waits.
//   - Every commit is Dependabot's, committed and signed by GitHub. A fix anyone pushed on top waits:
//     an author name can be borrowed, the signature cannot.
//   - Only package manifests and lockfiles change.
//   - The title is one minor or patch step, or a group named in `dep_merge.groups`. Below 1.0 a minor
//     step may break, as a major does above it.
//   - The lockfile shows no major step (a group title hides versions), no package newly running an
//     install script (`dep_merge.hold_install_scripts`), and no package in `dep_merge.hold_packages`
//     (patterns: what ships in a build whose notices or audit must be refreshed first).
// Prints why, and appends merge=true|false to $GITHUB_OUTPUT when it is set. Exit 0 either way.
import { appendFileSync, readFileSync } from 'node:fs';
import { loadConfig, main, matcher, parseArgs, repoRoot } from './common.mjs';

const SINGLE = /^(?:\w+(?:\([^)]*\))?:\s*)?[Bb]ump (\S+) from v?(\d+)\.(\d+)\S* to v?(\d+)\.(\d+)\S*( in \S+)?$/;
const GROUP = /^(?:\w+(?:\([^)]*\))?:\s*)?[Bb]ump the (\S+) group( across \d+ director(?:y|ies))?( in \S+)? with \d+ updates?$/;
const MANIFEST = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/;
const MODULES = 'node_modules/';

const named = (list) => (list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', '));

/** What the lockfiles say a title cannot: moved names, newly scripted names, major steps. */
export function lockChanges(base, head) {
  if (!base?.packages || !head?.packages) return null;
  const name = (at) => at.slice(at.lastIndexOf(MODULES) + MODULES.length);
  const moved = new Set(); const scripts = new Set(); const breaking = new Set();
  for (const at of new Set([...Object.keys(base.packages), ...Object.keys(head.packages)])) {
    if (!at.includes(MODULES)) continue;
    const was = base.packages[at]; const now = head.packages[at];
    if (was?.version !== now?.version) moved.add(name(at));
    if (now?.hasInstallScript === true && was?.hasInstallScript !== true) scripts.add(name(at));
    if (!was?.version || !now?.version || was.version === now.version) continue;
    const [fa, fi] = was.version.split('.'); const [ta, ti] = now.version.split('.');
    if (fa !== ta || (fa === '0' && fi !== ti)) breaking.add(`${name(at)} ${was.version} to ${now.version}`);
  }
  return { moved: [...moved].sort(), scripts: [...scripts].sort(), breaking: [...breaking].sort() };
}

function byTitle(title, groups) {
  const g = GROUP.exec(title);
  if (g) return groups.includes(g[1]) ? { merge: true, why: `the ${g[1]} group` } : { merge: false, why: `the ${g[1]} group is not in dep_merge.groups` };
  const m = SINGLE.exec(title);
  if (!m) return { merge: false, why: `no single version step in "${title}"` };
  const [, pkg, fa, fi, ta, ti] = m;
  if (fa !== ta) return { merge: false, why: `${pkg} ${fa} to ${ta} is a major update` };
  if (fa === '0' && fi !== ti) return { merge: false, why: `${pkg} 0.${fi} to 0.${ti} may break` };
  return { merge: true, why: `${pkg} stays on ${fa}.x` };
}

/** { merge, why } for one pull request. */
export function decide({ author, branch, title, commits = [], files = [], lock = null }, rules) {
  if (author !== 'dependabot[bot]') return { merge: false, why: `opened by ${author || 'nobody'}, not Dependabot` };
  const eco = /^dependabot\/([^/]+)\//.exec(branch)?.[1];
  if (!eco || !rules.ecosystems.includes(eco)) return { merge: false, why: `${branch} is not an update of ${rules.ecosystems.join(', ')}` };
  if (!commits.length) return { merge: false, why: 'no commits read' };
  const foreign = commits.find((c) => !(c.author === 'dependabot[bot]' && c.committer === 'web-flow' && c.verified === true));
  if (foreign) return { merge: false, why: `a commit not signed as Dependabot's (${foreign.author ?? 'unknown'}, ${foreign.verified ? 'signed' : 'unsigned'})` };
  if (!files.length) return { merge: false, why: 'no changed files read' };
  const other = files.find((f) => !MANIFEST.test(f));
  if (other) return { merge: false, why: `${other} is not a package manifest or lockfile` };
  const update = byTitle(title, rules.groups);
  if (!update.merge) return update;
  if (!lock) return { merge: false, why: 'no lockfile change read' };
  const held = lock.moved.filter(matcher(rules.hold_packages));
  if (held.length) return { merge: false, why: `it moves ${named(held)}, held by dep_merge.hold_packages: a person merges it` };
  if (rules.hold_install_scripts && lock.scripts.length) return { merge: false, why: `it adds an install script (${named(lock.scripts)}): a person reads it first` };
  if (lock.breaking.length) return { merge: false, why: `${named(lock.breaking)} may break` };
  return update;
}

export const cli = (argv) => main('gate-dep-merge', () => {
  const lines = (n) => (process.env[n] ?? '').split('\n').filter(Boolean);
  const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const { flags } = parseArgs(argv, ['config']);
  const rules = loadConfig(repoRoot() ?? process.cwd(), flags.config).dep_merge;
  const { PR_BASE_LOCK: base, PR_HEAD_LOCK: head } = process.env;
  const { merge, why } = decide({
    author: process.env.PR_AUTHOR ?? '', branch: process.env.PR_BRANCH ?? '', title: process.env.PR_TITLE ?? '',
    commits: lines('PR_COMMITS').map((l) => JSON.parse(l)), files: lines('PR_FILES'),
    lock: base && head ? lockChanges(json(base), json(head)) : null,
  }, rules);
  process.stdout.write(`[gate-dep-merge] ${merge ? 'merge' : 'leave open'}: ${why}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `merge=${merge}\n`);
  return 0;
});
