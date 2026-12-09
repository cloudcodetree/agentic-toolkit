import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { keepsContent } from '../skills/migrate-docs-to-knowledge-base/scripts/migrate.mjs';
import { MIGRATE, kbCheck, read, run, tempDir, writeTree } from './helpers.mjs';

const migrate = (cwd, args) => run(MIGRATE, args, { cwd });
const url = (n) => ['https:', '', 'vendor.example.com', `page-${n}`].join('/');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

function oldDocs() {
  const root = tempDir('kb-migrate-');
  fs.mkdirSync(path.join(root, '.git'));
  writeTree(root, {
    'src/app.txt': 'the app\n',
    'docs/README.md': [
      '# Project docs',
      '',
      'Start with [the setup guide](guide/Setup_Guide.md), then [the old roadmap](roadmap.md).',
      'Every page is listed in [the contents](index.md).',
      '',
      '## Pages',
      '',
      '- [Tutorials](lessons.md): how the in-app tutorials work',
      '- [Decisions](decisions.md)',
      '- [Vendors](research/vendors.md)',
      '',
    ].join('\n'),
    'docs/guide/Setup_Guide.md': [
      '# Setup guide',
      '',
      'Follow [step 2](#step-2). The old plan is in [the roadmap](../roadmap.md). Code: [app](../../src/app.txt).',
      '',
      '![diagram](img/diagram.png)',
      '',
      'Inline code is left alone: `[x](../roadmap.md)`.',
      '',
      '## Step 1',
      '',
      'Install.',
      '',
      '## Step 2',
      '',
      'Run.',
      '',
    ].join('\n'),
    'docs/roadmap.md': '# Roadmap\n\n> **Historical.** Replaced by the hub.\n\n- [ ] ship it\n',
    'docs/lessons.md': '# Tutorials\n\nThe app teaches each tool with a short lesson.\n',
    'docs/decisions.md': '# Decisions\n\n## 2026-03-01: Use one database\n\nWhy: fewer moving parts.\n\n## 2026-02-01: Start the project\n\nBecause it was time.\n',
    'docs/research/vendors.md': `# Vendors\n\n## Findings\n\n- Vendor one is fast. ([docs](${url(1)}))\n- Vendor two is cheap. ([docs](${url(2)}))\n- Vendor three is new. ([docs](${url(3)}))\n- Vendor one again. ([docs](${url(1)}))\n`,
    'docs/index.md': '# Contents\n\n- [Readme](README.md)\n',
    'docs/faq.md': '---\ntitle: "Questions: asked"\n# kept as written\nstatus: draft\n---\n\n# FAQ\n\nAsk.\n',
  });
  fs.mkdirSync(path.join(root, 'docs', 'guide', 'img'));
  fs.writeFileSync(path.join(root, 'docs', 'guide', 'img', 'diagram.png'), PNG);
  const when = new Date('2026-06-01T12:00:00Z');
  const touch = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) touch(full);
      else fs.utimesSync(full, when, when);
    }
  };
  touch(path.join(root, 'docs'));
  return root;
}

function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else out[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full).toString('base64');
    }
  };
  walk(dir);
  return out;
}

function plan(root, args) {
  const out = path.join(tempDir('kb-plan-'), 'plan.json');
  const got = migrate(root, ['plan', ...args, '--out', out]);
  assert.equal(got.status, 0, got.stderr);
  return { out, got, data: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

const byFrom = (data) => Object.fromEntries(data.pages.map((p) => [p.from, p]));

test('plan changes nothing and reads each page for its kind', () => {
  const root = oldDocs();
  const before = snapshot(root);
  const { got, data } = plan(root, ['docs']);
  assert.deepEqual(snapshot(root), before);
  const pages = byFrom(data);
  assert.equal(pages['docs/README.md'].kind, 'hub');
  assert.equal(pages['docs/roadmap.md'].kind, 'history');
  assert.equal(pages['docs/roadmap.md'].status, 'historical');
  assert.equal(pages['docs/lessons.md'].kind, 'topic', 'a page named lessons with no dated entries is not a lessons log');
  assert.equal(pages['docs/decisions.md'].kind, 'decisions');
  assert.equal(pages['docs/research/vendors.md'].kind, 'research');
  assert.deepEqual(pages['docs/research/vendors.md'].sources, [url(1), url(2), url(3)]);
  assert.equal(pages['docs/research/vendors.md'].confidence, 'low');
  assert.equal(pages['docs/index.md'].to, 'docs/contents.md');
  assert.equal(pages['docs/guide/Setup_Guide.md'].last_verified, '2026-06-01');
  assert.deepEqual(data.create.map((c) => c.file), ['lessons-learned.md', 'unverified.md']);
  assert.match(got.stdout, /the hub is README\.md\. Set "hub": "README\.md"/);
  assert.match(got.stdout, /the wiki is docs\. Set "wiki_dir": "docs"/);
  assert.match(got.stdout, /\| docs\/lessons\.md \| \(stays\) \| topic \| current \| 2026-06-01 \| named like a lessons log/);
});

test('apply in place keeps every line, adds front matter, hub links and hub sections, and passes kb-check', () => {
  const root = oldDocs();
  const before = Object.fromEntries(['README.md', 'guide/Setup_Guide.md', 'roadmap.md', 'lessons.md', 'decisions.md', 'research/vendors.md']
    .map((rel) => [rel, read(root, `docs/${rel}`)]));
  const { out } = plan(root, ['docs']);
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /moved {3}docs\/index\.md -> docs\/contents\.md/);
  for (const [rel, text] of Object.entries(before)) assert.equal(keepsContent(text, read(root, `docs/${rel}`)), null, rel);
  const guide = read(root, 'docs/guide/Setup_Guide.md');
  assert.match(guide, /^---\nkind: topic\nowner: maintainer\nstatus: current\nlast_verified: 2026-06-01\nsources: \[\]\n---\n\n# Setup guide\n\nBack to the \[hub\]\(\.\.\/README\.md\)\.\n\nFollow/);
  const hub = read(root, 'docs/README.md');
  assert.match(hub, /^---\nkind: hub\n/);
  assert.match(hub, /## Status\n\n\| Area \| State \| Next step \| Updated \|[\s\S]*## Open actions\n\n- \[ \] Fill the Status table[\s\S]*## Pages/);
  assert.match(hub, /Every page is listed in \[the contents\]\(contents\.md\)\./);
  assert.match(hub, /\| \[Lessons\]\(lessons-learned\.md\) \| What was learned the hard way/);
  assert.match(read(root, 'docs/lessons-learned.md'), /Back to the \[hub\]\(README\.md\)\./);
  assert.equal(read(root, 'docs/faq.md'), '---\ntitle: "Questions: asked"\n# kept as written\nstatus: draft\nkind: topic\nowner: maintainer\nlast_verified: 2026-06-01\nsources: []\n---\n\n# FAQ\n\nBack to the [hub](README.md).\n\nAsk.\n');
  assert.match(hub, /\| \[FAQ\]\(faq\.md\) \| Ask\. \|/);
  writeTree(root, { '.claude/project-knowledge-base.json': JSON.stringify({ wiki_dir: 'docs', hub: 'README.md' }) });
  const check = kbCheck(root);
  assert.equal(check.status, 0, check.stdout);
  assert.match(check.stdout, /0 errors, 0 warnings\. Clean/);
});

test('apply with --to and --rename moves pages and files and rewrites links both ways', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs', '--to', 'docs/kb', '--rename']);
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /moved {3}docs\/guide\/Setup_Guide\.md -> docs\/kb\/guide\/setup-guide\.md/);
  assert.match(got.stdout, /moved {3}docs\/guide\/img\/diagram\.png -> docs\/kb\/guide\/img\/diagram\.png/);
  assert.equal(fs.existsSync(path.join(root, 'docs/guide/Setup_Guide.md')), false);
  assert.equal(fs.existsSync(path.join(root, 'docs/guide')), false, 'emptied folders are removed');
  assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['kb']);
  assert.deepEqual(fs.readFileSync(path.join(root, 'docs/kb/guide/img/diagram.png')), PNG);
  const hub = read(root, 'docs/kb/README.md');
  assert.match(hub, /\[the setup guide\]\(guide\/setup-guide\.md\)/);
  const guide = read(root, 'docs/kb/guide/setup-guide.md');
  assert.match(guide, /\[step 2\]\(#step-2\)/);
  assert.match(guide, /\[the roadmap\]\(\.\.\/roadmap\.md\)/);
  assert.match(guide, /\[app\]\(\.\.\/\.\.\/\.\.\/src\/app\.txt\)/);
  assert.match(guide, /!\[diagram\]\(img\/diagram\.png\)/);
  assert.match(guide, /`\[x\]\(\.\.\/roadmap\.md\)`/);
  writeTree(root, { '.claude/project-knowledge-base.json': JSON.stringify({ wiki_dir: 'docs/kb', hub: 'README.md' }) });
  const check = kbCheck(root);
  assert.equal(check.status, 0, check.stdout);
});

test('apply refuses when a target exists outside the move, and changes nothing', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs', '--to', 'docs/kb']);
  writeTree(root, { 'docs/kb/roadmap.md': 'someone else\n' });
  const before = snapshot(root);
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 1);
  assert.match(got.stderr, /docs\/kb\/roadmap\.md exists and is not part of the move/);
  assert.match(got.stderr, /nothing was changed/);
  assert.deepEqual(snapshot(root), before);
});

test('apply --dry-run proves the content survives and writes nothing', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs']);
  const before = snapshot(root);
  const got = migrate(root, ['apply', out, '--dry-run']);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /^Dry run: every original line would survive\./);
  assert.deepEqual(snapshot(root), before);
});

test('keepsContent names the first original line that is missing', () => {
  const before = '# Title\n\nOne [link](a.md).\n\nTwo.\n';
  assert.equal(keepsContent(before, '---\nkind: topic\n---\n\n# Title\n\nBack.\n\nOne [link](b/a.md).\n\nTwo.\n'), null);
  assert.equal(keepsContent(before, '# Title\n\nOne [link](a.md).\n'), 'Two.');
  assert.equal(keepsContent(before, '# Title\n\nTwo.\n\nOne [link](a.md).\n'), 'Two.', 'order matters');
});

test('a plan file that is not valid stops with exit 2', () => {
  const root = oldDocs();
  writeTree(root, { 'plan.json': '{ not json' });
  assert.equal(migrate(root, ['apply', 'plan.json']).status, 2);
  assert.equal(migrate(root, ['plan', 'nowhere']).status, 2);
});

// Security review: never write through a symlink, dangling or not.
test('apply refuses a dangling symlink where a new page would be created, and changes nothing', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs']);
  const target = path.join(tempDir('kb-outside-'), 'planted.md');
  fs.symlinkSync(target, path.join(root, 'docs/lessons-learned.md'));
  const hub = read(root, 'docs/README.md');
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 1);
  assert.match(got.stderr, /symlink/);
  assert.match(got.stderr, /nothing was changed/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(read(root, 'docs/README.md'), hub);
});

test('apply refuses a dangling symlink where a moved page would land', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs', '--to', 'docs/kb']);
  const target = path.join(tempDir('kb-outside-'), 'planted.md');
  fs.mkdirSync(path.join(root, 'docs/kb'), { recursive: true });
  fs.symlinkSync(target, path.join(root, 'docs/kb/roadmap.md'));
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 1);
  assert.match(got.stderr, /symlink/);
  assert.equal(fs.existsSync(target), false);
});

test('apply refuses to rewrite a page that is a symlink and leaves the real file alone', () => {
  const root = oldDocs();
  const { out } = plan(root, ['docs']);
  const real = path.join(tempDir('kb-outside-'), 'guide.md');
  const original = fs.readFileSync(path.join(root, 'docs/guide/Setup_Guide.md'), 'utf8');
  fs.writeFileSync(real, original);
  fs.unlinkSync(path.join(root, 'docs/guide/Setup_Guide.md'));
  fs.symlinkSync(real, path.join(root, 'docs/guide/Setup_Guide.md'));
  const got = migrate(root, ['apply', out]);
  assert.equal(got.status, 1);
  assert.match(got.stderr, /symlink/);
  assert.equal(fs.readFileSync(real, 'utf8'), original);
});
