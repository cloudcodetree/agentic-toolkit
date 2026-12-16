// Harvest: scan project folders for Claude Code pieces, snapshot them into tools/harvest/.data/, and track
// which ones have been folded into the function plugins. Zero dependencies.
//
// Everything this tool writes about source projects goes under tools/harvest/.data/, which is gitignored.
// The only tracked file it writes is .claude-plugin/marketplace.json.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

// Source folder name (inside .claude/ or .agents/) -> piece kind.
export const KINDS = {
  skills: 'skill',
  agents: 'agent',
  commands: 'command',
  hooks: 'hook',
  rules: 'rule',
  workflows: 'workflow',
  'output-styles': 'output-style',
};
// Project files outside .claude/ that a family asks to track: scripts, git hooks, CI, wiki pages.
export const FILE_KIND = 'file';
// Private working data: snapshots, catalog, cross-reference, config. Gitignored.
export const DATA_DIR = path.join('tools', 'harvest', '.data');

const DIR_OF = { ...Object.fromEntries(Object.entries(KINDS).map(([dir, kind]) => [kind, dir])), [FILE_KIND]: 'files' };

const DEFAULT_PRUNE = [
  'node_modules', '.git', 'worktrees', '.demo-build-cache', 'sandbox', 'extern',
  'dist', 'build', '.next', '.venv', 'venv', 'Pods',
];

// Real key shapes only. A regex definition such as AKIA[0-9A-Z]{16} does not match itself.
const SECRET_PATTERNS = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key id', /AKIA[0-9A-Z]{16}/],
  ['GitHub token', /gh[pousr]_[0-9A-Za-z]{36,}/],
  ['Slack token', /xox[baprs]-[0-9A-Za-z-]{10,}/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['Stripe live key', /sk_live_[0-9A-Za-z]{16,}/],
  ['Anthropic or OpenAI key', /sk-(ant-)?[A-Za-z0-9_-]{32,}/],
  ['JWT', /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
];

export function findSecret(text) {
  for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) return label;
  return null;
}

export const sha = (data) => crypto.createHash('sha1').update(data).digest('hex').slice(0, 12);
export const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
export const tildify = (p) => (p.startsWith(os.homedir()) ? '~' + p.slice(os.homedir().length) : p);
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
// The physical path in its on-disk case. The JS realpath keeps the case a link was written in, so
// on a case-insensitive disk two spellings of one folder would compare unequal.
const realpath = (p) => fs.realpathSync.native(p);
const isDir = (p) => {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
};

// Top-level frontmatter keys only. Block scalars (| and >) are joined into one line.
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) {
      key = kv[1];
      const v = kv[2].trim();
      out[key] = /^[|>][+-]?$/.test(v) ? '' : v.replace(/^["']|["']$/g, '');
    } else if (key && /^\s+\S/.test(line)) {
      out[key] = (out[key] + ' ' + line.trim()).trim();
    }
  }
  return out;
}

function globToRegex(glob) {
  return new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
}

// A path glob: `**` crosses folders, `*` stays inside one.
export function pathGlob(glob) {
  const body = glob.split('**').map((part) => part
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*')).join('.*');
  return new RegExp('^' + body + '$');
}

// tools/harvest/.data/config.json. Only the projects it names are ever opened. Nothing is discovered.
//   roots     folders that hold the projects
//   families  { "<family>": { "sources": ["<project>", ...], "prefer": "first" } }
//             the projects to scan. Projects that share pieces (two checkouts of one repo)
//             are listed together and snapshot as one family
//   exclude   [{ "project": "<name>", "reason": "..." }]   refused even if a family names it
//   skip      [{ "match": "<project>:<kind>/<name>", "reason": "..." }]   * is a wildcard
//   families.<family>.track   path globs of project files to track as well, for example
//             ["tools/**", ".githooks/*", ".github/workflows/*", "docs/wiki/*.md"]
// A folder that holds a .no-harvest file is never read, whatever the config says.
export function loadConfig(repoRoot) {
  const base = readJson(path.join(repoRoot, DATA_DIR, 'config.json'), {});
  return {
    roots: base.roots ?? ['~/Development'],
    maxDepth: base.maxDepth ?? 5,
    prune: base.prune ?? DEFAULT_PRUNE,
    families: base.families ?? {},
    exclude: base.exclude ?? [],
    skip: base.skip ?? [],
  };
}

// A project that carries .claude/nda/ is under a confidentiality agreement. It is never read,
// and neither is any clone its client/ folder links to. Their names never reach any output.
export function restrictedDirs(projectDirs) {
  const out = new Set();
  for (const dir of projectDirs) {
    if (!isDir(path.join(dir, '.claude', 'nda'))) continue;
    out.add(realpath(dir));
    const client = path.join(dir, 'client');
    if (!isDir(client)) continue;
    for (const name of fs.readdirSync(client)) {
      try { out.add(realpath(path.join(client, name))); } catch { /* dangling link */ }
    }
  }
  return out;
}

// Every folder at any depth under dir that carries an NDA marker. Links are not followed: a link
// is judged where it leads, by the guard.
function nestedNdaDirs(dir) {
  const found = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    if (isDir(path.join(d, '.claude', 'nda'))) found.push(d);
    for (const e of entries) if (e.isDirectory() && e.name !== '.git') walk(path.join(d, e.name));
  };
  walk(dir);
  return found;
}

export const OPT_OUT = '.no-harvest';

function findClaudeDirs(projectDir, maxDepth, prune, guard) {
  const found = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.name === OPT_OUT)) return; // this folder opted out, at any depth
    for (const e of entries) {
      if (!e.isDirectory() || prune.includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (guard(full)) continue; // under an NDA marker, a client clone or an excluded project
      if (e.name === '.claude' || e.name === '.agents') {
        if (!fs.existsSync(path.join(full, OPT_OUT))) found.push(full); // .claude itself can opt out
      } else if (depth < maxDepth) walk(full, depth + 1);
    }
  };
  walk(projectDir, 0);
  return found;
}

const isUnder = (p, dir) => p === dir || p.startsWith(dir + path.sep);

// A link can lead anywhere, so every path is judged by where it really is. The guard returns true
// when the real path is outside the project, under a blocked folder (an NDA project, the clones it
// links to, an excluded project), or below a folder of the project that opts out or carries an
// NDA marker. A dangling path returns false: the caller counts it.
function makeGuard(projectReal, blocked) {
  return (full) => {
    let real;
    try { real = realpath(full); } catch { return false; }
    if (!isUnder(real, projectReal)) return true;
    if ([...blocked].some((dir) => isUnder(real, dir))) return true;
    for (let d = real; isUnder(d, projectReal); d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, OPT_OUT)) || isDir(path.join(d, '.claude', 'nda'))) return true;
      if (d === projectReal) break;
    }
    return false;
  };
}

// Every file under dir, following symlinks that stay inside the project. A folder that holds
// .no-harvest is skipped. Dangling and refused links are counted, not returned.
function listFiles(dir, counters, guard) {
  const out = [];
  const walk = (d) => {
    const names = fs.readdirSync(d);
    if (names.includes(OPT_OUT)) return; // this folder opted out, at any depth
    for (const name of names.sort()) {
      if (name === '.DS_Store' || name === '__pycache__') continue;
      const full = path.join(d, name);
      let st;
      try { st = fs.statSync(full); } catch { counters.dangling += 1; continue; }
      if (guard(full)) { counters.refused += 1; continue; }
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) out.push({ abs: full, rel: path.relative(dir, full), mtime: st.mtimeMs, mode: st.mode & 0o777 });
    }
  };
  walk(dir);
  return out;
}

// Paths to ask git about for one file. Git refuses any path that runs through a symlink, so ask
// about the first symlink on the way down, and about the real file when it sits inside the project.
function ignoreProbes(projectReal, abs) {
  const probes = [];
  let current = projectReal;
  let link = null;
  for (const part of path.relative(projectReal, abs).split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) { link = current; break; }
  }
  probes.push(link ?? abs);
  if (link) {
    const real = realpath(abs);
    if (real.startsWith(projectReal + path.sep)) probes.push(real);
  }
  return probes;
}

// True when dir holds a .git entry. An entry that cannot be checked counts as present.
function hasGitEntry(dir) {
  try {
    fs.lstatSync(path.join(dir, '.git'));
    return true;
  } catch (error) {
    return error.code !== 'ENOENT' && error.code !== 'ENOTDIR';
  }
}

// Every folder at or above dir, a physical path, that holds a .git entry, nearest first.
function enclosingRepos(dir, cache) {
  if (!cache.has(dir)) {
    const parent = path.dirname(dir);
    const above = parent === dir ? [] : enclosingRepos(parent, cache);
    cache.set(dir, hasGitEntry(dir) ? [dir, ...above] : above);
  }
  return cache.get(dir);
}

const why = (run) => (run.error ? run.error.message : (run.stderr ?? '').trim());

// Files a repo they sit in gitignores. They are machine-local or private by the owner's own marking.
// A probe is asked of the nearest repo it really sits in. Each repo further out is asked about the
// root of the repo nested in it, since git answers nothing for a path inside a nested repo. One
// that ignores it hides everything inside. A git failure stops the scan: this check must never pass
// by accident. A probe has no repo only when no .git entry exists from its folder up to the
// filesystem root. Paths go in and out NUL-separated, so no name is quoted.
function gitIgnored(projectDir, absPaths) {
  if (!absPaths.length) return new Set();
  const projectReal = realpath(projectDir);
  const probesOf = new Map(absPaths.map((abs) => [abs, ignoreProbes(projectReal, path.join(projectReal, path.relative(projectDir, abs)))]));
  const cache = new Map();
  // Questions keyed `<repo root>\0<mode>`. The nearest repo is asked with its index. A repo further
  // out is asked with --no-index, which reads only its ignore rules: with its index, git refuses a
  // path inside a nested repo or submodule. It is asked about the nested repo's root and about the
  // probe itself, so a pattern such as `nested/*` or `*-local.md` counts too.
  const asks = new Map();
  const asksOf = new Map(); // probe -> question keys plus paths; any hit ignores the probe
  for (const probe of new Set([...probesOf.values()].flat())) {
    const repos = enclosingRepos(path.dirname(probe), cache);
    const pairs = repos.flatMap((root, i) => (i === 0 ? [[`${root}\0index`, probe]]
      : [[`${root}\0no-index`, repos[i - 1]], [`${root}\0no-index`, probe]]));
    asksOf.set(probe, pairs);
    for (const [key, p] of pairs) asks.set(key, new Set([...(asks.get(key) ?? []), p]));
  }
  const hits = new Set();
  for (const [key, paths] of asks) {
    const [root, mode] = key.split('\0');
    const args = ['-C', root, 'check-ignore', '-z', '--stdin', ...(mode === 'no-index' ? ['--no-index'] : [])];
    const run = spawnSync('git', args, { input: [...paths].join('\0') + '\0', encoding: 'utf8' });
    if (run.error || (run.status !== 0 && run.status !== 1)) {
      throw new Error(`git check-ignore failed in ${root}: ${why(run)}`);
    }
    for (const p of run.stdout.split('\0')) if (p) hits.add(`${key}\0${p}`);
  }
  const ignored = (probe) => asksOf.get(probe).some(([key, p]) => hits.has(`${key}\0${p}`));
  return new Set(absPaths.filter((abs) => probesOf.get(abs).some(ignored)));
}

function makePiece(project, claudeDir, kind, rel, files) {
  const bodies = files.map((f) => fs.readFileSync(f.abs));
  const main = kind === 'skill' ? files.findIndex((f) => f.rel === 'SKILL.md') : 0;
  const text = bodies[main].toString('utf8');
  const fm = parseFrontmatter(text);
  const base = path.basename(rel);
  return {
    project: project.name,
    kind,
    rel, // path under the kind's folder: a skill folder, or a file
    name: kind === 'skill' ? base : base.replace(/\.[^.]+$/, ''),
    stem: kind === 'skill' ? rel : rel.replace(/\.[^.]+$/, ''),
    description: (fm.description ?? '').slice(0, 200),
    frontmatter: Object.keys(fm).length > 0,
    source: tildify(path.join(claudeDir, DIR_OF[kind], rel)),
    files: files.map((f, i) => ({ rel: kind === 'skill' ? path.join(rel, f.rel) : rel, abs: f.abs, body: bodies[i], mode: f.mode })),
    sha: sha(Buffer.concat(files.flatMap((f, i) => [Buffer.from(f.rel + '\0'), bodies[i]]))),
    mtime: Math.max(...files.map((f) => f.mtime)),
    lines: text.split('\n').length,
    secret: bodies.map((b) => findSecret(b.toString('utf8'))).find(Boolean) ?? null,
  };
}

function collectPieces(project, claudeDir, counters, guard) {
  const pieces = [];
  for (const [dirName, kind] of Object.entries(KINDS)) {
    const kindDir = path.join(claudeDir, dirName);
    if (!isDir(kindDir)) continue;
    if (guard(kindDir)) { counters.refused += 1; continue; }
    const files = listFiles(kindDir, counters, guard);
    if (kind === 'skill') {
      for (const f of files.filter((x) => path.basename(x.rel) === 'SKILL.md')) {
        const skillRel = path.dirname(f.rel);
        if (skillRel === '.') continue;
        const inside = files
          .filter((x) => x.rel.startsWith(skillRel + path.sep))
          .map((x) => ({ ...x, rel: path.relative(skillRel, x.rel) }));
        pieces.push(makePiece(project, claudeDir, kind, skillRel, inside));
      }
      continue;
    }
    for (const f of files) {
      const base = path.basename(f.rel);
      if (base.startsWith('.') || /^readme\.md$/i.test(base)) continue;
      if ((kind === 'agent' || kind === 'command' || kind === 'rule') && !base.endsWith('.md')) continue;
      pieces.push(makePiece(project, claudeDir, kind, f.rel, [f]));
    }
  }
  return pieces;
}

const MAX_TRACKED_BYTES = 512 * 1024;

// Files a family tracks. Text only, under the size cap, outside pruned, opted-out and blocked folders.
function collectTracked(project, globs, prune, counters, guard) {
  const patterns = globs.map(pathGlob);
  const pieces = [];
  const walk = (dir, rel) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.name === OPT_OUT)) return;
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === '.DS_Store' || e.name === '__pycache__' || prune.includes(e.name)) continue;
      if (rel === '' && e.name === '.claude') continue; // .claude/ pieces are collected by kind
      const full = path.join(dir, e.name);
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!guard(full)) walk(full, childRel); continue; }
      if (e.isSymbolicLink() || !e.isFile() || !patterns.some((re) => re.test(childRel))) continue;
      const st = fs.statSync(full);
      if (st.size > MAX_TRACKED_BYTES) { counters.tooLarge = (counters.tooLarge ?? 0) + 1; continue; }
      const body = fs.readFileSync(full);
      if (body.includes(0)) continue; // binary
      pieces.push(makeFilePiece(project, childRel, { abs: full, body, mtime: st.mtimeMs, mode: st.mode & 0o777 }));
    }
  };
  if (patterns.length) walk(project.dir, '');
  return pieces;
}

function makeFilePiece(project, rel, file) {
  const text = file.body.toString('utf8');
  return {
    project: project.name,
    kind: FILE_KIND,
    rel,
    name: path.basename(rel),
    stem: rel,
    description: '',
    frontmatter: false,
    source: tildify(file.abs),
    files: [{ rel, abs: file.abs, body: file.body, mode: file.mode }],
    sha: sha(file.body),
    mtime: file.mtime,
    lines: text.split('\n').length,
    secret: findSecret(text),
  };
}

// Hook wiring a project declares in .claude/settings.json, flattened to one entry per command.
function readWiring(claudeDir, guard) {
  const file = path.join(claudeDir, 'settings.json');
  if (guard(file)) return [];
  let hooks;
  try { hooks = JSON.parse(fs.readFileSync(file, 'utf8')).hooks ?? {}; } catch { return []; }
  const out = [];
  for (const [event, groups] of Object.entries(hooks)) {
    for (const group of groups ?? []) {
      for (const hook of group.hooks ?? []) out.push({ event, matcher: group.matcher ?? '', hook });
    }
  }
  return out;
}

function readMcpNames(projectDir) {
  try {
    return Object.keys(JSON.parse(fs.readFileSync(path.join(projectDir, '.mcp.json'), 'utf8')).mcpServers ?? {});
  } catch { return []; }
}

export function scan(config, repoRoot) {
  const self = realpath(repoRoot);
  const excluded = new Map(config.exclude.map((e) => [e.project, e.reason ?? 'excluded']));
  const skipRules = config.skip.map((s) => ({ re: globToRegex(s.match), reason: s.reason ?? 'skipped by config' }));
  const named = new Set(Object.values(config.families).flatMap((def) => def.sources ?? []));
  const trackOf = {};
  for (const def of Object.values(config.families)) for (const source of def.sources ?? []) trackOf[source] = def.track ?? [];
  const folders = [];
  for (const root of config.roots.map(expandHome)) {
    if (!isDir(root)) continue;
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      if (isDir(dir) && !name.startsWith('.')) folders.push({ name, dir });
    }
  }
  // The confidentiality marker is checked on every folder, so a named project that an
  // unnamed one links to as client work is still refused. Nothing else in an unnamed folder is read.
  const restricted = restrictedDirs(folders.map((p) => p.dir));
  const projects = folders.filter((p) => named.has(p.name));
  const counters = { dangling: 0, refused: 0 };
  // Folders no link may lead into, whichever project the link sits in.
  const blocked = new Set(restricted);
  for (const p of folders) if (excluded.has(p.name)) blocked.add(realpath(p.dir));
  const result = {
    pieces: [], skipped: [], excludedProjects: [], wiring: {}, mcp: {}, counters,
    restrictedCount: restricted.size,
    unnamedCount: folders.length - projects.length,
    optedOutCount: 0,
    missing: [...named].filter((name) => !folders.some((p) => p.name === name)).sort(),
  };

  const toRead = [];
  for (const project of projects) {
    const real = realpath(project.dir);
    if ([...restricted].some((dir) => isUnder(real, dir))) continue;
    if (fs.existsSync(path.join(project.dir, OPT_OUT))) { result.optedOutCount += 1; continue; }
    if (self === real || self.startsWith(real + path.sep)) continue; // this repo, or a folder that holds it
    if (excluded.has(project.name)) {
      result.excludedProjects.push({ project: project.name, reason: excluded.get(project.name) });
      continue;
    }
    toRead.push({ project, real });
  }
  // Before any project is read: an NDA project nested at any depth inside one, and the clones its
  // client/ folder links to, are blocked as well.
  for (const dir of restrictedDirs(toRead.flatMap(({ real }) => nestedNdaDirs(real)))) blocked.add(dir);

  for (const { project, real } of toRead) {
    if ([...blocked].some((dir) => isUnder(real, dir))) continue; // a clone a nested NDA project links to
    const found = [];
    const guard = makeGuard(real, blocked);
    for (const claudeDir of findClaudeDirs(project.dir, config.maxDepth, config.prune, guard)) {
      found.push(...collectPieces(project, claudeDir, counters, guard));
      const wiring = readWiring(claudeDir, guard);
      if (wiring.length) result.wiring[project.name] = [...(result.wiring[project.name] ?? []), ...wiring];
    }
    found.push(...collectTracked(project, trackOf[project.name] ?? [], config.prune, counters, guard));
    const mcp = readMcpNames(project.dir);
    if (mcp.length) result.mcp[project.name] = mcp;
    const ignored = gitIgnored(project.dir, found.flatMap((p) => p.files.map((f) => f.abs)));
    for (const piece of found) {
      const id = `${piece.project}:${piece.kind}/${piece.kind === 'skill' ? piece.name : piece.stem}`;
      const rule = skipRules.find((r) => r.re.test(id));
      const isIgnored = piece.files.some((f) => ignored.has(f.abs));
      // A tracked file the repo ignores is build output or local state, not a source: count it only.
      if (isIgnored && piece.kind === FILE_KIND) { counters.ignoredFiles = (counters.ignoredFiles ?? 0) + 1; continue; }
      const reason = rule ? rule.reason
        : isIgnored ? 'gitignored in its source repo'
        : piece.secret ? `possible secret (${piece.secret})`
        : null;
      if (reason) result.skipped.push({ id, reason });
      else result.pieces.push(piece);
    }
  }
  return result;
}

// Group pieces into families and pick one copy where a family's sources disagree.
// Each surviving piece gets a stable id: <family>:<kind>/<path without extension>.
export function plan(scanResult, config) {
  const familyOf = {};
  for (const [name, def] of Object.entries(config.families)) {
    for (const source of def.sources ?? []) familyOf[source] = name;
  }
  const families = {};
  for (const piece of scanResult.pieces) {
    const name = familyOf[piece.project]; // scan only returns pieces from named projects
    const def = config.families[name];
    const family = (families[name] ??= {
      name,
      prefer: def.prefer ?? 'newest',
      order: def.sources,
      sources: new Set(),
      slots: new Map(),
    });
    family.sources.add(piece.project);
    const key = `${piece.kind}/${piece.rel}`;
    family.slots.set(key, [...(family.slots.get(key) ?? []), piece]);
  }
  for (const family of Object.values(families)) {
    family.pieces = [];
    for (const [key, copies] of [...family.slots].sort(([a], [b]) => a.localeCompare(b))) {
      const rank = (p) => (family.prefer === 'first' ? -family.order.indexOf(p.project) : p.mtime);
      const winner = copies.reduce((best, p) => (rank(p) > rank(best) ? p : best));
      family.pieces.push({
        ...winner,
        key,
        id: `${family.name}:${winner.kind}/${winner.stem}`,
        copies: copies.map((p) => p.project),
        variants: new Set(copies.map((p) => p.sha)).size,
      });
    }
    delete family.slots;
  }
  return Object.values(families).sort((a, b) => a.name.localeCompare(b.name));
}

// Write one folder of generated files, and remove what an earlier run wrote that is now gone.
function writeTree(dir, files) {
  const lockFile = path.join(dir, '.harvest-lock.json');
  const locked = readJson(lockFile, {}).files ?? [];
  const before = Array.isArray(locked) ? locked : Object.keys(locked);
  for (const [rel, { body, mode }] of files) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
    if (mode) fs.chmodSync(full, mode);
  }
  for (const rel of before) if (!files.has(rel)) fs.rmSync(path.join(dir, rel), { force: true });
  fs.writeFileSync(lockFile, json({ files: [...files.keys()].sort() }));
}

function snapshot(repoRoot, families, scanResult) {
  for (const family of families) {
    const files = new Map();
    for (const piece of family.pieces) {
      for (const f of piece.files) files.set(path.join(DIR_OF[piece.kind], f.rel), { body: f.body, mode: f.mode });
    }
    const wired = family.order.find((source) => scanResult.wiring[source]);
    if (wired) {
      files.set('hooks/wiring.source.json', {
        body: json({ note: 'How the source project wired its hooks. Reference only.', source: wired, wiring: scanResult.wiring[wired] }),
      });
    }
    writeTree(path.join(repoRoot, DATA_DIR, 'sources', family.name), files);
  }
}

export function renderCatalog(families, scanResult) {
  const kinds = [...Object.values(KINDS), FILE_KIND];
  const count = (family, kind) => family.pieces.filter((p) => p.kind === kind).length;
  const lines = [
    '# Source catalog',
    '',
    'Generated by `pnpm scan`. Private: it names source projects. Do not edit.',
    '',
    `Pieces found: ${scanResult.pieces.length}. Unique after merging copies: ${families.reduce((n, f) => n + f.pieces.length, 0)}.`,
    '',
    '## Families',
    '',
    `| Family | Projects | ${kinds.join(' | ')} |`,
    `|---|---|${kinds.map(() => '---:').join('|')}|`,
    ...families.map((f) => `| ${f.name} | ${[...f.sources].sort().join(', ')} | ${kinds.map((k) => count(f, k) || '').join(' | ')} |`),
    '',
    '## Left out of the scan',
    '',
    ...scanResult.excludedProjects.map((e) => `- Project \`${e.project}\`: ${e.reason}`),
    ...(scanResult.restrictedCount
      ? [`- ${scanResult.restrictedCount} folder(s) under a confidentiality marker (\`.claude/nda/\`). Never read. Names withheld.`]
      : []),
    ...(scanResult.optedOutCount
      ? [`- ${scanResult.optedOutCount} named folder(s) hold a \`${OPT_OUT}\` file. Never read. Names withheld.`]
      : []),
    ...(scanResult.unnamedCount
      ? [`- ${scanResult.unnamedCount} folder(s) under the roots are not named in the config. Never opened.`]
      : []),
    ...scanResult.missing.map((name) => `- \`${name}\` is named in the config but was not found under the roots.`),
    ...scanResult.skipped.map((s) => `- \`${s.id}\`: ${s.reason}`),
    ...(scanResult.counters.dangling ? [`- ${scanResult.counters.dangling} dangling symlink(s)`] : []),
    ...(scanResult.counters.refused
      ? [`- ${scanResult.counters.refused} path(s) lead outside their project or into a folder that is never read. Not read. Names withheld.`]
      : []),
    '',
    '## MCP servers named by projects',
    '',
    'Not snapshotted. Config files can hold tokens.',
    '',
    ...Object.entries(scanResult.mcp).map(([project, names]) => `- ${project}: ${names.join(', ')}`),
  ];
  for (const family of families) {
    lines.push('', `## ${family.name}`, '', '| Id | Lines | Description |', '|---|---:|---|');
    for (const p of family.pieces) lines.push(`| \`${p.id}\` | ${p.lines} | ${p.description.replace(/\|/g, '/').slice(0, 120)} |`);
  }
  return lines.join('\n') + '\n';
}

function renderInventory(families, scanResult) {
  return json({
    families: families.map((family) => ({
      name: family.name,
      projects: [...family.sources].sort(),
      pieces: family.pieces.map((p) => ({
        id: p.id, kind: p.kind, name: p.name, path: p.key, sha: p.sha, lines: p.lines,
        takenFrom: p.source, copies: p.copies, variants: p.variants, description: p.description,
      })),
    })),
    skipped: scanResult.skipped,
    excludedProjects: scanResult.excludedProjects,
    restrictedCount: scanResult.restrictedCount,
    mcp: scanResult.mcp,
  });
}

// tools/harvest/.data/crossref/<plugin>.json:
//   { "pieces": { "<path in plugin>": ["<source id>", ...] }, "left_out": [{ "id": "...", "reason": "..." }] }
export function loadCrossref(repoRoot) {
  const dir = path.join(repoRoot, DATA_DIR, 'crossref');
  const out = { pieces: [], leftOut: [] };
  if (!isDir(dir)) return out;
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const plugin = file.slice(0, -'.json'.length);
    const data = readJson(path.join(dir, file), {});
    for (const [piece, sources] of Object.entries(data.pieces ?? {})) out.pieces.push({ plugin, piece, sources });
    for (const item of data.left_out ?? []) out.leftOut.push({ plugin, id: item.id, reason: item.reason });
  }
  return out;
}

// Sort every source into mapped, left out or unmapped, and flag the ones that changed since they
// were accounted for. `accepted` is { "<source id>": "<sha when it was last accounted for>" }.
export function crossReference(families, crossref, accepted = {}) {
  const sources = families.flatMap((f) => f.pieces.map((p) => ({ id: p.id, sha: p.sha })));
  // An id may hold `*` (any run of characters) to cover many files with one entry.
  const matcher = (id) => (id.includes('*') ? globToRegex(id) : null);
  const usedEntries = [];
  for (const { plugin, piece, sources: ids } of crossref.pieces) {
    for (const id of ids) usedEntries.push({ id, re: matcher(id), where: `${plugin}/${piece}` });
  }
  const reasonEntries = crossref.leftOut.map((item) => ({ id: item.id, re: matcher(item.id), reason: item.reason }));
  const hits = (entry, id) => (entry.re ? entry.re.test(id) : entry.id === id);
  const usedBy = (id) => usedEntries.filter((e) => hits(e, id)).map((e) => e.where);
  const reasonFor = (id) => reasonEntries.find((e) => hits(e, id))?.reason;
  const known = sources.map((s) => s.id);
  const accounted = (s) => usedBy(s.id).length > 0 || reasonFor(s.id) !== undefined;
  const allIds = [...usedEntries, ...reasonEntries];
  return {
    total: sources.length,
    mapped: sources.filter((s) => usedBy(s.id).length).map((s) => ({ ...s, usedBy: usedBy(s.id) })),
    leftOut: sources.filter((s) => !usedBy(s.id).length && reasonFor(s.id) !== undefined).map((s) => ({ ...s, reason: reasonFor(s.id) })),
    unmapped: sources.filter((s) => !accounted(s)),
    changed: sources.filter((s) => accounted(s) && accepted[s.id] && accepted[s.id] !== s.sha),
    notScanned: [...new Set(allIds.filter((e) => !known.some((id) => hits(e, id))).map((e) => e.id))].sort(),
  };
}

// One row per family: how many of its sources a plugin piece now carries.
export function coverageRows(report) {
  const rows = new Map();
  const add = (list, key) => {
    for (const s of list) {
      const family = s.id.split(':')[0];
      const row = rows.get(family) ?? { mapped: 0, leftOut: 0, unmapped: 0 };
      row[key] += 1;
      rows.set(family, row);
    }
  };
  add(report.mapped, 'mapped');
  add(report.leftOut, 'leftOut');
  add(report.unmapped, 'unmapped');
  return [...rows].sort(([a], [b]) => a.localeCompare(b)).map(([family, r]) => {
    const total = r.mapped + r.leftOut + r.unmapped;
    return `| ${family} | ${total} | ${r.mapped} | ${r.leftOut} | ${r.unmapped} | ${Math.round((100 * r.mapped) / total)}% |`;
  });
}

export function renderCrossref(report, crossref) {
  const lines = [
    '# Cross-reference',
    '',
    'Generated by `pnpm scan`. Private: it names source projects. Do not edit.',
    '',
    '| Sources | Mapped into a plugin | Left out | Unmapped | Changed since mapped |',
    '|---:|---:|---:|---:|---:|',
    `| ${report.total} | ${report.mapped.length} | ${report.leftOut.length} | ${report.unmapped.length} | ${report.changed.length} |`,
    '',
    '## Coverage by family',
    '',
    'Replaced: the share of a family\'s sources that a plugin piece now carries. What is left out stays in the project.',
    '',
    '| Family | Sources | Replaced | Left out | Unmapped | Replaced % |',
    '|---|---:|---:|---:|---:|---:|',
    ...coverageRows(report),
    '',
    '## Unmapped',
    '',
    'New or unassigned sources. Fold each into a plugin piece or record why it is left out.',
    '',
    ...(report.unmapped.length ? report.unmapped.map((s) => `- \`${s.id}\``) : ['None.']),
    '',
    '## Changed since mapped',
    '',
    'Read the source again, update the plugin piece if needed, then run `pnpm scan --accept`.',
    '',
    ...(report.changed.length ? report.changed.map((s) => `- \`${s.id}\``) : ['None.']),
    '',
    '## Left out',
    '',
    ...(report.leftOut.length ? report.leftOut.map((s) => `- \`${s.id}\`: ${s.reason}`) : ['None.']),
    '',
    '## Named in the cross-reference but not in the scan',
    '',
    'Sources from an excluded project, or sources that no longer exist.',
    '',
    ...(report.notScanned.length ? report.notScanned.map((id) => `- \`${id}\``) : ['None.']),
  ];
  const byPlugin = new Map();
  for (const entry of crossref.pieces) byPlugin.set(entry.plugin, [...(byPlugin.get(entry.plugin) ?? []), entry]);
  for (const [plugin, entries] of [...byPlugin].sort()) {
    lines.push('', `## ${plugin}`, '', '| Piece | Unified from |', '|---|---|');
    for (const entry of entries.sort((a, b) => a.piece.localeCompare(b.piece))) {
      lines.push(`| \`${entry.piece}\` | ${entry.sources.length ? entry.sources.map((id) => `\`${id}\``).join(', ') : 'written new'} |`);
    }
  }
  return lines.join('\n') + '\n';
}

// Scan the projects, refresh tools/harvest/.data/, and report how the sources map to the plugins.
// With accept, every accounted source is recorded at its current content.
// The cross-reference report without writing anything. Safe to run from several sessions at once.
export function checkCrossref(repoRoot) {
  const config = loadConfig(repoRoot);
  const families = plan(scan(config, repoRoot), config);
  const accepted = readJson(path.join(repoRoot, DATA_DIR, 'accepted.json'), {});
  return crossReference(families, loadCrossref(repoRoot), accepted);
}

export function runScan(repoRoot, { accept = false } = {}) {
  const config = loadConfig(repoRoot);
  const scanResult = scan(config, repoRoot);
  const families = plan(scanResult, config);
  const out = (rel, body) => {
    const full = path.join(repoRoot, DATA_DIR, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  };
  snapshot(repoRoot, families, scanResult);
  out('CATALOG.md', renderCatalog(families, scanResult));
  out('inventory.json', renderInventory(families, scanResult));

  const crossref = loadCrossref(repoRoot);
  const acceptedFile = path.join(repoRoot, DATA_DIR, 'accepted.json');
  const accepted = readJson(acceptedFile, {});
  const report = crossReference(families, crossref, accepted);
  for (const s of [...report.mapped, ...report.leftOut]) {
    if (accept || !accepted[s.id]) accepted[s.id] = s.sha;
  }
  if (accept) report.changed = [];
  out('accepted.json', json(Object.fromEntries(Object.entries(accepted).sort())));
  out('CROSSREF.md', renderCrossref(report, crossref));
  return { families, scanResult, report };
}

// Every plugin folder: plugins/<domain>/<plugin>/ with a .claude-plugin/plugin.json.
export function listPlugins(repoRoot) {
  const dir = path.join(repoRoot, 'plugins');
  const out = [];
  for (const domain of isDir(dir) ? fs.readdirSync(dir).sort() : []) {
    if (!isDir(path.join(dir, domain))) continue;
    for (const folder of fs.readdirSync(path.join(dir, domain)).sort()) {
      if (fs.existsSync(path.join(dir, domain, folder, '.claude-plugin', 'plugin.json'))) {
        out.push({ domain, folder, rel: `${domain}/${folder}` });
      }
    }
  }
  return out;
}

// Rewrite the plugin list in .claude-plugin/marketplace.json from the plugin folders.
// Each entry's category is its domain folder. Every other field in the file is kept as it is.
export function writeMarketplace(repoRoot) {
  const file = path.join(repoRoot, '.claude-plugin', 'marketplace.json');
  const current = readJson(file, { name: path.basename(repoRoot), owner: { name: 'unknown' } });
  const plugins = [];
  for (const { domain, folder, rel } of listPlugins(repoRoot)) {
    const manifest = path.join(repoRoot, 'plugins', rel, '.claude-plugin', 'plugin.json');
    const { name = folder, description, version } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    plugins.push({ name, source: `./plugins/${rel}`, ...(description && { description }), ...(version && { version }), category: domain });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, json({ ...current, plugins }));
  return plugins;
}
