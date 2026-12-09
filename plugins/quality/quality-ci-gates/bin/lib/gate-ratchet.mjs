// gate-ratchet [<name> ...] [--write] [--accept] [--repo <dir>] [--config <file>]
//
// Baselines that may only shrink. Each entry of `ratchets` in the settings counts something per
// file and holds the count in a baseline file (`ratchet_dir`/<name>.baseline, one
// `count<TAB>key` row per entry). A rule written down but never checked does not hold; a rule
// checked against a whole old codebase never lands. A ratchet holds the line from today:
//   - check (the default) fails on a new entry or a count that rose, and on a count that fell or an
//     entry that went without the baseline following it, so the file always says where things stand;
//   - --write lowers the baseline to the tree as it is, and refuses while any count rose; with no
//     baseline yet it adopts the tree as it stands, which is how a ratchet starts;
//   - --write --accept writes a rise anyway, for the rare change a reviewer agreed to.
// Kinds:
//   function-length   every named function longer than `limit` lines (default 60), keyed
//                     file::name (a repeated name in one file is name#2, name#3). TypeScript and
//                     JavaScript are read with the project's own `typescript` package, Python with
//                     python3's ast module. The length is the function's whole span.
//   pattern           how often `pattern` (a regular expression) appears in each file, keyed by file:
//                     type escapes, lint disables, a deprecated call.
// Files are the tracked files matching `include` and not `exclude`.
// Exit 0 held, 1 a problem, 2 could not run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gitOut, loadConfig, main, matcher, parseArgs, regex, repoRoot, sayer } from './common.mjs';

const CODE_INCLUDE = ['*.ts', '*.tsx', '*.js', '*.jsx', '*.mjs', '*.cjs', '*.py'];
const DEFAULT_EXCLUDE = ['node_modules/*', '*/node_modules/*', '*.d.ts', '*.min.js', 'test/*', 'tests/*', '*/test/*', '*/tests/*',
  '*.test.*', '*.spec.*', 'dist/*', 'build/*', '*/dist/*', '*/build/*'];

/** Every named function over `limit` lines in a JavaScript or TypeScript source: [[name, lines]]. */
export function longFunctionsTs(ts, fileName, source, limit) {
  const kind = /\.[jt]sx$/.test(fileName) ? ts.ScriptKind.TSX : /\.[cm]?js$/.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const out = []; const seen = new Map();
  const isFn = (n) => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
  const note = (name, node) => {
    const lines = sf.getLineAndCharacterOfPosition(node.getEnd()).line - sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    if (lines <= limit) return;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    out.push([n > 1 ? `${name}#${n}` : name, lines]);
  };
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) note(node.name.text, node);
    else if ((ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node)) && node.name) note(node.name.getText(sf), node);
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isFn(node.initializer)) note(node.name.text, node.initializer);
    else if ((ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) && node.name && isFn(node.initializer)) note(node.name.getText(sf), node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const PY = `
import ast, json, sys
out = {}
for f in sys.argv[2:]:
    try:
        tree = ast.parse(open(f, encoding="utf-8").read(), f)
    except Exception as e:
        print(json.dumps({"error": f + ": " + str(e)})); sys.exit(0)
    seen, rows = {}, []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            start = min([node.lineno] + [d.lineno for d in node.decorator_list])
            lines = node.end_lineno - start + 1
            if lines > int(sys.argv[1]):
                rows.append((start, node.name, lines))
    for _, name, lines in sorted(rows):
        seen[name] = seen.get(name, 0) + 1
        rows_name = name if seen[name] == 1 else name + "#" + str(seen[name])
        out.setdefault(f, []).append([rows_name, lines])
print(json.dumps(out))
`;

function scanFunctionLength(repo, files, limit) {
  const found = new Map();
  const jsFiles = files.filter((f) => !f.endsWith('.py'));
  const pyFiles = files.filter((f) => f.endsWith('.py'));
  if (jsFiles.length) {
    let ts;
    try { ts = createRequire(path.join(repo, 'package.json'))('typescript'); } catch {
      throw new Error('function-length reads JavaScript and TypeScript with the project\'s typescript package: npm install --save-dev typescript');
    }
    for (const f of jsFiles) for (const [name, lines] of longFunctionsTs(ts, f, readFileSync(path.join(repo, f), 'utf8'), limit)) found.set(`${f}::${name}`, lines);
  }
  if (pyFiles.length) {
    const done = spawnSync('python3', ['-c', PY, String(limit), ...pyFiles], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (done.status !== 0) throw new Error(`function-length needs python3 for .py files: ${done.stderr || done.error?.message}`);
    const result = JSON.parse(done.stdout);
    if (result.error) throw new Error(`function-length could not parse ${result.error}`);
    for (const [f, rows] of Object.entries(result)) for (const [name, lines] of rows) found.set(`${f}::${name}`, lines);
  }
  return found;
}

function scanPattern(repo, files, source, name) {
  const re = regex(source, name, 'g');
  const found = new Map();
  for (const f of files) {
    const count = (readFileSync(path.join(repo, f), 'utf8').match(re) ?? []).length;
    if (count) found.set(f, count);
  }
  return found;
}

export function parseBaseline(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const tab = line.indexOf('\t');
    map.set(line.slice(tab + 1), Number(line.slice(0, tab)));
  }
  return map;
}

export function formatBaseline(found, ratchet) {
  const rows = [...found].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return [`# ${ratchet.name}: ${ratchet.kind === 'function-length' ? `functions over ${ratchet.limit ?? 60} lines` : `matches of ${ratchet.pattern}`}. count<TAB>key.`,
    '# This file only shrinks. After a fix, run gate-ratchet --write. A new row is a review finding.',
    ...rows.map(([key, n]) => `${n}\t${key}`), ''].join('\n');
}

/** What is wrong, given what the tree holds and what the baseline allows. */
export function judge(found, baseline, unit) {
  const rose = []; const stale = [];
  for (const [key, n] of found) {
    const allowed = baseline.get(key);
    if (allowed === undefined) rose.push(`${key}: ${n} ${unit}, new: fix it rather than add to the baseline`);
    else if (n > allowed) rose.push(`${key}: rose from ${allowed} to ${n} ${unit}`);
    else if (n < allowed) stale.push(`${key}: fell from ${allowed} to ${n}: run gate-ratchet --write so the baseline follows`);
  }
  for (const key of baseline.keys()) if (!found.has(key)) stale.push(`${key}: gone: run gate-ratchet --write to drop it`);
  return { rose, stale };
}

export const cli = (argv) => main('gate-ratchet', () => {
  const say = sayer('gate-ratchet');
  const { flags, words } = parseArgs(argv, ['repo', 'config']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const config = loadConfig(repo, flags.config);
  const ratchets = config.ratchets.filter((r) => !words.length || words.includes(r.name));
  if (!ratchets.length) { say(words.length ? `no ratchet named ${words.join(', ')}` : 'no ratchets set'); return words.length ? 2 : 0; }
  const tracked = gitOut(repo, ['-c', 'core.quotePath=false', 'ls-files']).split('\n').filter((f) => f && existsSync(path.join(repo, f)));
  let status = 0;
  for (const r of ratchets) {
    if (!r.name || !['function-length', 'pattern'].includes(r.kind)) throw new Error(`each ratchet needs a name and a kind (function-length or pattern): ${JSON.stringify(r)}`);
    const include = matcher(r.include ?? (r.kind === 'function-length' ? CODE_INCLUDE : ['*']));
    const exclude = matcher(r.exclude ?? DEFAULT_EXCLUDE);
    const files = tracked.filter((f) => include(f) && !exclude(f));
    const found = r.kind === 'function-length' ? scanFunctionLength(repo, files, r.limit ?? 60) : scanPattern(repo, files, r.pattern, r.name);
    const file = path.join(repo, config.ratchet_dir, `${r.name}.baseline`);
    const had = existsSync(file);
    const baseline = had ? parseBaseline(readFileSync(file, 'utf8')) : new Map();
    const { rose, stale } = judge(found, baseline, r.kind === 'function-length' ? 'lines' : 'matches');
    if (flags.write) {
      if (rose.length && had && !flags.accept) {
        for (const p of rose) say(`FAIL ${r.name}: ${p}`);
        say(`${r.name}: not written: a baseline only shrinks (--accept writes it anyway)`);
        status = 1;
        continue;
      }
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, formatBaseline(found, r));
      say(`${r.name}: baseline written, ${found.size} entr${found.size === 1 ? 'y' : 'ies'}`);
      continue;
    }
    if (!had && found.size) {
      say(`FAIL ${r.name}: no baseline at ${path.relative(repo, file)}: run gate-ratchet --write ${r.name} once to adopt it`);
      status = 1;
      continue;
    }
    for (const p of [...rose, ...stale]) say(`FAIL ${r.name}: ${p}`);
    if (rose.length || stale.length) status = 1;
    else say(`${r.name}: ${files.length} files, ${found.size} entr${found.size === 1 ? 'y' : 'ies'} in the baseline, none new, none grown`);
  }
  return status;
});
