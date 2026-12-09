// Content and generated files. Runs without a build: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkSite } from '../scripts/check-content.mjs';
import { buildFeeds } from '../scripts/build-feeds.mjs';
import { buildSearch } from '../scripts/build-search.mjs';
import { loadConfig, projectRoot, readPosts, topicTags, visibleTutorials } from '../scripts/lib/site.mjs';

const root = projectRoot(path.dirname(new URL(import.meta.url).pathname));
const config = loadConfig(root);
const read = (rel) => readFileSync(path.join(root, 'public', rel), 'utf8');

test('content passes every check', () => {
  const { errors } = checkSite(root);
  assert.deepEqual(errors, []);
});

test('the site origin is set', () => {
  assert.match(config.origin, /^https?:\/\/[^/{}]+$/, 'set origin in site.config.json');
});

test('feeds hold the newest posts with absolute links', { skip: !config.sections.includes('blog') && 'blog is off' }, () => {
  buildFeeds(root, { env: { SITE_PREVIEW: '0' } });
  const feed = read('feed.xml');
  const [newest] = readPosts(root);
  assert.match(feed, /<rss version="2.0"/);
  assert.ok(feed.includes(`<link>${config.origin}/blog/${newest.id}/</link>`), 'newest post is in the feed');
  for (const { slug } of topicTags(readPosts(root), config.tags.hidden)) {
    assert.match(read(`blog/topic/${slug}/feed.xml`), /<rss/);
  }
});

test('the sitemap lists every public page and no draft', () => {
  buildFeeds(root, { env: { SITE_PREVIEW: '0' } });
  const sitemap = read('sitemap.xml');
  for (const p of readPosts(root)) assert.ok(sitemap.includes(`/blog/${p.id}/`), p.id);
  const shown = new Set(visibleTutorials(root, { SITE_PREVIEW: '0' }).map((t) => t.slug));
  for (const t of visibleTutorials(root, { SITE_PREVIEW: '1' })) {
    assert.equal(sitemap.includes(`/tutorials/${t.slug}/`), shown.has(t.slug), t.slug);
  }
  assert.match(read('robots.txt'), /^Sitemap: /m);
});

test('no client component reads content directly', () => {
  // A client module that imports the content library or a manifest ships every
  // entry, drafts included, to the browser. Server components pass gated data down.
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const offenders = walk(path.join(root, 'app'))
    .filter((f) => /\.(tsx?|jsx?)$/.test(f))
    .map((f) => ({ f, src: readFileSync(f, 'utf8') }))
    .filter(({ src }) => /^\s*['"]use client['"]/.test(src))
    .filter(({ src }) => /from\s+['"][^'"]*(lib\/content|scripts\/lib|content\/|manifest)/.test(src))
    .map(({ f }) => path.relative(root, f));
  assert.deepEqual(offenders, []);
});

test('the search index has no post bodies', () => {
  buildSearch(root, { SITE_PREVIEW: '0' });
  const records = JSON.parse(read('search-index.json'));
  assert.ok(records.length > 0);
  for (const r of records) assert.deepEqual(Object.keys(r).sort(), ['date', 'excerpt', 'id', 'kind', 'tags', 'title', 'url']);
});
