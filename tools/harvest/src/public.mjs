// The public check: nothing private reaches a commit of this repo, because a pushed commit is public
// for good. Two checks, both on what a change adds:
//
//   private terms  every term in tools/harvest/.data/banned-terms.txt (or HARVEST_PRIVATE_TERMS, one
//                  term per line, for CI), on file paths, added lines and commit messages. A term is
//                  plain text; a line that starts with re: is a regular expression. A finding names
//                  the file and line, never the term, so a CI log cannot leak it.
//   copied prose   a run of COPY_WORDS words that a Markdown file shares with a private source
//                  snapshot under tools/harvest/.data/sources/. Text lifted from a private project can
//                  carry its facts even when no name in it is private. Runs only where the snapshots
//                  are. Phrases already shared when the baseline was taken are recorded in
//                  tools/harvest/.data/copies-accepted.json and pass.
//
// The author field of a plugin or marketplace manifest and the LICENSE copyright line are
// attribution, and pass.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DATA_DIR } from './harvest.mjs';

export const COPY_WORDS = 8;

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr.trim()}`);
  return r.stdout;
}

// The private data folder. A worktree has none of its own, so fall back to the main checkout's.
export function dataDir(repo) {
  const own = path.join(repo, DATA_DIR);
  if (fs.existsSync(own)) return own;
  const common = path.resolve(repo, git(repo, ['rev-parse', '--git-common-dir']).trim());
  const main = path.join(path.dirname(common), DATA_DIR);
  return fs.existsSync(main) ? main : null;
}

// With HARVEST_REQUIRE_TERMS=1 (CI) the list comes only from HARVEST_PRIVATE_TERMS. A data folder
// in the checkout is never read then: a pull request could commit one, or a link to one, and bring
// its own list.
function termsText(repo, env) {
  if (env.HARVEST_REQUIRE_TERMS === '1') return env.HARVEST_PRIVATE_TERMS ?? '';
  const data = dataDir(repo);
  const file = data && path.join(data, 'banned-terms.txt');
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : env.HARVEST_PRIVATE_TERMS ?? '';
}

// One term per line. `text:` marks plain text and `re:` a regular expression. An unprefixed line is
// plain text, unless it holds regex syntax: then what it means is unclear, and the check stops
// rather than guess. Every error names the line number only, never the term.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REGEX_SYNTAX = /[\\[\]()|*+?{}^$]/;

// Returns a matcher with test(text), or null when there are no terms. Each term stays its own
// RegExp: joined, two terms could clash (a named group twice) and the error would quote both.
export function loadTerms(repo, env = process.env) {
  const patterns = [];
  termsText(repo, env).split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    let source;
    if (line.startsWith('re:')) source = line.slice(3).trim();
    else if (line.startsWith('text:')) source = escapeRe(line.slice(5).trim());
    else if (REGEX_SYNTAX.test(line)) throw new Error(`private terms: line ${i + 1} has regex syntax. Prefix it with re: or text:`);
    else source = escapeRe(line);
    if (!source) return;
    let re = null;
    try { re = new RegExp(source, 'i'); } catch { /* reported below, without the error's text */ }
    if (!re) throw new Error(`private terms: line ${i + 1} is not a valid regular expression`);
    patterns.push(re);
  });
  return patterns.length ? { test: (text) => patterns.some((re) => re.test(text)) } : null;
}

// Every git call that reads a change asks for one fixed form: no colour, no external diff or
// textconv driver, every file read as text, fixed prefixes, no rename pairing. No checkout setting
// or attribute can then hide an added line.
const GITQ = ['-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '-c', 'color.ui=false'];
const FORM = ['--no-color', '--no-ext-diff', '--no-textconv', '--text', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/'];

const unquote = (p) => (p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1) : p);

const ATTRIBUTION = [
  { file: /(^|\/)(plugin|marketplace)\.json$/, line: /^\s*("(author|owner)"\s*:\s*\{\s*)?"(name|email)"\s*:\s*"[^"]*"\s*\}?\s*,?\s*$/ },
  { file: /(^|\/)LICENSE$/, line: /^Copyright \(c\) \d{4}/ },
];
const attribution = (file, text) => ATTRIBUTION.some((a) => a.file.test(file) && a.line.test(text));

// A three-dot range would also list commits only the base has: read what the tip adds.
const tipRange = (mode) => mode.replace('...', '..');
// Every commit of a range, a side branch's included: a line one commit adds and a later one removes
// was still pushed. A merge is diffed against its first parent, so its resolution is read too.
const EVERY_COMMIT = ['--diff-merges=first-parent'];

// Added lines as { file, line, text }. mode: '--staged', '--tree' or a commit range.
export function addedLines(repo, mode) {
  if (mode === '--tree') {
    const out = [];
    for (const file of git(repo, ['ls-files']).split('\n').filter(Boolean)) {
      const full = path.join(repo, file);
      let body;
      try { body = fs.readFileSync(full); } catch { continue; }
      if (body.includes(0)) continue;
      body.toString('utf8').split('\n').forEach((text, i) => out.push({ file, line: i + 1, text }));
    }
    return out;
  }
  const args = mode === '--staged' ? [...GITQ, 'diff', '--cached', '-U0', ...FORM]
    : [...GITQ, 'log', '-p', '-U0', ...FORM, '--format=', ...EVERY_COMMIT, tipRange(mode)];
  const out = [];
  let file = null;
  let line = 0;
  let inHunk = false;
  // A file header is read only between `diff --git` and the first `@@`: inside a hunk an added
  // line that starts with "++ " is content.
  for (const text of git(repo, args).split('\n')) {
    if (text.startsWith('diff --git ')) { file = null; inHunk = false; continue; }
    const hunk = /^@@ -\S+ \+(\d+)/.exec(text);
    if (hunk) { line = Number(hunk[1]); inHunk = true; continue; }
    if (!inHunk) {
      if (text.startsWith('+++ ')) {
        const name = unquote(text.slice(4).replace(/\t$/, ''));
        file = name === '/dev/null' ? null : name.replace(/^b\//, '');
      }
      continue;
    }
    if (file && text.startsWith('+')) { out.push({ file, line, text: text.slice(1) }); line += 1; }
  }
  return out;
}

// Paths a change adds or keeps: the tracked files, the staged ones, or those each commit touches.
export function changedPaths(repo, mode) {
  const list = mode === '--tree' ? git(repo, ['ls-files', '-z'])
    : mode === '--staged' ? git(repo, [...GITQ, 'diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=d'])
      : git(repo, [...GITQ, 'log', '--format=', '--name-only', '-z', '--no-renames', '--diff-filter=d', ...EVERY_COMMIT, tipRange(mode)]);
  return [...new Set(list.split('\0').map((p) => p.replace(/^\n+/, '')).filter(Boolean))];
}

export function messages(repo, mode) {
  if (mode === '--staged' || mode === '--tree') return [];
  return git(repo, ['log', '--format=%H%x00%B%x01', tipRange(mode)]).split('\x01').map((s) => s.trim()).filter(Boolean)
    .map((s) => { const [sha, body] = s.split('\x00'); return { sha: sha.slice(0, 12), body }; });
}

export function scanTerms(repo, mode, terms) {
  const findings = [];
  // A path can hold a term too, even across a folder boundary. No part of such a path is printed,
  // only a number: the order `git diff --name-only` (or `git ls-files`) lists the paths in.
  const labels = new Map();
  const safe = (p) => {
    if (!terms.test(p)) return p;
    if (!labels.has(p)) labels.set(p, labels.size + 1);
    return `[path ${labels.get(p)}]`;
  };
  for (const p of changedPaths(repo, mode)) if (terms.test(p)) findings.push(`${safe(p)}: private term in file path`);
  for (const r of addedLines(repo, mode)) {
    if (terms.test(r.text) && !attribution(r.file, r.text)) findings.push(`${safe(r.file)}:${r.line}: private term`);
  }
  for (const m of messages(repo, mode)) if (terms.test(m.body)) findings.push(`commit ${m.sha} message: private term`);
  return findings;
}

const words = (text) => text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
function* runsOf(text) {
  const w = words(text);
  for (let i = 0; i + COPY_WORDS <= w.length; i++) yield w.slice(i, i + COPY_WORDS).join(' ');
}

// Every COPY_WORDS-word run in the private snapshots, to the family it came from.
export function sourceRuns(data) {
  const dir = path.join(data, 'sources');
  const runs = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && !e.name.startsWith('.')) {
        const family = path.relative(dir, full).split(path.sep)[0];
        for (const run of runsOf(fs.readFileSync(full, 'utf8'))) if (!runs.has(run)) runs.set(run, family);
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return runs;
}

const isProse = (file) => file.endsWith('.md');

// Markdown files the change touches, read as they are in the checkout.
function proseFiles(repo, mode) {
  const list = mode === '--tree' ? git(repo, ['ls-files'])
    : mode === '--staged' ? git(repo, ['diff', '--cached', '--name-only', '--diff-filter=AM', '--no-renames'])
      : git(repo, ['diff', '--name-only', '--diff-filter=AM', '--no-renames', mode.includes('..') ? mode : `${mode}..HEAD`]);
  return list.split('\n').filter((f) => f && isProse(f) && fs.existsSync(path.join(repo, f)));
}

// Per file, every shared run by hash, with where it starts in the file's words.
export function sharedRuns(repo, files, runs) {
  const out = {};
  for (const file of files) {
    const found = new Map();
    let at = 0;
    for (const run of runsOf(fs.readFileSync(path.join(repo, file), 'utf8'))) {
      if (runs.has(run) && !found.has(hash(run))) found.set(hash(run), { run, at, family: runs.get(run) });
      at += 1;
    }
    if (found.size) out[file] = found;
  }
  return out;
}

const PASSAGE_CHARS = 160;

// New shared runs that overlap are one passage: one finding each, its words joined back up.
function passages(found, ok) {
  const fresh = [...found].filter(([h]) => !ok.has(h)).map(([, r]) => r).sort((a, b) => a.at - b.at);
  const out = [];
  for (const r of fresh) {
    const last = out[out.length - 1];
    if (last && r.at <= last.end) {
      last.words.push(...r.run.split(' ').slice(last.end - r.at + 1));
      last.end = r.at + COPY_WORDS - 1;
    } else out.push({ words: r.run.split(' '), end: r.at + COPY_WORDS - 1, family: r.family });
  }
  return out.map((p) => {
    const text = p.words.join(' ');
    return { text: text.length > PASSAGE_CHARS ? `${text.slice(0, PASSAGE_CHARS)}...` : text, family: p.family };
  });
}

export function scanCopies(repo, mode, data) {
  const accepted = readAccepted(data);
  const shared = sharedRuns(repo, proseFiles(repo, mode), sourceRuns(data));
  const findings = [];
  for (const [file, found] of Object.entries(shared)) {
    for (const p of passages(found, new Set(accepted[file] ?? []))) findings.push(`${file}: shares "${p.text}" with private source ${p.family}`);
  }
  return findings;
}

const acceptedFile = (data) => path.join(data, 'copies-accepted.json');
const readAccepted = (data) => (fs.existsSync(acceptedFile(data)) ? JSON.parse(fs.readFileSync(acceptedFile(data), 'utf8')) : {});

// Record every phrase the tracked Markdown shares with the snapshots as reviewed.
export function acceptCopies(repo, data) {
  const shared = sharedRuns(repo, proseFiles(repo, '--tree'), sourceRuns(data));
  const out = Object.fromEntries(Object.entries(shared).sort().map(([file, found]) => [file, [...found.keys()].sort()]));
  fs.writeFileSync(acceptedFile(data), JSON.stringify(out, null, 2) + '\n');
  return Object.values(out).reduce((n, list) => n + list.length, 0);
}

// { status, lines }: status 0 clean, 1 a finding, 2 could not check.
export function checkPublic(repo, mode, { env = process.env } = {}) {
  const lines = [];
  let status = 0;
  let terms;
  try { terms = loadTerms(repo, env); } catch (error) { return { status: 2, lines: [error.message] }; }
  if (terms) {
    const found = scanTerms(repo, mode, terms);
    lines.push(...found);
    if (found.length) status = 1;
    else lines.push('private terms: clean');
  } else if (env.HARVEST_REQUIRE_TERMS === '1') {
    return { status: 2, lines: ['private terms: no list found and HARVEST_REQUIRE_TERMS=1. Set HARVEST_PRIVATE_TERMS'] };
  } else {
    lines.push('private terms: skipped, no tools/harvest/.data/banned-terms.txt');
  }
  const data = dataDir(repo);
  if (data && fs.existsSync(path.join(data, 'sources'))) {
    const found = scanCopies(repo, mode, data);
    lines.push(...found);
    if (found.length) {
      status = 1;
      lines.push('Rewrite each phrase in your own words. If it is generic and safe, run `node tools/harvest/bin/harvest.mjs public --accept-copies`.');
    } else lines.push('copied prose: clean');
  } else {
    lines.push('copied prose: skipped, no source snapshots here');
  }
  return { status, lines };
}
