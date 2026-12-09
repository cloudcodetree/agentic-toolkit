// kb-check: report what breaks the hub-and-spoke model in a wiki. Reads files only. No network.
import fs from 'node:fs';
import path from 'node:path';
import { indexState } from './index.mjs';
import {
  CONFIDENCE, KINDS, STATUSES, anchors, datedEntries, daysBetween, extractLinks, headings, isDate, isExternal,
  locate, parseArgs, parseFrontMatter, posix, proseLines, readWiki, resolveLink, today,
} from './wiki.mjs';

const NEEDS_SOURCES = new Set(['topic', 'research', 'history']);
const NO_STALENESS = new Set(['decisions', 'lessons', 'history', 'index']);
const NO_LENGTH_LIMIT = new Set(['decisions', 'lessons', 'index']);
// A list item cites when it holds a link, a URL, a footnote, or a source key in brackets that the note defines:
// a number or a short capital code, optionally followed by a locator, such as [3], [S3], [T], [D 44:01].
const CITES = /\]\(|https?:\/\/|\[\^[^\]]+\]|\[(?:\d+|[A-Z]{1,3}\d*)(?:[\s,:;][^\]]*)?\](?!\()/;
const FINDINGS = /\b(findings|evidence|claims)\b/i;
// List items under these headings are not sourced claims: summaries, the note's own inferences, method notes,
// gaps, open questions and the source list itself.
const NOT_CLAIMS = /^(summary|takeaways?|tl;?dr|inferences?|analysis|implications|recommendations?|method|how to read|gaps|open questions|questions|sources|references|see also|contents|caveats)\b/i;

export function checkWiki(wiki, { now = today() } = {}) {
  const { root, wikiDir, settings, pages } = wiki;
  const findings = [];
  const shown = (rel) => posix(path.relative(root, path.join(wikiDir, rel)));
  const add = (severity, rel, line, rule, message) => findings.push({ severity, file: shown(rel), line, rule, message });
  const hubRel = settings.hub;
  const indexRel = settings.index;
  const inbound = new Map([...pages.keys()].map((rel) => [rel, 0]));
  const anchorCache = new Map();
  const anchorsOf = (abs) => {
    if (!anchorCache.has(abs)) anchorCache.set(abs, anchors(fs.readFileSync(abs, 'utf8')));
    return anchorCache.get(abs);
  };

  if (!pages.has(hubRel)) add('error', hubRel, 1, 'hub', `no hub page. Create ${hubRel}, or set "hub" in .claude/project-knowledge-base.json`);

  for (const page of pages.values()) {
    const { rel, front, text } = page;
    if (rel === indexRel) continue;
    const meta = front.data;
    const fmLine = 1;

    if (!front.present) add('error', rel, 1, 'front-matter', 'no front matter. Add kind, owner, status and last_verified');
    else if (front.error) add('error', rel, front.lines, 'front-matter', front.error);
    if (front.present) {
      for (const key of ['kind', 'owner', 'status', 'last_verified']) {
        if (meta[key] === undefined || meta[key] === '' || (Array.isArray(meta[key]) && !meta[key].length)) add('error', rel, fmLine, 'front-matter', `missing ${key}`);
      }
      if (meta.kind && !KINDS.includes(meta.kind)) add('error', rel, fmLine, 'front-matter', `kind "${meta.kind}" is not one of ${KINDS.join(', ')}`);
      if (meta.status && !STATUSES.includes(meta.status)) add('error', rel, fmLine, 'front-matter', `status "${meta.status}" is not one of ${STATUSES.join(', ')}`);
      if (meta.last_verified !== undefined && meta.last_verified !== '' && !Array.isArray(meta.last_verified)) {
        if (!isDate(meta.last_verified)) add('error', rel, fmLine, 'front-matter', `last_verified "${meta.last_verified}" is not a YYYY-MM-DD date`);
        else if (meta.last_verified > now) add('error', rel, fmLine, 'front-matter', `last_verified ${meta.last_verified} is in the future`);
      }
      if (rel === hubRel && meta.kind && meta.kind !== 'hub') add('error', rel, fmLine, 'front-matter', `the hub's kind is "${meta.kind}", expected hub`);
      if (rel !== hubRel && meta.kind === 'hub') add('error', rel, fmLine, 'front-matter', `kind hub, but the hub is ${hubRel}`);
      if (meta.kind === 'history' && meta.status && meta.status !== 'historical') add('error', rel, fmLine, 'front-matter', 'a history page has status historical');
      if (NEEDS_SOURCES.has(meta.kind) && !('sources' in meta)) add('error', rel, fmLine, 'front-matter', 'missing sources (a list; [] when the page rests on the code itself)');
      if ('sources' in meta && !Array.isArray(meta.sources)) add('error', rel, fmLine, 'front-matter', 'sources must be a list');
      if (meta.kind === 'research') {
        if (!CONFIDENCE.includes(meta.confidence)) add('error', rel, fmLine, 'front-matter', `confidence must be one of ${CONFIDENCE.join(', ')}`);
        const sources = Array.isArray(meta.sources) ? meta.sources : [];
        if (!sources.some((s) => /^https?:\/\//.test(String(s)))) add('error', rel, fmLine, 'unsourced', 'a research note lists at least one source URL in sources');
      }
    }

    // Links: every relative target exists, and every anchor names a heading.
    let linksHub = rel === hubRel;
    for (const { line, target } of extractLinks(text)) {
      if (isExternal(target)) continue;
      const to = resolveLink(rel, target, wiki);
      if (to.rel === hubRel) linksHub = true;
      if (!fs.existsSync(to.abs)) { add('error', rel, line, 'broken-link', `${target} does not exist`); continue; }
      if (pages.has(to.rel) && to.rel !== rel && rel !== indexRel) inbound.set(to.rel, inbound.get(to.rel) + 1);
      if (to.anchor && to.abs.toLowerCase().endsWith('.md') && fs.statSync(to.abs).isFile() && !anchorsOf(to.abs).has(to.anchor)) {
        add('error', rel, line, 'broken-link', `${target}: no heading makes the anchor #${to.anchor}`);
      }
    }
    if (!linksHub) add('error', rel, 1, 'hub-link', `no link back to the hub (${posix(path.relative(path.dirname(rel), hubRel))})`);

    if (meta.status !== 'historical' && !NO_STALENESS.has(meta.kind) && isDate(meta.last_verified)) {
      const limit = meta.kind === 'research' ? settings.research_stale_after_days : settings.stale_after_days;
      const age = daysBetween(meta.last_verified, now);
      if (age > limit) add('warning', rel, fmLine, 'stale', `last verified ${meta.last_verified}, ${age} days ago (limit ${limit}). Re-check it and update last_verified`);
    }

    const lineCount = text.split('\n').length;
    if (!NO_LENGTH_LIMIT.has(meta.kind) && lineCount > settings.max_page_lines) {
      add('warning', rel, 1, 'long-page', `${lineCount} lines (limit ${settings.max_page_lines}). Split it into spokes`);
    }

    if ('attribution' in meta && !['item', 'page'].includes(meta.attribution)) add('error', rel, fmLine, 'front-matter', 'attribution must be item or page');
    if (meta.kind === 'research' && meta.attribution !== 'page') for (const item of unsourcedItems(text)) add('error', rel, item.line, 'unsourced', `claim with no source: "${item.text.slice(0, 70)}". Cite it, or move it to the unverified page`);
    if (meta.kind === 'decisions' || meta.kind === 'lessons') checkLog(page, add);
    if (rel === hubRel) checkHub(page, add);
  }

  for (const [rel, count] of inbound) {
    if (rel === hubRel || rel === indexRel || count) continue;
    add('error', rel, 1, 'orphan', 'no other page links here. Add it to the hub\'s spokes map');
  }

  const state = indexState(wiki);
  if (state.have === null) add('error', indexRel, 1, 'index', 'no index page. Run kb-index');
  else if (!state.generated) add('error', indexRel, 1, 'index', 'the index page was not made by kb-index. Move it, then run kb-index');
  else if (!state.current) add('error', indexRel, 1, 'index', 'the index is out of date. Run kb-index');

  const order = { error: 0, warning: 1 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
}

// List items in a research note that make a claim with no citation. An item is covered by its own citation, by a
// citing parent item, or by a citing lead-in line right above its list ("From [the docs](...):"). A parent item is
// covered when all of its children are.
export function unsourcedItems(text) {
  const items = [];
  const stack = [];
  const lines = proseLines(text, parseFrontMatter(text).lines);
  const headingOf = (content) => content.match(/^(#{1,6})\s+(.*)$/);
  // A note with Findings sections keeps its claims there, and only they are read. Otherwise every section is,
  // except summaries, inferences, method notes, gaps and source lists.
  const sectioned = lines.some(({ text: content }) => FINDINGS.test(headingOf(content)?.[2] ?? ''));
  let findingsLevel = null;
  let exempt = false;
  let last = null;
  let blank = false;
  let lead = false;
  for (const { line, text: content } of lines) {
    const heading = headingOf(content);
    if (heading) {
      const name = heading[2].replace(/[*_`]/g, '').trim();
      const level = heading[1].length;
      if (FINDINGS.test(name)) findingsLevel = level;
      else if (findingsLevel !== null && level <= findingsLevel) findingsLevel = null;
      exempt = sectioned ? findingsLevel === null : NOT_CLAIMS.test(name);
      stack.length = 0;
      last = null;
      lead = false;
      continue;
    }
    if (!content.trim()) { blank = true; continue; }
    const item = content.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      const indent = item[1].length;
      while (stack.length && stack.at(-1).indent >= indent) stack.pop();
      const parent = stack.at(-1) ?? null;
      const node = { line, indent, text: item[2], children: [], parent, lead: parent ? false : lead, exempt };
      if (parent) parent.children.push(node);
      items.push(node);
      stack.push(node);
      last = node;
      blank = false;
      continue;
    }
    const indent = content.match(/^\s*/)[0].length;
    if (last && (!blank || indent > last.indent) && !content.trim().startsWith('|')) last.text += ` ${content.trim()}`;
    else {
      stack.length = 0;
      last = null;
      lead = CITES.test(content);
    }
    blank = false;
  }
  const cites = (node) => CITES.test(node.text);
  const inherited = (node) => cites(node) || (node.parent ? inherited(node.parent) : node.lead);
  const covered = (node) => inherited(node) || (node.children.length > 0 && node.children.every(covered));
  return items.filter((node) => !node.exempt && !node.children.length && !covered(node));
}

function checkLog(page, add) {
  const entries = datedEntries(page.text);
  const lines = page.text.split('\n');
  entries.forEach((entry, i) => {
    if (i > 0 && entry.date > entries[i - 1].date) {
      add('error', page.rel, entry.line, 'log-order', `${entry.date} sits below ${entries[i - 1].date}. Newest entries go first`);
    }
    if (page.kind === 'decisions' && entry.form === 'heading') {
      const end = entries[i + 1]?.line ?? lines.length + 1;
      const body = lines.slice(entry.line, end - 1).join('\n');
      if (!/\b(why|because)\b/i.test(body)) add('warning', page.rel, entry.line, 'log-entry', `decision ${entry.date} does not say why`);
    }
  });
  for (const h of headings(page.text)) {
    if (h.level === 2 && /^\d/.test(h.text) && !/^\d{4}-\d{2}-\d{2}\b/.test(h.text)) {
      add('error', page.rel, h.line, 'log-entry', `entry heading "${h.text}" does not start with a YYYY-MM-DD date`);
    }
  }
}

function checkHub(page, add) {
  const list = headings(page.text).filter((h) => h.level === 2);
  const lines = page.text.split('\n');
  const want = [
    { name: 'Status', test: /^status\b/i },
    { name: 'Open actions', test: /^open actions\b/i },
    { name: 'Spokes', test: /^(spokes|map)\b/i },
  ];
  for (const { name, test } of want) {
    const at = list.findIndex((h) => test.test(h.text));
    if (at === -1) { add('error', page.rel, 1, 'hub-shape', `the hub has no "## ${name}" section`); continue; }
    if (name === 'Status') {
      const end = list[at + 1]?.line ?? lines.length + 1;
      if (!lines.slice(list[at].line, end - 1).some((l) => l.trim().startsWith('|'))) {
        add('error', page.rel, list[at].line, 'hub-shape', 'the Status section holds no table');
      }
    }
  }
}

const USAGE = `Usage: kb-check [--dir <wiki folder>] [--strict] [--json]
Reports pages with no link back to the hub, orphan pages, broken links, missing front matter,
stale pages, unsourced claims in research notes, log entries out of order and an out-of-date index.
  --dir      the wiki folder (default: wiki_dir in .claude/project-knowledge-base.json, else docs/wiki)
  --strict   warnings fail the run too
  --json     print the findings as JSON
Exit 0 when clean, 1 when there are errors (or warnings with --strict), 2 when the wiki cannot be read.`;

export function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  let args;
  try {
    args = parseArgs(argv, ['--strict', '--json', '--help'], ['--dir']);
  } catch (error) {
    io.err(`kb-check: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (args.help) { io.out(`${USAGE}\n`); return 0; }
  const where = locate(args);
  if (!fs.existsSync(where.wikiDir) || !fs.statSync(where.wikiDir).isDirectory()) {
    io.err(`kb-check: no wiki folder at ${where.wikiDir}. Set one up first, or pass --dir.\n`);
    return 2;
  }
  const wiki = readWiki(where);
  const findings = where.problems.map((message) => ({ severity: 'warning', file: '.claude/project-knowledge-base.json', line: 1, rule: 'settings', message }))
    .concat(checkWiki(wiki));
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  const pageCount = [...wiki.pages.keys()].filter((rel) => rel !== where.settings.index).length;
  if (args.json) io.out(`${JSON.stringify({ pages: pageCount, errors, warnings, findings }, null, 2)}\n`);
  else {
    for (const f of findings) io.out(`${f.severity} | ${f.file}:${f.line} | ${f.rule} | ${f.message}\n`);
    io.out(`kb-check: ${pageCount} pages, ${errors} errors, ${warnings} warnings${findings.length ? '' : '. Clean'}\n`);
  }
  return errors || (args.strict && warnings) ? 1 : 0;
}
