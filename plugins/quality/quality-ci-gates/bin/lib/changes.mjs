// What a change adds, read one way for every scan.
//
// A range is every commit's own patch, never the range's net diff: a push carries each commit, so a
// line one commit adds and the next removes still leaves. A merge is read against its first parent.
// The patch is asked for in a form no checkout setting and no attribute can change: raw path names,
// fixed prefixes, no external diff or textconv driver, every file read as text, type changes
// included, and no rename pairing, so a renamed file is read whole at its new path.
import { git, gitOut, ZERO } from './common.mjs';

const GITQ = ['-c', 'core.quotePath=false', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false',
  '-c', 'log.showRoot=true', '-c', 'log.showSignature=false', '-c', 'color.ui=false'];
const FORM = ['--no-color', '--no-ext-diff', '--no-textconv', '--text', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/',
  '--diff-filter=ACMRT'];

/** `A..B` or `A...B` to the revisions git log should walk: the commits B has and A has not. */
export function revsOf(repo, range) {
  const m = /^(.*?)\.\.\.?(.*)$/.exec(range);
  if (!m) return [range];
  const [, left, right] = m;
  const empty = gitOut(repo, ['hash-object', '-t', 'tree', '/dev/null']);
  if (!left || left === empty) return [right || 'HEAD'];
  return [`${left}..${right || 'HEAD'}`];
}

function unquote(p) {
  return p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1) : p;
}

/** Parses a -U0 patch into rows of { path, line, text }. Text is read byte for byte (latin1), so a
 *  byte that is not UTF-8 cannot stop the scan; paths are read as UTF-8. */
export function parsePatch(buf) {
  const rows = [];
  let file = '(unnamed path)'; let inHunk = false; let n = 0;
  let start = 0;
  while (start < buf.length) {
    let end = buf.indexOf(10, start);
    if (end < 0) end = buf.length;
    const raw = buf.subarray(start, end);
    start = end + 1;
    const head = raw.subarray(0, 12).toString('latin1');
    if (head.startsWith('diff --git ')) { inHunk = false; file = '(unnamed path)'; continue; }
    if (!inHunk && head.startsWith('+++ ')) {
      let p = unquote(raw.subarray(4).toString('utf8'));
      if (p.startsWith('b/')) p = p.slice(2);
      file = p;
      continue;
    }
    if (head.startsWith('@@ ')) {
      const m = /\+(\d+)/.exec(raw.toString('latin1'));
      n = m ? Number(m[1]) : 0;
      inHunk = true;
      continue;
    }
    if (inHunk && raw[0] === 43) { rows.push({ path: file, line: n, text: raw.subarray(1).toString('latin1') }); n++; }
  }
  return rows;
}

function readChange(repo, mode, extra) {
  const args = mode === '--staged'
    ? [...GITQ, 'diff', '--cached', ...FORM, ...extra]
    : [...GITQ, 'log', '--format=', '--diff-merges=first-parent', ...FORM, ...extra, ...revsOf(repo, mode), '--'];
  const r = git(repo, args, { buffer: true });
  if (!r.ok) throw new Error(`could not read the change ${mode}: ${r.err.trim()}`);
  return r.out;
}

/** Every added line of the index (`--staged`) or of each commit of a range. */
export function addedLines(repo, mode) {
  return parsePatch(readChange(repo, mode, ['-U0']));
}

/** Every path the index or a range adds or changes, once. A deletion is not listed. */
export function changedPaths(repo, mode) {
  const out = readChange(repo, mode, ['--name-only']).toString('utf8');
  return [...new Set(out.split('\n').filter(Boolean).map(unquote))].sort();
}

/** Every path a range touches, deletions included, as a net diff. A deletion is a change. */
export function touchedPaths(repo, diffRange) {
  const out = gitOut(repo, [...GITQ, 'diff', '--name-only', '--no-renames', diffRange]);
  return out.split('\n').filter(Boolean).map(unquote);
}

/** Every line of every tracked text file as it is on disk. */
export function treeLines(repo) {
  const r = git(repo, [...GITQ, 'grep', '-I', '-n', '-z', '--no-color', '-e', ''], { buffer: true });
  if (!r.ok && r.code !== 1) throw new Error(`could not read the tree: ${r.err.trim()}`);
  const rows = [];
  let start = 0; const buf = r.out;
  while (start < buf.length) {
    let end = buf.indexOf(10, start);
    if (end < 0) end = buf.length;
    const raw = buf.subarray(start, end);
    start = end + 1;
    const a = raw.indexOf(0); const b = raw.indexOf(0, a + 1);
    if (a < 0 || b < 0) continue;
    rows.push({ path: raw.subarray(0, a).toString('utf8'), line: Number(raw.subarray(a + 1, b).toString('latin1')), text: raw.subarray(b + 1).toString('latin1') });
  }
  return rows;
}

/** The commits of a range, oldest first. Throws when git cannot list it. */
export function commitsOf(repo, range) {
  const out = gitOut(repo, ['rev-list', '--reverse', ...revsOf(repo, range)]);
  return out.split('\n').filter(Boolean);
}

/** What one pushed ref brings, as { range, diffRange }: the commits (two dots) and what changed
 *  (three dots, from the merge base). A new branch, or one rewritten so its old tip is not an
 *  ancestor of the new one, is judged against the remote's main branch, since <old>..<new> would
 *  list every commit main gained meanwhile under this branch's name. With no remote main, the last
 *  five commits, or the whole history when it is shorter. */
export function pushRange(repo, remoteSha, localSha, { remote = 'origin', main = 'main' } = {}) {
  if (remoteSha && remoteSha !== ZERO && git(repo, ['merge-base', '--is-ancestor', remoteSha, localSha]).ok) {
    return { range: `${remoteSha}..${localSha}`, diffRange: `${remoteSha}...${localSha}` };
  }
  const base = `${remote}/${main}`;
  if (git(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${base}`]).ok) {
    return { range: `${base}..${localSha}`, diffRange: `${base}...${localSha}` };
  }
  if (git(repo, ['rev-parse', '--verify', '-q', `${localSha}~5`]).ok) {
    return { range: `${localSha}~5..${localSha}`, diffRange: `${localSha}~5...${localSha}` };
  }
  const empty = gitOut(repo, ['hash-object', '-t', 'tree', '/dev/null']);
  return { range: `${empty}..${localSha}`, diffRange: `${empty}..${localSha}` };
}
