import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULTS, fillTemplate, parseFrontMatter } from '../bin/lib/wiki.mjs';
import { PLUGIN, SET_UP, TODAY, kbCheck, kbIndex, read, run, tempDir, writeTree } from './helpers.mjs';

const TEMPLATES = path.join(PLUGIN, 'templates');
const template = (rel) => fs.readFileSync(path.join(TEMPLATES, rel), 'utf8');
const values = { owner: 'maintainer', date: TODAY, hub: '../HOME.md', index: 'index.md', project: 'Sample', wiki_dir: 'docs/wiki' };

test('the settings template holds every setting with its default', () => {
  const settings = JSON.parse(fillTemplate(template('dot-claude/project-knowledge-base.json'), { ...values, hub: DEFAULTS.hub }));
  assert.deepEqual(settings, { ...DEFAULTS });
});

test('every page template has front matter with the fields its kind needs', () => {
  const kinds = { 'wiki/HOME.md': 'hub', 'wiki/decisions.md': 'decisions', 'wiki/lessons.md': 'lessons', 'wiki/unverified.md': 'unverified', 'pages/topic.md': 'topic', 'pages/research-note.md': 'research' };
  for (const [rel, kind] of Object.entries(kinds)) {
    const text = fillTemplate(template(rel), { ...values, title: 'A title', source: 'https://example.org' }, rel);
    const { data, error } = parseFrontMatter(text);
    assert.equal(error, null, rel);
    assert.equal(data.kind, kind, rel);
    for (const key of ['owner', 'status', 'last_verified']) assert.ok(data[key], `${rel} lacks ${key}`);
    if (['topic', 'research'].includes(kind)) assert.ok(Array.isArray(data.sources), `${rel} lacks sources`);
    if (kind === 'research') assert.equal(data.confidence, 'low');
  }
});

test('a topic and a research note made from the page templates pass kb-check', () => {
  const root = tempDir();
  assert.equal(run(SET_UP, ['--write'], { cwd: root }).status, 0);
  const source = ['https:', '', 'docs.example.org', 'limits'].join('/');
  const topic = fillTemplate(template('pages/topic.md'), { ...values, hub: 'HOME.md', title: 'Billing' });
  const note = fillTemplate(template('pages/research-note.md'), { ...values, title: 'Payment provider limits', source });
  writeTree(root, { 'docs/wiki/billing.md': topic, 'docs/wiki/research/payment-limits.md': note });
  const hub = read(root, 'docs/wiki/HOME.md').replace('| [Decision log]', '| [Billing](billing.md) | How billing works |\n| [Payment provider limits](research/payment-limits.md) | Rate limits |\n| [Decision log]');
  writeTree(root, { 'docs/wiki/HOME.md': hub });
  assert.equal(kbIndex(root).status, 0);
  const check = kbCheck(root);
  assert.equal(check.status, 0, check.stdout);
  assert.match(check.stdout, /6 pages, 0 errors, 0 warnings\. Clean/);
});

test('the CLAUDE.md section names the wiki, the hub and every skill it relies on', () => {
  const text = fillTemplate(template('claude-md-section.md'), values);
  assert.match(text, /^## Knowledge base$/m);
  for (const skill of ['record-decision', 'record-lesson', 'add-research-note', 'sync-hub']) {
    assert.ok(fs.existsSync(path.join(PLUGIN, 'skills', skill, 'SKILL.md')), skill);
    assert.match(text, new RegExp(`${skill} skill`));
  }
  assert.match(text, /`kb-index` and `kb-check`/);
});
