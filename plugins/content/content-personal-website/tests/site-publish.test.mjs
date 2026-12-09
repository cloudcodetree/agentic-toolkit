import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inferTags, prepare, upsert } from '../bin/lib/publish.mjs';
import { deriveExcerpt, parseFrontmatter, readTime, slugify } from '../bin/lib/common.mjs';
import { makeSite, run } from './helpers.mjs';

const draft = (front, body) => `${front ? `---\n${front}\n---\n` : ''}${body}`;

test('frontmatter is parsed and removed from the body', () => {
  const { data, body } = parseFrontmatter('\uFEFF---\ntitle: "Hi"\ntags: [a, "b"]\n---\nBody\n');
  assert.deepEqual(data, { title: 'Hi', tags: ['a', 'b'] });
  assert.equal(body, 'Body\n');
});

test('slugs, excerpts and read times', () => {
  assert.equal(slugify('  Crème brûlée & Tools: 2026! '), 'creme-brulee-and-tools-2026');
  assert.equal(deriveExcerpt('# T\n\n> quote\n\nFirst **real** [para](x).\n\nSecond'), 'First real para.');
  assert.ok(deriveExcerpt('word '.repeat(100)).endsWith('...'));
  assert.equal(readTime('w '.repeat(401)), 3);
});

test('a draft becomes an entry: title from the heading, heading dropped, tags matched', () => {
  const { entry, body } = prepare(draft('', '# Using Tools well\n\nA note on tools and the web.\n'), { config: { tags: { vocabulary: ['Tools', 'Web', 'Music'] } } });
  assert.equal(entry.id, 'using-tools-well');
  assert.equal(entry.title, 'Using Tools well');
  assert.deepEqual(entry.tags, ['Tools', 'Web']);
  assert.equal(entry.excerpt, 'A note on tools and the web.');
  assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(body, 'A note on tools and the web.\n');
});

test('options beat frontmatter, which beats derived values', () => {
  const raw = draft('title: From front\ndate: 2026-02-01\ntags: [X]\nexcerpt: Front excerpt', 'Body text.');
  assert.equal(prepare(raw).entry.title, 'From front');
  const { entry } = prepare(raw, { opts: { title: 'From flag', id: 'custom-id', tags: 'A,B', date: '2026-03-01' } });
  assert.deepEqual([entry.id, entry.title, entry.tags, entry.date, entry.excerpt], ['custom-id', 'From flag', ['A', 'B'], '2026-03-01', 'Front excerpt']);
});

test('refuses what would break the site', () => {
  assert.throws(() => prepare('No heading here.'), /no title/);
  assert.throws(() => prepare(draft('title: T\ndate: 03-01-2026\ntags: [a]', 'x')), /YYYY-MM-DD/);
  assert.throws(() => prepare(draft('title: T', 'nothing matches')), /no tags found/);
  assert.throws(() => prepare(draft('title: Gone\ntags: [a]', 'x'), { tombstones: [{ id: 'gone' }] }), /removed before/);
  assert.doesNotThrow(() => prepare(draft('title: Gone\ntags: [a]', 'x'), { tombstones: [{ id: 'gone' }], opts: { restore: true } }));
});

test('republishing keeps the date, image and tags already in the index', () => {
  const existing = [{ id: 't', title: 'T', date: '2025-05-05', tags: ['Old'], image: '/images/posts/t.jpg' }];
  const { entry } = prepare(draft('title: T', 'New body.'), { existing });
  assert.deepEqual([entry.date, entry.image, entry.tags], ['2025-05-05', '/images/posts/t.jpg', ['Old']]);
});

test('tags fall back to the ones already in use when there is no vocabulary', () => {
  assert.deepEqual(inferTags('all about Rust and c++', [], ['Rust', 'C++', 'Go']), ['Rust', 'C++']);
});

test('the index stays newest first and a new entry leads its date', () => {
  const list = [{ id: 'b', date: '2026-02-02' }, { id: 'a', date: '2026-01-01' }];
  assert.deepEqual(upsert(list, { id: 'c', date: '2026-01-15' }).map((p) => p.id), ['b', 'c', 'a']);
  assert.deepEqual(upsert(list, { id: 'd', date: '2026-02-02' }).map((p) => p.id), ['d', 'b', 'a']);
  assert.deepEqual(upsert(list, { id: 'a', date: '2026-03-03' }).map((p) => p.id), ['a', 'b']);
});

test('publishing in a starter site updates the index, the feed and the search index', () => {
  const { root, cleanup } = makeSite();
  try {
    mkdirSync(path.join(root, 'drafts'));
    writeFileSync(path.join(root, 'drafts/new.md'), draft('tags: [Web]\ndate: 2026-02-10', '# A brand new post\n\nIt says something useful about the web.\n'));
    const r = run('site-publish', ['drafts/new.md'], root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /published: a-brand-new-post -> content\/posts\/a-brand-new-post\.md/);
    assert.match(r.stdout, /checks:\s+pass/);
    const index = JSON.parse(readFileSync(path.join(root, 'content/posts/index.json'), 'utf8'));
    assert.equal(index[0].id, 'a-brand-new-post');
    assert.equal(readFileSync(path.join(root, 'content/posts/a-brand-new-post.md'), 'utf8'), 'It says something useful about the web.\n');
    const feed = readFileSync(path.join(root, 'public/feed.xml'), 'utf8');
    assert.ok(feed.indexOf('a-brand-new-post') < feed.indexOf('how-this-site-works'), 'newest item first in the feed');
    assert.match(readFileSync(path.join(root, 'public/search-index.json'), 'utf8'), /post:a-brand-new-post/);
  } finally { cleanup(); }
});

test('a failing project check rolls the publish back', () => {
  const { root, cleanup } = makeSite();
  try {
    const configFile = path.join(root, 'site.config.json');
    const config = JSON.parse(readFileSync(configFile, 'utf8'));
    config.tags.retired = { Old: 'Notes' };
    writeFileSync(configFile, JSON.stringify(config));
    const before = readFileSync(path.join(root, 'content/posts/index.json'), 'utf8');
    writeFileSync(path.join(root, 'bad.md'), draft('title: Uses a retired tag\ntags: [Old]', 'Body.'));
    const r = run('site-publish', ['bad.md'], root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /rolled back/);
    assert.match(r.stderr, /retired tag "Old"/);
    assert.equal(readFileSync(path.join(root, 'content/posts/index.json'), 'utf8'), before);
    assert.ok(!existsSync(path.join(root, 'content/posts/uses-a-retired-tag.md')));
  } finally { cleanup(); }
});

test('a dry run and an intake folder', () => {
  const { root, cleanup } = makeSite();
  try {
    mkdirSync(path.join(root, 'inbox'));
    writeFileSync(path.join(root, 'inbox/one.md'), draft('title: One\ntags: [Notes]\ndate: 2026-03-01', 'First.'));
    writeFileSync(path.join(root, 'inbox/two.md'), draft('title: Two\ntags: [Notes]\ndate: 2026-03-02', 'Second.'));
    const dry = run('site-publish', ['--intake', 'inbox', '--dry-run'], root);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /would publish: one/);
    assert.ok(!existsSync(path.join(root, 'content/posts/one.md')));
    const real = run('site-publish', ['--intake', 'inbox'], root);
    assert.equal(real.status, 0, real.stderr);
    const ids = JSON.parse(readFileSync(path.join(root, 'content/posts/index.json'), 'utf8')).map((p) => p.id);
    assert.deepEqual(ids.slice(0, 2), ['two', 'one']);
  } finally { cleanup(); }
});
