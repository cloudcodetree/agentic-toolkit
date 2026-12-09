#!/usr/bin/env node
// Inventory a project's hand-made .claude/ folder: agents, skills, commands, hooks, rules, workflows,
// settings and memory files. Name a candidate plugin piece for each, from the marketplace listing.
// List every file outside .claude/ that refers to a path inside it. Reads only. Never prints a
// setting's value from env, .mcp.json or a local settings file.
// Usage: node inventory.mjs [dir] [--catalog <marketplace dir>|none] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCatalog, readCatalog } from '../../../bin/lib/detect.mjs';
import { exists, loadData, parseArgs, readJson, readText } from '../../../bin/lib/common.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HINTS = JSON.parse(fs.readFileSync(path.join(HERE, 'piece-hints.json'), 'utf8'));
const SKIP = new Set(['node_modules', '.git', '.claude', 'dist', 'build', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', 'coverage', 'out']);
const MAX_FILES = 5000;
const MAX_BYTES = 512 * 1024;
// A path into the project's .claude/, not the user-level one under the home folder.
const REF = /(?<!(?:~|HOME|HOME\}|[\w.-]+\/[\w.-]+)\/)\.claude\/[\w.@/-]*/g;

function frontmatter(text) {
  const m = (text ?? '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const out = {};
  if (!m) return out;
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) { key = kv[1]; out[key] = kv[2].replace(/^["']|["']$/g, ''); continue; }
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && key) out[key] = [out[key], item[1].replace(/^["']|["']$/g, '')].filter(Boolean).join(', ');
  }
  return out;
}

const entries = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const short = (s, n = 100) => (s && s.length > n ? `${s.slice(0, n - 3)}...` : s ?? '');

function linkNote(full) {
  try {
    if (!fs.lstatSync(full).isSymbolicLink()) return '';
    const target = fs.readlinkSync(full);
    return fs.existsSync(full) ? `symlink to ${target}` : `broken symlink to ${target}: nothing to migrate, delete the link`;
  } catch { return ''; }
}

// Piece names each catalog plugin ships, read from its folders.
function catalogPieces(catalog) {
  const out = [];
  for (const p of catalog?.plugins ?? []) {
    if (!p.source || !exists(p.source)) continue;
    const add = (kind, name) => out.push({ plugin: p.name, kind, name });
    for (const e of entries(path.join(p.source, 'agents'))) if (e.name.endsWith('.md')) add('agent', e.name.slice(0, -3));
    for (const e of entries(path.join(p.source, 'skills'))) if (e.isDirectory()) add('skill', e.name);
    for (const e of entries(path.join(p.source, 'commands'))) if (e.name.endsWith('.md')) add('command', e.name.slice(0, -3));
    for (const e of entries(path.join(p.source, 'workflows'))) if (/\.m?js$/.test(e.name)) add('workflow', e.name.replace(/\.m?js$/, ''));
  }
  return out;
}

const stem = (name) => name.toLowerCase().replace(/\.(md|sh|py|js|mjs)$/, '').replace(/-(agent|skill|command)$/, '');

// Words too common to tie two pieces together on their own.
const COMMON = new Set(['agent', 'skill', 'command', 'check', 'checker', 'review', 'reviewer', 'run', 'runner', 'build',
  'make', 'new', 'add', 'the', 'and', 'for', 'tool', 'tools', 'engineer', 'expert', 'manager', 'helper', 'lead', 'sp']);
// A rough word root, so "analysis" meets "analyze" and "pricing" meets "price".
const root = (word) => word.replace(/(ings?|ions?|ers?|ysis|yze|ize|ise|es|s)$/, '').slice(0, 6);
const words = (text) => text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !COMMON.has(w)).map(root);

function label(p, kind, note = '') {
  return `${p.plugin}:${p.name}${p.kind === kind ? '' : ` (${p.kind})`}${note}`;
}

function bySynonym(text, kind, pieces, note) {
  for (const h of HINTS.names ?? []) {
    if (!new RegExp(h.match, 'i').test(text)) continue;
    const [plugin, piece] = h.piece.split(':');
    const found = pieces.find((p) => p.plugin === plugin && p.name === piece);
    if (found) return [label(found, kind, note)];
  }
  return [];
}

// The piece whose name shares the most words with this one, if at least half of its words.
function byWords(name, kind, pieces) {
  const mine = new Set(words(name));
  let best = null;
  for (const p of pieces) {
    const theirs = words(p.name);
    if (!theirs.length) continue;
    const shared = theirs.filter((w) => mine.has(w)).length;
    const score = shared / theirs.length + (p.kind === kind ? 0.01 : 0);
    if (shared && score >= 0.5 && (!best || score > best.score)) best = { p, score };
  }
  return best ? [label(best.p, kind, ' (similar name)')] : [];
}

function matchByName(kind, name, pieces, description = '') {
  const s = stem(name);
  const same = pieces.filter((p) => stem(p.name) === s);
  const kindFirst = [...same.filter((p) => p.kind === kind), ...same.filter((p) => p.kind !== kind)];
  if (kindFirst.length) return kindFirst.map((p) => label(p, kind));
  // No piece has the same name: a known role or task synonym, then shared words, then the role
  // the description opens with ("Data Analyst. ..." for an agent named after a person).
  const synonym = bySynonym(s, kind, pieces, ' (similar role)');
  if (synonym.length) return synonym;
  const similar = byWords(s, kind, pieces);
  if (similar.length) return similar;
  const opening = (description ?? '').split(/[.:;(—–]/)[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return opening ? bySynonym(opening, kind, pieces, ' (role from description)') : [];
}

function matchHook(text, available) {
  for (const h of HINTS.hooks) {
    if (!new RegExp(h.match, 'i').test(text)) continue;
    if (!h.plugin) return { match: [], note: h.setting };
    const where = available && !available.has(h.plugin) ? ' (not in the catalog)' : '';
    return { match: [`${h.plugin}:${h.piece}${where}`], note: h.setting };
  }
  return { match: [], note: '' };
}

const INTERPRETERS = new Set(['bash', 'sh', 'zsh', 'dash', 'node', 'python', 'python3', 'ruby', 'deno', 'bun', 'tsx']);
const SCRIPT_NAME = /^[\w$./~{}-]+\.(sh|bash|zsh|mjs|cjs|js|ts|py|rb)$/;

// A local settings file may hold secrets in a hook. Keep the program or script name only:
// no arguments, no VAR=value prefixes, no query strings, no credentials in a URL.
export function redactHook(value) {
  const text = String(value ?? '').trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    try { return new URL(text).origin; } catch { return '(url)'; }
  }
  const words = text.split(/\s+/).map((w) => w.replace(/^["']|["']$/g, ''));
  let i = 0;
  if (words[i] === 'env') i += 1;
  while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]) || (words[i - 1] === 'env' && words[i].startsWith('-')))) i += 1;
  const program = path.basename(words[i] ?? '');
  if (!program || /[=?]/.test(program)) return '(command)';
  if (INTERPRETERS.has(program) && SCRIPT_NAME.test(words[i + 1] ?? '')) return path.basename(words[i + 1]);
  return program;
}

function hookEntries(settings, file) {
  const out = [];
  const local = /\.local\.json$/.test(file);
  for (const [event, groups] of Object.entries(settings?.hooks ?? {})) {
    for (const group of groups ?? []) {
      for (const h of group.hooks ?? []) {
        const raw = h.command ?? h.url ?? h.type ?? '';
        out.push({ event, matcher: group.matcher ?? '', command: local && (h.command ?? h.url) ? redactHook(raw) : raw, raw, file });
      }
    }
  }
  return out;
}

export function inventory(root, { catalog: catalogArg } = {}) {
  root = path.resolve(root);
  const claude = path.join(root, '.claude');
  const data = loadData('catalog.json');
  const catalog = readCatalog(findCatalog(catalogArg, data.marketplace));
  const pieces = catalogPieces(catalog);
  const available = catalog ? new Set(catalog.plugins.map((p) => p.name)) : null;
  const items = [];
  const rel = (full) => path.relative(root, full);

  for (const e of entries(path.join(claude, 'agents'))) {
    if (!e.name.endsWith('.md') || /^readme\.md$/i.test(e.name)) continue;
    const full = path.join(claude, 'agents', e.name);
    const fm = frontmatter(readText(full));
    const name = fm.name || e.name.slice(0, -3);
    items.push({ kind: 'agent', name, where: rel(full), detail: short(fm.description), match: matchByName('agent', name, pieces, fm.description), note: linkNote(full) });
  }
  for (const e of entries(path.join(claude, 'skills'))) {
    const full = path.join(claude, 'skills', e.name);
    if (!exists(path.join(full, 'SKILL.md'))) continue;
    const fm = frontmatter(readText(path.join(full, 'SKILL.md')));
    const name = fm.name || e.name;
    items.push({ kind: 'skill', name, where: rel(full), detail: short(fm.description), match: matchByName('skill', name, pieces, fm.description), note: linkNote(full) });
  }
  const walkCommands = (dir, prefix) => {
    for (const e of entries(dir)) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walkCommands(full, `${prefix}${e.name}:`); continue; }
      if (!e.name.endsWith('.md') || /^readme\.md$/i.test(e.name)) continue;
      const name = `${prefix}${e.name.slice(0, -3)}`;
      items.push({ kind: 'command', name, where: rel(full), detail: short(frontmatter(readText(full)).description), match: matchByName('command', e.name, pieces, frontmatter(readText(full)).description), note: linkNote(full) });
    }
  };
  walkCommands(path.join(claude, 'commands'), '');
  for (const e of entries(path.join(claude, 'workflows'))) {
    const full = path.join(claude, 'workflows', e.name);
    if (!e.isFile()) continue;
    items.push({ kind: 'workflow', name: e.name.replace(/\.m?js$/, ''), where: rel(full), detail: '', match: matchByName('workflow', e.name, pieces), note: '' });
  }
  for (const e of entries(path.join(claude, 'rules'))) {
    if (!e.name.endsWith('.md') || /^readme\.md$/i.test(e.name)) continue;
    const full = path.join(claude, 'rules', e.name);
    const paths = frontmatter(readText(full)).paths;
    items.push({ kind: 'rule', name: e.name.slice(0, -3), where: rel(full), detail: paths ? `paths: ${paths}` : 'loads every session', match: [], note: HINTS.stays.rule });
  }

  const settingsFiles = ['settings.json', 'settings.local.json'];
  const settings = {};
  const registered = new Set();
  for (const f of settingsFiles) {
    const s = readJson(path.join(claude, f));
    if (s === undefined) continue;
    settings[f] = {
      permissions: Object.fromEntries(['allow', 'ask', 'deny'].map((k) => [k, (s.permissions?.[k] ?? []).length])),
      enabledPlugins: Object.entries(s.enabledPlugins ?? {}).map(([id, on]) => `${id}${on ? '' : ' (off)'}`),
      env: Object.keys(s.env ?? {}),
      otherKeys: Object.keys(s).filter((k) => !['permissions', 'enabledPlugins', 'env', 'hooks'].includes(k)),
    };
    for (const h of hookEntries(s, `.claude/${f}`)) {
      const script = (h.raw.match(/\.claude\/hooks\/([\w.-]+)/) ?? [])[1];
      if (script) registered.add(script);
      const { match, note } = matchHook(`${h.event} ${script ?? ''} ${h.raw}`, available);
      items.push({ kind: 'hook', name: `${h.event}${h.matcher ? ` ${h.matcher}` : ''}`, where: h.file, detail: short(h.command, 120), match, note });
    }
  }
  for (const e of entries(path.join(claude, 'hooks'))) {
    if (!e.isFile() || registered.has(e.name)) continue;
    const { match, note } = matchHook(e.name, available);
    items.push({ kind: 'hook', name: e.name, where: rel(path.join(claude, 'hooks', e.name)), detail: 'script not registered in a settings file', match, note });
  }
  const known = new Set(['agents', 'skills', 'commands', 'workflows', 'rules', 'hooks', ...settingsFiles]);
  const other = entries(claude).filter((e) => !known.has(e.name)).map((e) => `.claude/${e.name}${e.isDirectory() ? '/' : ''}`);

  const mcp = readJson(path.join(root, '.mcp.json'));
  const memory = {
    'CLAUDE.md': exists(path.join(root, 'CLAUDE.md')),
    '.claude/CLAUDE.md': exists(path.join(claude, 'CLAUDE.md')),
    'AGENTS.md': exists(path.join(root, 'AGENTS.md')),
    'CLAUDE.local.md': exists(path.join(root, 'CLAUDE.local.md')),
    '.mcp.json servers': Object.keys(mcp?.mcpServers ?? {}),
  };

  return { root, catalog: catalog?.dir ?? null, items, settings, other, memory, dependents: dependents(root) };
}

function kindOf(rel) {
  if (/^(\.git\/hooks|\.githooks|\.husky)\//.test(rel)) return 'git hook';
  if (/^(\.github\/workflows|\.circleci)\/|^\.gitlab-ci\.yml$|^azure-pipelines\.yml$/.test(rel)) return 'CI';
  if (rel === '.git/config') return 'git config';
  if (/(^|\/)(tests?|spec|__tests__)\/|\.(test|spec)\.\w+$/.test(rel)) return 'test';
  if (/^\.gitignore$|\/\.gitignore$/.test(rel)) return 'ignore file';
  if (/\.mdx?$/.test(rel)) return 'doc';
  return 'script or config';
}

// Files outside .claude/ that name a path inside it, and symlinks that point into it.
export function dependents(root) {
  const out = [];
  const claude = path.join(root, '.claude');
  let seen = 0;
  const visit = (full) => {
    const rel = path.relative(root, full);
    const text = readText(full, MAX_BYTES);
    if (text === null || text.includes('\u0000')) return;
    text.split('\n').forEach((line, i) => {
      const refs = [...new Set(line.match(REF) ?? [])];
      for (const ref of refs) out.push({ file: rel, line: i + 1, kind: kindOf(rel), ref });
    });
  };
  const walk = (dir) => {
    for (const e of entries(dir)) {
      if (seen >= MAX_FILES) return;
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        let target = '';
        try { target = path.resolve(dir, fs.readlinkSync(full)); } catch { continue; }
        if (target === claude || target.startsWith(`${claude}${path.sep}`)) out.push({ file: path.relative(root, full), line: 0, kind: 'symlink', ref: path.relative(root, target) });
        continue;
      }
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(full); continue; }
      if (e.isFile()) { seen += 1; visit(full); }
    }
  };
  walk(root);
  for (const e of entries(path.join(root, '.git', 'hooks'))) if (e.isFile() && !e.name.endsWith('.sample')) visit(path.join(root, '.git', 'hooks', e.name));
  const gitConfig = readText(path.join(root, '.git', 'config')) ?? '';
  const hooksPath = gitConfig.match(/^\s*hooksPath\s*=\s*(.+)$/m)?.[1]?.trim();
  if (hooksPath) out.push({ file: '.git/config', line: 0, kind: 'git config', ref: `core.hooksPath = ${hooksPath}` });
  if (seen >= MAX_FILES) out.push({ file: '(scan stopped)', line: 0, kind: 'note', ref: `more than ${MAX_FILES} files; search the rest by hand` });
  return out;
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function toMarkdown(inv) {
  const lines = [`# Inventory of .claude/ in ${path.basename(inv.root)}`, ''];
  lines.push(`Catalog: ${inv.catalog ?? 'none found. Pass --catalog <marketplace folder> to name candidate plugin pieces.'}`, '');
  lines.push('## Pieces', '', '| Kind | Name | Where | What it does | Candidate match | Note |', '|---|---|---|---|---|---|');
  for (const it of inv.items) lines.push(`| ${it.kind} | ${cell(it.name)} | ${cell(it.where)} | ${cell(it.detail)} | ${cell(it.match.join(', ') || (it.kind === 'rule' ? 'stays' : 'none'))} | ${cell(it.note)} |`);
  if (!inv.items.length) lines.push('| none | | | | | |');
  lines.push('', '## Settings', '');
  for (const [f, s] of Object.entries(inv.settings)) {
    lines.push(`- .claude/${f}: permissions allow ${s.permissions.allow}, ask ${s.permissions.ask}, deny ${s.permissions.deny}. ${HINTS.stays.permissions}`);
    if (s.enabledPlugins.length) lines.push(`  - enabledPlugins: ${s.enabledPlugins.join(', ')}`);
    if (s.env.length) lines.push(`  - env names (values not shown): ${s.env.join(', ')}`);
    if (s.otherKeys.length) lines.push(`  - other keys: ${s.otherKeys.join(', ')}`);
  }
  if (!Object.keys(inv.settings).length) lines.push('- no settings file');
  if (inv.other.length) lines.push(`- other entries in .claude/: ${inv.other.join(', ')}`);
  lines.push('', '## Memory files', '');
  for (const [k, v] of Object.entries(inv.memory)) lines.push(`- ${k}: ${Array.isArray(v) ? (v.join(', ') || 'none') : v ? 'present' : 'absent'}`);
  lines.push('', '## Depends on .claude/', '');
  if (!inv.dependents.length) lines.push('Nothing outside .claude/ refers to it.');
  else {
    lines.push('| File | Line | Kind | Reference |', '|---|---|---|---|');
    for (const d of inv.dependents) lines.push(`| ${cell(d.file)} | ${d.line || ''} | ${d.kind} | ${cell(d.ref)} |`);
  }
  return `${lines.join('\n')}\n`;
}

export async function main(argv) {
  const args = parseArgs(argv, ['json', 'help']);
  if (args.help) { console.log('usage: inventory.mjs [dir] [--catalog <marketplace dir>|none] [--json]'); return 0; }
  const root = path.resolve(args._[0] ?? process.cwd());
  if (!exists(path.join(root, '.claude'))) { console.error(`no .claude/ folder in ${root}`); return 3; }
  const inv = inventory(root, { catalog: args.catalog });
  process.stdout.write(args.json ? `${JSON.stringify(inv, null, 2)}\n` : toMarkdown(inv));
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(`inventory: ${error.message}`); process.exitCode = 2; });
}
