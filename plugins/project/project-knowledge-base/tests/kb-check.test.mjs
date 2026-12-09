import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { BIN, cleanProject, findings, front, kbCheck, kbIndex, read, run, tempDir, writeTree } from './helpers.mjs';

const wiki = (root, rel = '') => path.join(root, 'docs', 'wiki', rel);
const put = (root, rel, text) => fs.writeFileSync(wiki(root, rel), text);
const meta = { owner: 'maintainer', status: 'current', last_verified: '2026-06-01' };
const url = ['https:', '', 'example.org', 'source'].join('/');

test('a clean wiki passes with exit 0', () => {
  const got = kbCheck(cleanProject());
  assert.equal(got.status, 0, got.stdout + got.stderr);
  assert.deepEqual(findings(got), []);
  assert.match(got.stdout, /^kb-check: 6 pages, 0 errors, 0 warnings\. Clean$/m);
});

test('every finding is one line: severity | file:line | rule | message', () => {
  const root = cleanProject();
  put(root, 'build.md', read(root, 'docs/wiki/build.md').replace('[the log](decisions.md#2026-05-02-use-one-build-command)', '[the log](gone.md)'));
  const got = kbCheck(root);
  assert.equal(got.status, 1);
  assert.deepEqual(findings(got), ['error | docs/wiki/build.md:13 | broken-link | gone.md does not exist']);
});

test('missing front matter and invalid fields are errors', () => {
  const root = cleanProject();
  put(root, 'loose.md', '# Loose\n\nBack to the [hub](HOME.md).\n');
  put(root, 'bad.md', `${front({ kind: 'page', owner: 'maintainer', status: 'done', last_verified: '2026-13-01' })}\n# Bad\n\n[hub](HOME.md)\n`);
  put(root, 'future.md', `${front({ kind: 'topic', ...meta, last_verified: '2027-01-01', sources: [] })}\n# Future\n\n[hub](HOME.md)\n`);
  put(root, 'nosources.md', `${front({ kind: 'topic', ...meta })}\n# No sources\n\n[hub](HOME.md)\n`);
  const lines = findings(kbCheck(root)).join('\n');
  assert.match(lines, /loose\.md:1 \| front-matter \| no front matter/);
  assert.match(lines, /bad\.md:1 \| front-matter \| kind "page" is not one of/);
  assert.match(lines, /bad\.md:1 \| front-matter \| status "done" is not one of/);
  assert.match(lines, /bad\.md:1 \| front-matter \| last_verified "2026-13-01" is not a YYYY-MM-DD date/);
  assert.match(lines, /future\.md:1 \| front-matter \| last_verified 2027-01-01 is in the future/);
  assert.match(lines, /nosources\.md:1 \| front-matter \| missing sources/);
});

test('a page with no link back to the hub is reported', () => {
  const root = cleanProject();
  put(root, 'build.md', read(root, 'docs/wiki/build.md').replace('Back to the [hub](HOME.md).', ''));
  assert.deepEqual(findings(kbCheck(root)), ['error | docs/wiki/build.md:1 | hub-link | no link back to the hub (HOME.md)']);
});

test('a page only the index links to is an orphan', () => {
  const root = cleanProject();
  put(root, 'extra.md', `${front({ kind: 'topic', ...meta, sources: [] })}\n# Extra\n\nBack to the [hub](HOME.md).\n`);
  kbIndex(root);
  assert.match(read(root, 'docs/wiki/index.md'), /\[Extra\]\(extra\.md\)/);
  assert.deepEqual(findings(kbCheck(root)), ['error | docs/wiki/extra.md:1 | orphan | no other page links here. Add it to the hub\'s spokes map']);
});

test('broken anchors are found, code is ignored, external links are not fetched', () => {
  const root = cleanProject();
  const text = read(root, 'docs/wiki/build.md')
    .replace('research/search.md#findings', 'research/search.md#no-such-heading')
    .replace('The build runs one command.', `The build runs one command, per [the vendor](${url}) and [this page](#how-it-works) and [a typo](#how-it-work).`);
  put(root, 'build.md', text);
  const lines = findings(kbCheck(root)).sort();
  assert.deepEqual(lines, [
    'error | docs/wiki/build.md:13 | broken-link | #how-it-work: no heading makes the anchor #how-it-work',
    'error | docs/wiki/build.md:13 | broken-link | research/search.md#no-such-heading: no heading makes the anchor #no-such-heading',
  ]);
});

test('stale pages are warnings, fail only with --strict, and research has its own limit', () => {
  const root = cleanProject();
  const later = { KB_TODAY: '2026-07-15' };
  const got = kbCheck(root, [], later);
  assert.equal(got.status, 0);
  const lines = findings(got);
  assert.deepEqual(lines, [
    'warning | docs/wiki/research/search.md:1 | stale | last verified 2026-06-01, 44 days ago (limit 30). Re-check it and update last_verified',
  ]);
  assert.equal(kbCheck(root, ['--strict'], later).status, 1);
  const muchLater = findings(kbCheck(root, [], { KB_TODAY: '2026-12-01' })).join('\n');
  assert.match(muchLater, /HOME\.md:1 \| stale/);
  assert.match(muchLater, /build\.md:1 \| stale/);
  assert.doesNotMatch(muchLater, /decisions\.md|lessons\.md/);
});

test('a historical page is never stale', () => {
  const root = cleanProject();
  put(root, 'old.md', `${front({ kind: 'history', owner: 'maintainer', status: 'historical', last_verified: '2020-01-01', sources: [] })}\n# Old plan\n\nBack to the [hub](HOME.md).\n`);
  put(root, 'HOME.md', `${read(root, 'docs/wiki/HOME.md')}\n## History\n\n| Page | What it records |\n|---|---|\n| [Old plan](old.md) | The first plan |\n`);
  kbIndex(root);
  const got = kbCheck(root);
  assert.equal(got.status, 0, got.stdout);
  assert.deepEqual(findings(got), []);
});

test('a finding with no citation is unsourced; summaries, inferences and lead-ins are not', () => {
  const root = cleanProject();
  const note = read(root, 'docs/wiki/research/search.md').replace('- The engine indexes in under a second. [1]', [
    '- The engine indexes in under a second. [1]',
    '- The engine is free for small teams.',
    '- Pricing, by plan:',
    '  - Small: free. [S2]',
    '  - Large: paid.',
    '- Limits, per [the guide](https://example.org/limits):',
    '  - Ten indexes.',
  ].join('\n'));
  put(root, 'research/search.md', note);
  const lines = findings(kbCheck(root));
  assert.deepEqual(lines.map((l) => l.split(' | ').slice(1, 3).join(' | ')), [
    'docs/wiki/research/search.md:22 | unsourced',
    'docs/wiki/research/search.md:25 | unsourced',
  ]);
  assert.match(lines[0], /"The engine is free for small teams\."/);
  assert.match(lines[1], /"Large: paid\."/);
});

test('attribution: page skips the per-item check but still needs a source URL', () => {
  const root = cleanProject();
  const text = read(root, 'docs/wiki/research/search.md').replace('confidence: medium', 'confidence: medium\nattribution: page')
    .replace('- The engine indexes in under a second. [1]', '- An uncited item.');
  put(root, 'research/search.md', text);
  kbIndex(root);
  assert.deepEqual(findings(kbCheck(root)), []);
  put(root, 'research/search.md', text.replace(/sources:\n {2}- \S+/, 'sources: []'));
  assert.match(findings(kbCheck(root)).join('\n'), /search\.md:1 \| unsourced \| a research note lists at least one source URL/);
  put(root, 'research/search.md', text.replace('attribution: page', 'attribution: whole'));
  assert.match(findings(kbCheck(root)).join('\n'), /attribution must be item or page/);
});

test('a research note needs confidence', () => {
  const root = cleanProject();
  put(root, 'research/search.md', read(root, 'docs/wiki/research/search.md').replace('confidence: medium\n', ''));
  assert.match(findings(kbCheck(root)).join('\n'), /search\.md:1 \| front-matter \| confidence must be one of high, medium, low/);
});

test('log entries must be newest first; a decision should say why', () => {
  const root = cleanProject();
  const log = read(root, 'docs/wiki/decisions.md')
    .replace('## 2026-04-01: Keep a wiki', '## 2026-05-09: Keep a wiki')
    .replace('- **Why:** knowledge was lost.\n', '')
    .concat('\n## Week 3 notes\n\n## 3 May: a dateless entry\n');
  put(root, 'decisions.md', log);
  kbIndex(root);
  const lines = findings(kbCheck(root));
  assert.deepEqual(lines.map((l) => l.split(' | ').slice(0, 3).join(' | ')), [
    'error | docs/wiki/decisions.md:17 | log-order',
    'error | docs/wiki/decisions.md:23 | log-entry',
    'warning | docs/wiki/decisions.md:17 | log-entry',
  ]);
});

test('the hub needs Status with a table, Open actions and Spokes', () => {
  const root = cleanProject();
  const hub = read(root, 'docs/wiki/HOME.md')
    .replace(/\| Area[\s\S]*?2026-06-01 \|\n/, 'All fine.\n')
    .replace('## Open actions', '## Todo');
  put(root, 'HOME.md', hub);
  const lines = findings(kbCheck(root)).join('\n');
  assert.match(lines, /HOME\.md:\d+ \| hub-shape \| the Status section holds no table/);
  assert.match(lines, /HOME\.md:1 \| hub-shape \| the hub has no "## Open actions" section/);
});

test('no hub page is an error', () => {
  const root = cleanProject();
  fs.renameSync(wiki(root, 'HOME.md'), wiki(root, 'START.md'));
  assert.match(kbCheck(root).stdout, /error \| docs\/wiki\/HOME\.md:1 \| hub \| no hub page/);
});

test('the index must exist, be generated and be current', () => {
  const root = cleanProject();
  put(root, 'build.md', read(root, 'docs/wiki/build.md').replace('# Build', '# Build and release'));
  assert.match(findings(kbCheck(root)).join('\n'), /index\.md:1 \| index \| the index is out of date\. Run kb-index/);
  kbIndex(root);
  assert.equal(kbCheck(root).status, 0);
  put(root, 'index.md', '# My own index\n');
  assert.match(findings(kbCheck(root)).join('\n'), /index \| the index page was not made by kb-index/);
  fs.unlinkSync(wiki(root, 'index.md'));
  assert.match(findings(kbCheck(root)).join('\n'), /index \| no index page\. Run kb-index/);
});

test('a long page gets a warning', () => {
  const root = cleanProject();
  put(root, 'build.md', read(root, 'docs/wiki/build.md') + '\nline'.repeat(700));
  assert.deepEqual(findings(kbCheck(root)).map((l) => l.split(' | ').slice(0, 3).join(' | ')), ['warning | docs/wiki/build.md:1 | long-page']);
});

test('settings choose the wiki folder and ignore patterns; bad values are reported and keep defaults', () => {
  const project = cleanProject({ 'raw/report.md': '# A raw subagent report, not a page\n' });
  fs.renameSync(path.join(project, 'docs', 'wiki'), path.join(project, 'kb'));
  writeTree(project, { '.claude/project-knowledge-base.json': JSON.stringify({ wiki_dir: 'kb', ignore: ['raw/**'], stale_after_days: 'often' }) });
  kbIndex(project);
  const got = kbCheck(path.join(project, 'kb', 'research'));
  assert.equal(got.status, 0, got.stdout);
  assert.deepEqual(findings(got), ['warning | .claude/project-knowledge-base.json:1 | settings | setting "stale_after_days" has the wrong type. Default 90 applies.']);
});

test('--dir points at any folder, and --json prints the findings', () => {
  const root = cleanProject();
  put(root, 'build.md', read(root, 'docs/wiki/build.md').replace('Back to the [hub](HOME.md).', ''));
  const got = kbCheck(path.join(root, 'docs'), ['--dir', 'wiki', '--json']);
  assert.equal(got.status, 1);
  const report = JSON.parse(got.stdout);
  assert.equal(report.pages, 6);
  assert.equal(report.errors, 1);
  assert.deepEqual(report.findings[0], { severity: 'error', file: 'docs/wiki/build.md', line: 1, rule: 'hub-link', message: 'no link back to the hub (HOME.md)' });
});

test('no wiki folder and a bad option exit 2', () => {
  const root = tempDir();
  assert.equal(kbCheck(root).status, 2);
  assert.match(kbCheck(root).stderr, /no wiki folder at/);
  assert.equal(kbCheck(root, ['--fast']).status, 2);
});

test('the bin scripts run from a folder with no package.json above them', () => {
  const copy = tempDir('kb-bin-');
  fs.cpSync(BIN, copy, { recursive: true });
  const root = cleanProject();
  for (const name of ['kb-check', 'kb-index']) {
    const got = run(path.join(copy, name), ['--help'], { cwd: root });
    assert.equal(got.status, 0, got.stderr);
    assert.match(got.stdout, new RegExp(`^Usage: ${name}`));
  }
  assert.equal(run(path.join(copy, 'kb-check'), [], { cwd: root }).status, 0);
});
