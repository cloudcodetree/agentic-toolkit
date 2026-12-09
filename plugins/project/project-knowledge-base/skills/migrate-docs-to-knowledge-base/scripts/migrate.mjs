#!/usr/bin/env node
// Convert an existing docs folder into the hub-and-spoke model without losing content.
//   migrate.mjs plan <docs folder> [--to <wiki folder>] [--rename] [--out <plan.json>]
//   migrate.mjs apply <plan.json>
// plan reads only. apply moves pages, rewrites links, adds front matter and hub links, creates the missing
// hub and logs, proves every original line survived, then writes. It deletes an original only after its new
// copy is written and checked.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from '../../../bin/lib/index.mjs';
import {
  INDEX_MARK, createFile, datedEntries, fillTemplate, findProjectRoot, globToRegExp, isExternal, isSymlink, loadSettings, pageTitle, parseArgs, parseFrontMatter,
  posix, projectName, proseLines, readWiki, renderFrontMatter, today, writeText,
} from '../../../bin/lib/wiki.mjs';

const TEMPLATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../templates');
const HISTORY_BANNER = /^>\s*\**\s*(historical|retired|superseded|archived|deprecated)\b/i;
const LINK = /(!?\[[^\]]*\]\(\s*)(<[^>]+>|[^)\s]+)/g;
const REF = /^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]+>|\S+)/;
const LOGS = [
  { kind: 'decisions', name: 'decisions.md', alt: 'decision-log.md', about: 'Every choice made, dated, newest first, each with why' },
  { kind: 'lessons', name: 'lessons.md', alt: 'lessons-learned.md', about: 'What was learned the hard way, and the rule or page it changed' },
  { kind: 'unverified', name: 'unverified.md', alt: 'unverified-claims.md', about: 'Claims with no source yet. Nothing here is current truth' },
];

const urlsIn = (text) => [...text.matchAll(/https?:\/\/[^\s)>\]"'`]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ''));

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) out.push(posix(path.relative(base, full)));
  }
  return out.sort();
}

function lastChanged(root, file) {
  try {
    const date = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  } catch { /* not in git */ }
  const time = fs.statSync(file).mtime;
  const pad = (n) => String(n).padStart(2, '0');
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

function topSources(text, limit = 5) {
  const counts = new Map();
  for (const url of urlsIn(text)) counts.set(url, (counts.get(url) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([url]) => url);
}

export function guessKind(rel, text, { isHub }) {
  if (isHub) return { kind: 'hub', note: null };
  const name = path.posix.basename(rel).toLowerCase();
  const start = parseFrontMatter(text).lines;
  const head = text.split('\n').slice(start, start + 12);
  if (head.some((line) => HISTORY_BANNER.test(line.trim()))) return { kind: 'history', note: 'opens with a historical banner' };
  if (/decision|adr/.test(name)) return { kind: 'decisions', note: null };
  const dated = datedEntries(text).length;
  if (/lesson|learn|retro|post-?mortem/.test(name)) {
    if (dated >= 2) return { kind: 'lessons', note: null };
    return { kind: 'topic', note: 'named like a lessons log but has no dated entries, so kept as a topic. Read it to confirm' };
  }
  const urls = new Set(urlsIn(text)).size;
  const inResearch = rel.split('/').slice(0, -1).some((part) => /^(research|notes)$/i.test(part));
  if ((inResearch && urls >= 3) || urls >= 10) return { kind: 'research', note: 'research: set confidence, and check the sources list' };
  if (/roadmap|backlog|todo|plan/.test(name)) return { kind: 'topic', note: 'open items here may belong in the hub\'s Open actions' };
  return { kind: 'topic', note: null };
}

const renamed = (rel) => {
  const dir = path.posix.dirname(rel);
  const base = path.posix.basename(rel).toLowerCase().replace(/[\s_]+/g, '-');
  return dir === '.' ? base : `${dir}/${base}`;
};

export function makePlan({ cwd = process.cwd(), source, to, rename = false }) {
  const root = findProjectRoot(cwd);
  const { settings } = loadSettings(root);
  const sourceDir = path.resolve(cwd, source);
  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) throw new Error(`no folder at ${sourceDir}`);
  const wikiDir = path.resolve(cwd, to ?? source);
  const rel = (abs) => posix(path.relative(root, abs));
  const files = walk(sourceDir);
  const ignore = settings.ignore.map(globToRegExp);
  const md = files.filter((f) => f.toLowerCase().endsWith('.md') && !ignore.some((r) => r.test(f)));
  const hubFrom = md.find((f) => f === settings.hub) ?? md.find((f) => /^readme\.md$/i.test(f)) ?? null;
  const pages = [];
  const notes = [];
  for (const file of md) {
    const abs = path.join(sourceDir, file);
    const text = fs.readFileSync(abs, 'utf8');
    const front = parseFrontMatter(text).data;
    let target = rename && file !== hubFrom ? renamed(file) : file;
    const generatedIndex = file === settings.index && text.includes(INDEX_MARK);
    if (generatedIndex) continue;
    const pageNotes = [];
    if (target === settings.index) { target = 'contents.md'; pageNotes.push(`${settings.index} is kept for the generated index, so this page moves to contents.md`); }
    const guess = guessKind(file, text, { isHub: file === hubFrom });
    if (guess.note) pageNotes.push(guess.note);
    const kind = front.kind ?? guess.kind;
    if (kind === 'decisions' || kind === 'lessons') {
      const entries = datedEntries(text);
      const breaks = entries.filter((entry, i) => i > 0 && entry.date > entries[i - 1].date);
      if (breaks.length) pageNotes.push(`${breaks.length} entries break newest-first order (first at line ${breaks[0].line}): reorder them, or move the older run to a history page`);
    }
    const page = {
      from: rel(abs),
      to: rel(path.join(wikiDir, target)),
      title: pageTitle(text, file),
      kind,
      status: front.status ?? (kind === 'history' ? 'historical' : 'current'),
      owner: front.owner ?? settings.default_owner,
      last_verified: front.last_verified ?? lastChanged(root, abs),
      notes: pageNotes,
    };
    if (['topic', 'research', 'history'].includes(kind)) page.sources = front.sources ?? (kind === 'research' ? topSources(text) : []);
    if (kind === 'research') page.confidence = front.confidence ?? 'low';
    pages.push(page);
  }
  const assets = wikiDir !== sourceDir
    ? files.filter((f) => !f.toLowerCase().endsWith('.md')).map((f) => ({ from: rel(path.join(sourceDir, f)), to: rel(path.join(wikiDir, f)) }))
    : [];
  if (assets.length || pages.some((p) => p.from !== p.to)) {
    const hidden = [];
    const look = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.name.startsWith('.')) hidden.push(rel(full));
        else if (entry.isDirectory() && entry.name !== 'node_modules') look(full);
      }
    };
    look(sourceDir);
    if (hidden.length) notes.push(`dot files and folders do not move: ${hidden.join(', ')}. Move them by hand if they belong with the pages`);
  }
  const taken = new Set(pages.map((p) => posix(path.relative(rel(wikiDir), p.to))));
  const create = [];
  if (!hubFrom) create.push({ kind: 'hub', file: settings.hub });
  else if (path.posix.basename(hubFrom) !== settings.hub) notes.push(`the hub is ${hubFrom}. Set "hub": "${hubFrom}" in .claude/project-knowledge-base.json`);
  for (const log of LOGS) {
    if (pages.some((p) => p.kind === log.kind)) continue;
    create.push({ kind: log.kind, file: taken.has(log.name) ? log.alt : log.name });
  }
  if (path.resolve(root, settings.wiki_dir) !== wikiDir) notes.push(`the wiki is ${rel(wikiDir)}. Set "wiki_dir": "${rel(wikiDir)}" in .claude/project-knowledge-base.json`);
  notes.push('last_verified is each file\'s last change date, not a check. kb-check flags the old ones as stale: re-check them');
  return {
    version: 1, root, source: rel(sourceDir), wiki: rel(wikiDir) || '.', hub: settings.hub, index: settings.index,
    owner: settings.default_owner, date: today(), pages, assets, create, notes,
  };
}

// Rewrite the relative link targets in prose. Code blocks and inline code are left as they are.
function rewriteLinks(text, map) {
  const lines = text.split('\n');
  const prose = proseLines(text);
  for (const { line, text: blanked } of prose) {
    const original = lines[line - 1];
    const edits = [];
    for (const match of blanked.matchAll(LINK)) edits.push({ at: match.index + match[1].length, length: match[2].length });
    const ref = blanked.match(REF);
    if (ref) edits.push({ at: ref[1].length, length: ref[2].length });
    let out = original;
    for (const edit of edits.sort((a, b) => b.at - a.at)) {
      const target = original.slice(edit.at, edit.at + edit.length);
      const next = map(target.replace(/^<|>$/g, ''));
      if (next !== null) out = out.slice(0, edit.at) + (target.startsWith('<') ? `<${next}>` : next.replace(/ /g, '%20')) + out.slice(edit.at + edit.length);
    }
    lines[line - 1] = out;
  }
  return lines.join('\n');
}

// Each non-blank original line, with link targets dropped, must appear in the new page, in order.
const normal = (line) => line.replace(/\]\([^)]*\)/g, ']()').replace(/^(\s{0,3}\[[^\]]+\]:\s*)\S+/, '$1').trim();
export function keepsContent(before, after) {
  const want = before.split('\n').slice(parseFrontMatter(before).lines).map(normal).filter(Boolean);
  const have = after.split('\n').map(normal);
  let at = 0;
  for (const line of want) {
    while (at < have.length && have[at] !== line) at += 1;
    if (at === have.length) return line;
    at += 1;
  }
  return null;
}

function describe(text) {
  const skip = parseFrontMatter(text).lines;
  for (const { text: line } of proseLines(text, skip)) {
    const t = line.trim();
    if (!t || /^(#|>|\||[-*+] |\d+[.)] |back to the \[hub\])/i.test(t) || /^\[.*\]\(.*\)\.?$/.test(t)) continue;
    const sentences = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_]/g, '').split(/(?<=\.)\s/);
    let sentence = sentences.shift();
    while (sentence.length < 40 && sentences.length) sentence += ` ${sentences.shift()}`;
    return (sentence.length > 110 ? `${sentence.slice(0, 107).trimEnd()}...` : sentence).replace(/\|/g, '\\|');
  }
  return '';
}

function insertAfterTitle(text, block) {
  const lines = text.split('\n');
  const start = parseFrontMatter(text).lines;
  const title = lines.findIndex((line, i) => i >= start && /^#\s/.test(line));
  const at = title === -1 ? start : title + 1;
  lines.splice(at, 0, '', block);
  if (lines[at + 2] !== undefined && lines[at + 2].trim() !== '') lines.splice(at + 2, 0, '');
  return lines.join('\n');
}

function insertBeforeFirstSection(text, block) {
  const lines = text.split('\n');
  const start = parseFrontMatter(text).lines;
  const first = lines.findIndex((line, i) => i >= start && /^##\s/.test(line));
  if (first === -1) return `${text.replace(/\n*$/, '\n\n')}${block}\n`;
  lines.splice(first, 0, block, '');
  return lines.join('\n');
}

function insertAfterSection(text, heading, block) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => heading.test(line));
  const next = lines.findIndex((line, i) => i > at && /^##\s/.test(line));
  if (next === -1) return `${text.replace(/\n*$/, '\n\n')}${block}\n`;
  lines.splice(next, 0, block, '');
  return lines.join('\n');
}

function appendToSection(text, heading, rows, header) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => heading.test(line));
  if (at === -1) return `${text.replace(/\n*$/, '\n\n')}## Spokes\n\n${header}\n${rows.join('\n')}\n`;
  let end = lines.findIndex((line, i) => i > at && /^##\s/.test(line));
  if (end === -1) end = lines.length;
  let last = -1;
  for (let i = at + 1; i < end; i += 1) if (lines[i].trim().startsWith('|')) last = i;
  if (last === -1) lines.splice(at + 1, 0, '', header, ...rows);
  else lines.splice(last + 1, 0, ...rows);
  return lines.join('\n');
}

export function applyPlan(plan, { write = true } = {}) {
  const root = plan.root;
  const abs = (rel) => path.join(root, rel);
  const wikiDir = abs(plan.wiki);
  const problems = [];
  const tos = new Set();
  const froms = new Set([...plan.pages, ...plan.assets].map((p) => p.from));
  for (const item of [...plan.pages, ...plan.assets]) {
    if (!fs.existsSync(abs(item.from))) problems.push(`${item.from} is gone`);
    if (tos.has(item.to)) problems.push(`two files would move to ${item.to}`);
    tos.add(item.to);
    if (item.to !== item.from && fs.existsSync(abs(item.to)) && !froms.has(item.to)) problems.push(`${item.to} exists and is not part of the move`);
  }
  for (const made of plan.create) if (fs.existsSync(path.join(wikiDir, made.file)) && !froms.has(posix(path.relative(root, path.join(wikiDir, made.file))))) problems.push(`${made.file} exists`);
  const indexFile = path.join(wikiDir, plan.index);
  if (fs.existsSync(indexFile) && !froms.has(posix(path.relative(root, indexFile))) && !fs.readFileSync(indexFile, 'utf8').includes(INDEX_MARK)) {
    problems.push(`${posix(path.relative(root, indexFile))} exists and was not made by kb-index`);
  }
  // Every file this run writes. A symlink there, dangling or not, would send the write somewhere else.
  const targets = [
    ...[...plan.pages, ...plan.assets].map((p) => abs(p.to)),
    ...plan.create.map((made) => path.join(wikiDir, made.file)),
    indexFile,
    path.join(wikiDir, plan.hub),
  ];
  for (const file of new Set(targets)) if (isSymlink(file)) problems.push(`${posix(path.relative(root, file))} is a symlink. Refusing to write through it. Remove the link and run again`);
  if (problems.length) return { ok: false, problems };

  const moves = new Map([...plan.pages, ...plan.assets].map((p) => [abs(p.from), abs(p.to)]));
  const hubAbs = path.join(wikiDir, plan.hub);
  const hubPage = plan.pages.find((p) => p.kind === 'hub');
  const hubTo = hubPage ? abs(hubPage.to) : hubAbs;
  const values = { owner: plan.owner, date: plan.date, hub: posix(path.relative(wikiDir, hubTo)), index: plan.index, project: projectName(root) };
  const out = new Map();

  for (const page of plan.pages) {
    const before = fs.readFileSync(abs(page.from), 'utf8');
    const fromDir = path.dirname(abs(page.from));
    const toDir = path.dirname(abs(page.to));
    let text = rewriteLinks(before, (target) => {
      if (isExternal(target) || target.startsWith('#') || target.startsWith('/')) return null;
      const hash = target.indexOf('#');
      const file = hash === -1 ? target : target.slice(0, hash);
      const anchor = hash === -1 ? '' : target.slice(hash);
      let decoded = file;
      try { decoded = decodeURIComponent(file); } catch { /* keep */ }
      const old = path.resolve(fromDir, decoded);
      const now = moves.get(old) ?? old;
      let next = posix(path.relative(toDir, now)) || path.posix.basename(now);
      if (file.endsWith('/')) next += '/';
      return next === decoded ? null : next + anchor;
    });
    // Add the missing front matter keys. Keys a page already has are left exactly as written.
    const front = parseFrontMatter(text);
    const wanted = { kind: page.kind, owner: page.owner, status: page.status, last_verified: page.last_verified };
    if (page.confidence) wanted.confidence = page.confidence;
    if (page.attribution) wanted.attribution = page.attribution;
    if (page.sources) wanted.sources = page.sources;
    const missing = Object.fromEntries(Object.entries(wanted).filter(([key]) => !(key in front.data)));
    const added = renderFrontMatter(missing).split('\n').slice(1, -1);
    if (!front.present) text = `${renderFrontMatter(missing)}\n\n${text}`;
    else if (added.length) {
      const lines = text.split('\n');
      lines.splice(front.lines - 1, 0, ...added);
      text = lines.join('\n');
    }
    const hubLink = posix(path.relative(toDir, hubTo));
    const linksHub = abs(page.to) === hubTo || readLinks(text).some((t) => path.resolve(toDir, t.split('#')[0]) === hubTo);
    if (!linksHub) text = insertAfterTitle(text, `Back to the [hub](${hubLink}).`);
    out.set(page, { before, text });
  }

  const listed = (hubText) => new Set(readLinks(hubText).map((t) => path.resolve(path.dirname(hubTo), t.split('#')[0])));
  const spokeRow = (s) => `| [${s.title.replace(/\|/g, '\\|')}](${posix(path.relative(path.dirname(hubTo), s.to))}) | ${s.about} |`;
  const created = [];
  for (const made of plan.create.filter((c) => c.kind !== 'hub')) {
    const template = fs.readFileSync(path.join(TEMPLATES, 'wiki', `${made.kind}.md`), 'utf8');
    created.push({ file: path.join(wikiDir, made.file), kind: made.kind, text: fillTemplate(template, values, made.kind) });
  }
  const spokes = [
    ...plan.pages.filter((p) => p.kind !== 'hub').map((p) => ({ to: abs(p.to), title: p.title, about: describe(out.get(p).text), history: p.kind === 'history' })),
    ...created.map((c) => ({ to: c.file, title: pageTitle(c.text, c.file), about: LOGS.find((l) => l.kind === c.kind).about, history: false })),
    { to: path.join(wikiDir, plan.index), title: 'Index', about: 'Every page with its kind, owner and last check date. Generated by `kb-index`', history: false },
  ];
  const unlisted = (hubText) => {
    const have = listed(hubText);
    return spokes.filter((s) => !have.has(s.to));
  };
  if (hubPage) {
    const entry = out.get(hubPage);
    let text = entry.text;
    if (!/^##\s+status\b/im.test(text)) text = insertBeforeFirstSection(text, `## Status\n\n| Area | State | Next step | Updated |\n|---|---|---|---|\n| Knowledge base | Migrated to the hub-and-spoke model | Fill in the areas of this project | ${plan.date} |`);
    if (!/^##\s+open actions\b/im.test(text)) text = insertAfterSection(text, /^##\s+status\b/i, `## Open actions\n\n- [ ] Fill the Status table and review the migrated pages' front matter (${plan.owner}, added ${plan.date})`);
    const rows = unlisted(text).map(spokeRow);
    if (rows.length) text = appendToSection(text, /^##\s+(spokes|map)\b/i, rows, '| Spoke | What lives there |\n|---|---|');
    entry.text = text;
  } else {
    let text = fillTemplate(fs.readFileSync(path.join(TEMPLATES, 'wiki', 'HOME.md'), 'utf8'), values, 'hub');
    text = text.replace(/\| Knowledge base \| Set up from the template \|/, '| Knowledge base | Migrated to the hub-and-spoke model |');
    // The template's spoke rows name the default log files. Rebuild them from what this wiki really holds.
    text = text.replace(/(## Spokes\n\n\| Spoke \| What lives there \|\n\|---\|---\|\n)(?:\|.*\n)*/, '$1');
    const rows = unlisted(text);
    const current = rows.filter((s) => !s.history).map(spokeRow);
    const history = rows.filter((s) => s.history).map(spokeRow);
    if (current.length) text = appendToSection(text, /^##\s+spokes\b/i, current, '| Spoke | What lives there |\n|---|---|');
    if (history.length) text = text.replace(/(## History\n[\s\S]*?\|---\|---\|)/, (head) => `${head}\n${history.join('\n')}`);
    created.push({ file: hubAbs, kind: 'hub', text });
  }

  const lost = [];
  for (const [page, { before, text }] of out) {
    const missing = keepsContent(before, text);
    if (missing !== null) lost.push(`${page.from}: "${missing.slice(0, 80)}" would be lost`);
  }
  if (lost.length) return { ok: false, problems: lost };
  if (!write) return { ok: true, pages: out, created };

  for (const asset of plan.assets) {
    fs.mkdirSync(path.dirname(abs(asset.to)), { recursive: true });
    writeText(abs(asset.to), fs.readFileSync(abs(asset.from)));
  }
  for (const [page, { text }] of out) {
    fs.mkdirSync(path.dirname(abs(page.to)), { recursive: true });
    writeText(abs(page.to), text);
  }
  for (const made of created) {
    createFile(made.file, made.text);
  }
  const removed = [];
  for (const item of [...plan.pages, ...plan.assets]) {
    if (item.from === item.to || tos.has(item.from)) continue;
    const ok = item.from.toLowerCase().endsWith('.md')
      ? keepsContent(fs.readFileSync(abs(item.from), 'utf8'), fs.readFileSync(abs(item.to), 'utf8')) === null
      : fs.readFileSync(abs(item.from)).equals(fs.readFileSync(abs(item.to)));
    if (ok) { fs.unlinkSync(abs(item.from)); removed.push(item.from); }
  }
  // Remove the folders the move left empty, up to the source folder itself.
  const sourceDir = abs(plan.source);
  for (const rel of removed) {
    let dir = path.dirname(abs(rel));
    while ((dir === sourceDir || dir.startsWith(sourceDir + path.sep)) && fs.existsSync(dir) && !fs.readdirSync(dir).length) {
      fs.rmdirSync(dir);
      dir = path.dirname(dir);
    }
  }
  const { settings } = loadSettings(root);
  const wiki = readWiki({ root, wikiDir, settings: { ...settings, hub: posix(path.relative(wikiDir, hubTo)), index: plan.index } });
  writeText(path.join(wikiDir, plan.index), buildIndex(wiki));
  return { ok: true, pages: out, created, removed };
}

function readLinks(text) {
  const out = [];
  for (const { text: line } of proseLines(text, parseFrontMatter(text).lines)) {
    for (const match of line.matchAll(LINK)) {
      const target = match[2].replace(/^<|>$/g, '');
      if (!isExternal(target) && !target.startsWith('#')) out.push(target);
    }
  }
  return out;
}

function printPlan(plan, io) {
  io.out(`Plan: ${plan.source} -> ${plan.wiki}. Nothing has been changed.\n\n`);
  io.out('| From | To | Kind | Status | Last changed | Notes |\n|---|---|---|---|---|---|\n');
  for (const p of plan.pages) io.out(`| ${p.from} | ${p.to === p.from ? '(stays)' : p.to} | ${p.kind} | ${p.status} | ${p.last_verified} | ${p.notes.join('; ')} |\n`);
  for (const a of plan.assets) io.out(`| ${a.from} | ${a.to} | file | | | |\n`);
  for (const c of plan.create) io.out(`| (new) | ${plan.wiki}/${c.file} | ${c.kind} | current | ${plan.date} | from the template |\n`);
  io.out(`| (new) | ${plan.wiki}/${plan.index} | index | | | generated by kb-index |\n\n`);
  for (const note of plan.notes) io.out(`- ${note}\n`);
}

const USAGE = `Usage: migrate.mjs plan <docs folder> [--to <wiki folder>] [--rename] [--out <plan.json>]
       migrate.mjs apply <plan.json> [--dry-run]`;

export function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  let args;
  try {
    args = parseArgs(argv, ['--rename', '--dry-run', '--help'], ['--to', '--out']);
  } catch (error) {
    io.err(`migrate: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  const [command, target] = args._;
  if (args.help || !command || !target) { io.out(`${USAGE}\n`); return args.help ? 0 : 2; }
  try {
    if (command === 'plan') {
      const plan = makePlan({ source: target, to: args.to, rename: args.rename });
      printPlan(plan, io);
      if (args.out) { writeText(path.resolve(args.out), `${JSON.stringify(plan, null, 2)}\n`); io.out(`\nPlan saved to ${args.out}. Edit kinds, targets or front matter there, then run apply.\n`); }
      return 0;
    }
    if (command === 'apply') {
      const plan = JSON.parse(fs.readFileSync(target, 'utf8'));
      const result = applyPlan(plan, { write: !args['dry-run'] });
      if (!result.ok) { for (const p of result.problems) io.err(`migrate: ${p}\n`); io.err('migrate: nothing was changed.\n'); return 1; }
      const moved = plan.pages.concat(plan.assets).filter((p) => p.from !== p.to);
      io.out(`${args['dry-run'] ? 'Dry run: every original line would survive. ' : ''}${result.pages.size} pages ${args['dry-run'] ? 'would be ' : ''}updated, ${moved.length} moved, ${result.created.length} created.\n`);
      for (const p of moved) io.out(`moved   ${p.from} -> ${p.to}\n`);
      for (const c of result.created) io.out(`created ${posix(path.relative(plan.root, c.file))}\n`);
      if (!args['dry-run']) io.out('Next: fill the hub\'s Status and Open actions, review each page\'s kind and front matter, run kb-check.\n');
      return 0;
    }
    io.err(`migrate: unknown command ${command}\n${USAGE}\n`);
    return 2;
  } catch (error) {
    io.err(`migrate: ${error.message}\n`);
    return 2;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
