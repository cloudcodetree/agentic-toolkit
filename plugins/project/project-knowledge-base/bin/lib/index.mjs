// kb-index: write the wiki's index page from the pages' front matter. The page is generated, never edited by hand.
// The output depends only on the pages, never on today's date, so `--check` gives the same answer every day.
import fs from 'node:fs';
import path from 'node:path';
import { INDEX_MARK, datedEntries, locate, parseArgs, posix, readWiki, writeText } from './wiki.mjs';

const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ') || '-';
const link = (page) => `[${cell(page.title)}](${encodeURI(page.rel)})`;
const field = (page, key) => {
  const value = page.front.data[key];
  return Array.isArray(value) ? value.length : value;
};

const SECTIONS = [
  { kind: 'topic', heading: 'Topics', columns: ['Status', 'Owner', 'Last verified'], row: (p) => [field(p, 'status'), field(p, 'owner'), field(p, 'last_verified')] },
  { kind: 'research', heading: 'Research notes', columns: ['Confidence', 'Last verified', 'Sources'], row: (p) => [field(p, 'confidence'), field(p, 'last_verified'), `${field(p, 'sources') ?? 0}${p.front.data.attribution === 'page' ? ', page-level' : ''}`] },
  { kind: 'decisions', heading: 'Decision log', columns: ['Entries', 'Newest'], row: (p) => logRow(p) },
  { kind: 'lessons', heading: 'Lessons', columns: ['Entries', 'Newest'], row: (p) => logRow(p) },
  { kind: 'unverified', heading: 'Unverified claims', columns: ['Last verified'], row: (p) => [field(p, 'last_verified')] },
  { kind: 'history', heading: 'History', columns: ['Last verified'], row: (p) => [field(p, 'last_verified')] },
];

function logRow(page) {
  const entries = datedEntries(page.text);
  const newest = entries.map((e) => e.date).sort().at(-1);
  return [entries.length, newest ?? '-'];
}

export function buildIndex(wiki) {
  const { settings, pages } = wiki;
  const indexRel = settings.index;
  const listed = [...pages.values()].filter((p) => p.rel !== indexRel);
  const hub = listed.find((p) => p.rel === settings.hub);
  const out = [
    '---',
    'kind: index',
    '---',
    '',
    '# Index',
    '',
    `${INDEX_MARK} Do not edit it by hand. Run \`kb-index\` after adding, moving or retitling a page.`,
    '',
  ];
  if (hub) out.push(`Back to the [hub](${encodeURI(hub.rel)}).`, '');
  const known = new Set(SECTIONS.map((s) => s.kind).concat('hub'));
  for (const section of SECTIONS) {
    const rows = listed.filter((p) => p.kind === section.kind);
    if (!rows.length) continue;
    out.push(`## ${section.heading}`, '', `| Page | ${section.columns.join(' | ')} |`, `|${'---|'.repeat(section.columns.length + 1)}`);
    for (const page of rows) out.push(`| ${link(page)} | ${section.row(page).map(cell).join(' | ')} |`);
    out.push('');
  }
  const loose = listed.filter((p) => p.rel !== settings.hub && !known.has(p.kind));
  if (loose.length) {
    out.push('## Pages with no kind', '', 'These pages need front matter. `kb-check` lists what is missing.', '');
    for (const page of loose) out.push(`- ${link(page)}`);
    out.push('');
  }
  return out.join('\n');
}

export function indexState(wiki) {
  const file = path.join(wiki.wikiDir, wiki.settings.index);
  const want = buildIndex(wiki);
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  return { file, want, have, current: have === want, generated: have === null || have.includes(INDEX_MARK) };
}

const USAGE = `Usage: kb-index [--dir <wiki folder>] [--check] [--stdout]
Writes the wiki's index page from the pages' front matter.
  --dir      the wiki folder (default: wiki_dir in .claude/project-knowledge-base.json, else docs/wiki)
  --check    write nothing; exit 1 when the index is missing or out of date
  --stdout   print the index instead of writing it`;

export function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  let args;
  try {
    args = parseArgs(argv, ['--check', '--stdout', '--help'], ['--dir']);
  } catch (error) {
    io.err(`kb-index: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (args.help) { io.out(`${USAGE}\n`); return 0; }
  const where = locate(args);
  for (const problem of where.problems) io.err(`kb-index: ${problem}\n`);
  if (!fs.existsSync(where.wikiDir)) {
    io.err(`kb-index: no wiki folder at ${where.wikiDir}. Set one up first, or pass --dir.\n`);
    return 2;
  }
  const wiki = readWiki(where);
  const state = indexState(wiki);
  const shown = posix(path.relative(process.cwd(), state.file)) || state.file;
  if (args.stdout) { io.out(state.want); return 0; }
  if (args.check) {
    if (state.current) { io.out(`kb-index: ${shown} is current\n`); return 0; }
    io.out(`kb-index: ${shown} is ${state.have === null ? 'missing' : 'out of date'}. Run kb-index.\n`);
    return 1;
  }
  if (!state.generated) {
    io.err(`kb-index: ${shown} exists and was not made by kb-index. Move it, or set "index" in .claude/project-knowledge-base.json to another name.\n`);
    return 2;
  }
  if (state.current) { io.out(`kb-index: ${shown} is already current\n`); return 0; }
  try { writeText(state.file, state.want); } catch (error) {
    io.err(`kb-index: ${error.message}\n`);
    return 2;
  }
  const count = [...wiki.pages.keys()].filter((rel) => rel !== wiki.settings.index).length;
  io.out(`kb-index: wrote ${shown} (${count} pages)\n`);
  return 0;
}
