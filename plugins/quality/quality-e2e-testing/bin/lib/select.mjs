// Which scenarios a run takes. E2E_ALL=1 takes every one, E2E_ONLY=a,b the ones named, and
// otherwise only what the change touches: a scenario whose own file changed, or whose `covers`
// globs match a changed file. The change is this branch since it left the base ref, plus
// everything uncommitted.
import { execFileSync } from 'node:child_process';

const runGit = cwd => args => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

/** Every path the change touches: committed since `baseRef`, staged, unstaged and untracked. */
export function changedFiles({ git = runGit(), baseRef = 'origin/main' } = {}) {
  let base;
  try { base = git(['merge-base', baseRef, 'HEAD']).trim(); } catch {
    throw new Error(`cannot tell what changed (no ${baseRef} here): name scenarios with E2E_ONLY=a,b, run them all with E2E_ALL=1, or set baseRef`);
  }
  const lists = [git(['diff', '--name-only', base, 'HEAD']), git(['diff', '--name-only', 'HEAD']), git(['ls-files', '--others', '--exclude-standard'])];
  return [...new Set(lists.join('\n').split('\n').map(line => line.trim()).filter(Boolean))];
}

/** A glob as an anchored pattern over repo paths: `**` crosses folders, `*` stays in one. */
export function globPattern(glob) {
  const body = glob.split(/(\*\*\/|\*\*|\*)/).map(part => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp(`^${body}$`);
}

/** What lets a change slip past its scenarios: a scenario with no covers, or a glob that matches
 *  none of `files`, because its source was renamed or deleted. Empty when all is well. */
export function staleCovers(scenarios, files) {
  const problems = [];
  for (const s of scenarios) {
    if (!s.covers?.length) { problems.push(`${s.id}: no covers`); continue; }
    for (const glob of s.covers) {
      const pattern = globPattern(glob);
      if (!files.some(f => pattern.test(f))) problems.push(`${s.id}: ${glob} matches no tracked file`);
    }
  }
  return problems;
}

/** The scenarios to run, from [{ id, file, covers }], `file` being the scenario's repo path.
 *  Returns { picked: ids, why: one line, uncovered: changed source files no scenario covers }. */
export function select(scenarios, { env = process.env, changed = null, sourceGlobs = [], baseRef = 'origin/main', git } = {}) {
  const ids = scenarios.map(s => s.id);
  if (env.E2E_ALL === '1') return { picked: ids, why: 'every scenario (E2E_ALL=1)', uncovered: [] };
  if (env.E2E_ONLY) {
    const named = env.E2E_ONLY.split(',').map(s => s.trim()).filter(Boolean);
    return { picked: ids.filter(id => named.includes(id)), why: `named in E2E_ONLY: ${named.join(', ')}`, uncovered: [] };
  }
  const files = changed ?? changedFiles({ git, baseRef });
  const covered = new Set();
  const picked = scenarios.filter(s => {
    const patterns = (s.covers ?? []).map(globPattern);
    const hits = files.filter(f => patterns.some(p => p.test(f)));
    hits.forEach(f => covered.add(f));
    return files.includes(s.file) || hits.length > 0;
  }).map(s => s.id);
  const sources = sourceGlobs.map(globPattern);
  const uncovered = files.filter(f => !covered.has(f) && sources.some(p => p.test(f)));
  const why = picked.length
    ? `${picked.length} scenario(s) for what changed since ${baseRef}`
    : `nothing to run: no scenario covers what changed since ${baseRef} (E2E_ONLY=a,b names some, E2E_ALL=1 runs every one)`;
  return { picked, why, uncovered };
}

export { runGit };
