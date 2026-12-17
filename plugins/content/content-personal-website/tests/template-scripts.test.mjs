// The starter site's build-time scripts, run against copies of the template.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { makeSite, node, tempDir } from './helpers.mjs';
import {
  isTutorialPublic, markdownToHtml, slugForTag, topicTags, visibleTutorials,
} from '../templates/site/scripts/lib/site.mjs';
import { checkSite } from '../templates/site/scripts/check-content.mjs';
import { buildFeeds } from '../templates/site/scripts/build-feeds.mjs';
import { relatedPosts, searchRecords } from '../templates/site/scripts/build-search.mjs';
import { allows, findProblems, parseCsp, scanBuild, sourcesFor } from '../templates/site/scripts/check-csp.mjs';
import { classify, leakedDrafts, markPreview } from '../templates/site/scripts/check-build.mjs';
import { evaluateCase, runSmoke, sitemapPaths } from '../templates/site/scripts/smoke.mjs';

const json = (root, rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const save = (root, rel, data) => writeFileSync(path.join(root, rel), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
const PROD = { SITE_PREVIEW: '0' };

// --- lib/site.mjs ---------------------------------------------------------------

test('feed HTML escapes everything and keeps code blocks whole', () => {
  const html = markdownToHtml('## Title\n\nText with <script>x</script> and [a](javascript:alert(1)) and [b](https://ok.test).\n\n```js\nconst a = 1;\n\nconst b = "<b>";\n```\n\n- one\n- two');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript'));
  assert.match(html, /<a href="https:\/\/ok\.test">b<\/a>/);
  assert.match(html, /<pre><code>const a = 1;\n\nconst b = &quot;&lt;b&gt;&quot;;<\/code><\/pre>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<h2>Title<\/h2>/);
});

test('one slug rule for tags, and hidden tags get no topic', () => {
  assert.equal(slugForTag('C++'), 'c-plus-plus');
  assert.equal(slugForTag('R&D Notes'), 'r-and-d-notes');
  const topics = topicTags([{ tags: ['B', 'A', 'Meta'] }, { tags: ['B'] }], ['meta']);
  assert.deepEqual(topics.map((t) => [t.tag, t.count]), [['B', 2], ['A', 1]]);
});

test('a lesson needs both gates, and a preview shows every lesson', () => {
  assert.equal(isTutorialPublic({ series: 'S', draft: false }, ['S']), true);
  assert.equal(isTutorialPublic({ series: 'S', draft: false }, []), false);
  assert.equal(isTutorialPublic({ series: 'S', draft: true }, ['S']), false);
  assert.equal(isTutorialPublic({ series: 'S' }, ['S']), false, 'an unstated draft flag is not public');
  const { root, cleanup } = makeSite();
  try {
    assert.deepEqual(visibleTutorials(root, PROD).map((t) => [t.slug, t.total]), [['your-first-lesson', 1]]);
    assert.equal(visibleTutorials(root, { SITE_PREVIEW: '1' }).length, 2);
  } finally { cleanup(); }
});

// --- check-content ---------------------------------------------------------------

test('the starter content passes', () => {
  const { root, cleanup } = makeSite();
  try { assert.deepEqual(checkSite(root).errors, []); } finally { cleanup(); }
});

test('post index problems are each named', () => {
  const { root, cleanup } = makeSite();
  try {
    const config = json(root, 'site.config.json');
    config.tags.requireOneOf = ['Notes', 'Tutorial'];
    save(root, 'site.config.json', config);
    save(root, 'content/posts/index.json', [
      { id: 'old', title: 'Old', excerpt: 'e', date: '2026-01-01', tags: ['Notes', 'Node.js'] },
      { id: 'new', title: 'New', excerpt: 'e', date: '2026-02-01', tags: ['Node JS', 'Notes'] },
      { id: 'new', title: '', excerpt: 'e', date: '02-01-2026', tags: ['Web'] },
      { id: 'Bad_ID', title: 'x', excerpt: 'e', date: '2026-01-01', tags: ['Notes'] },
    ]);
    save(root, 'content/posts/old.md', '---\ntitle: x\n---\nBody\n');
    save(root, 'content/posts/new.md', 'Body\n');
    save(root, 'content/posts/stray.md', 'No entry\n');
    const { errors, warnings } = checkSite(root);
    const all = errors.join('\n');
    for (const want of [/old.*frontmatter/, /duplicate id/, /missing "title"/, /date must be YYYY-MM-DD/, /Bad_ID.*lowercase/, /not newest first/, /share the topic page \/blog\/topic\/node-js\//, /needs exactly one of Notes, Tutorial/]) {
      assert.match(all, want);
    }
    assert.ok(warnings.some((w) => /stray\.md has no index entry/.test(w)));
    assert.ok(warnings.some((w) => /tag "Node\.js" is not in site\.config\.json/.test(w)));
  } finally { cleanup(); }
});

test('tutorial and project problems are each named', () => {
  const { root, cleanup } = makeSite();
  try {
    const m = json(root, 'content/tutorials/manifest.json');
    m.tutorials.push({ slug: 'no-flag', series: 'Getting Started', part: 1, title: 'T', excerpt: 'e', date: '2026-01-01' });
    save(root, 'content/tutorials/manifest.json', m);
    const p = json(root, 'content/projects/manifest.json');
    p.projects.push({ slug: 'x', title: 'X', summary: 's', url: 'http://plain.test', draft: 'no' });
    save(root, 'content/projects/manifest.json', p);
    const all = checkSite(root).errors.join('\n');
    assert.match(all, /"draft" must be stated/);
    assert.match(all, /part 1 of "Getting Started" appears twice/);
    assert.match(all, /no-flag\.mdx is missing/);
    assert.match(all, /url must be an https URL/);
    assert.match(all, /draft must be true or false/);
  } finally { cleanup(); }
});

test('a section that is on but empty fails with a plain message', () => {
  const { root, cleanup } = makeSite();
  try {
    save(root, 'content/posts/index.json', []);
    assert.match(checkSite(root).errors.join('\n'), /blog: the section is on but has no posts/);
  } finally { cleanup(); }
});

// --- build-feeds ------------------------------------------------------------------

test('feeds, topic feeds, sitemap and robots come from content', () => {
  const { root, cleanup } = makeSite();
  try {
    mkdirSync(path.join(root, 'public/blog/topic/retired'), { recursive: true });
    save(root, 'public/blog/topic/retired/feed.xml', 'stale');
    const index = json(root, 'content/posts/index.json');
    index[0].title = 'Ends with ]]> on purpose';
    save(root, 'content/posts/index.json', index);
    const r = buildFeeds(root, { env: PROD, now: new Date('2026-03-01T00:00:00Z') });
    const feed = readFileSync(path.join(root, 'public/feed.xml'), 'utf8');
    assert.equal(feed, readFileSync(path.join(root, 'public/rss.xml'), 'utf8'));
    assert.match(feed, /<atom:link href="https:\/\/site\.test\/feed\.xml"/);
    assert.match(feed, /Ends with ]]]]><!\[CDATA\[> on purpose/);
    assert.ok(!existsSync(path.join(root, 'public/blog/topic/retired')), 'stale topic folder removed');
    assert.ok(r.written.includes('blog/topic/web/feed.xml'));
    const sitemap = readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8');
    assert.match(sitemap, /https:\/\/site\.test\/projects\/this-website\//);
    assert.doesNotMatch(sitemap, /projects\/side-project\//, 'no page without a write-up');
    assert.doesNotMatch(sitemap, /a-lesson-in-progress/);
    assert.match(readFileSync(path.join(root, 'public/robots.txt'), 'utf8'), /Sitemap: https:\/\/site\.test\/sitemap\.xml/);
    buildFeeds(root, { env: { SITE_PREVIEW: '1' } });
    assert.equal(readFileSync(path.join(root, 'public/robots.txt'), 'utf8'), 'User-agent: *\nDisallow: /\n');
    assert.match(readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8'), /a-lesson-in-progress/);
  } finally { cleanup(); }
});

// --- build-search -----------------------------------------------------------------

test('related posts pair similar posts and never pair strangers', () => {
  const posts = [
    { id: 'a', title: 'Static sites on the edge', excerpt: '', tags: ['Web'], date: '2026-01-01' },
    { id: 'b', title: 'Edge caching for static sites', excerpt: '', tags: ['Web'], date: '2026-01-02' },
    { id: 'c', title: 'Sourdough starter', excerpt: '', tags: ['Food'], date: '2026-01-03' },
  ];
  const bodies = new Map([['a', 'static edge cache'], ['b', 'edge static cache'], ['c', 'flour water yeast']]);
  const related = relatedPosts(posts, bodies);
  assert.deepEqual(related.a, ['b']);
  assert.deepEqual(related.c, []);
});

test('search records cover posts, public lessons and projects, without bodies', () => {
  const { root, cleanup } = makeSite();
  try {
    const records = searchRecords(root, PROD);
    assert.deepEqual([...new Set(records.map((r) => r.kind))], ['post', 'tutorial', 'project']);
    assert.ok(!records.some((r) => r.url.includes('a-lesson-in-progress')));
    assert.ok(!JSON.stringify(records).includes('Every page on this site'));
  } finally { cleanup(); }
});

// --- check-csp --------------------------------------------------------------------

const HEADERS = "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self' https://*.cdn.test; img-src 'self' https:; frame-src https://embed.test:443\n  X-Frame-Options: DENY\n";

test('CSP parsing follows the fallback chain and source matching rules', () => {
  const csp = parseCsp(HEADERS);
  assert.deepEqual(sourcesFor(csp, 'connect-src'), ["'self'"]);
  assert.equal(allows(sourcesFor(csp, 'script-src'), 'https://a.cdn.test'), true);
  assert.equal(allows(sourcesFor(csp, 'script-src'), 'https://cdn.test.evil.test'), false);
  assert.equal(allows(sourcesFor(csp, 'img-src'), 'https://any.test'), true);
  assert.equal(allows(sourcesFor(csp, 'img-src'), 'http://any.test'), false);
  assert.equal(allows(sourcesFor(csp, 'connect-src'), 'https://api.test'), false);
});

test('CSP problems: unsafe script sources, missing required origins, missing hardening', () => {
  const bad = parseCsp("/*\n  Content-Security-Policy: script-src 'self' 'unsafe-eval' https:\n");
  const { errors, warnings } = findProblems(bad, [{ origin: 'https://forms.test', directive: 'connect-src' }]);
  assert.ok(errors.some((e) => /default-src is missing/.test(e)));
  assert.ok(errors.some((e) => /unsafe-eval/.test(e)));
  assert.ok(errors.some((e) => /any origin/.test(e)));
  assert.ok(warnings.some((w) => /frame-ancestors/.test(w)));
  assert.deepEqual(findProblems(new Map()).errors, ['no Content-Security-Policy line in public/_headers']);
});

test('the build scan finds an origin a page loads that the policy blocks', () => {
  const out = tempDir();
  mkdirSync(path.join(out, 'blog'));
  writeFileSync(path.join(out, 'index.html'), '<script src="https://a.cdn.test/x.js"></script><img src="https://img.test/a.jpg">');
  writeFileSync(path.join(out, 'blog/index.html'), '<script src="https://tracker.test/t.js"></script><iframe src="https://embed.test/v"></iframe>');
  assert.deepEqual(scanBuild(out, parseCsp(HEADERS)), ['script-src https://tracker.test is blocked but loaded by blog/index.html']);
});

test('the starter policy passes its own check', () => {
  const { root, cleanup } = makeSite();
  try {
    const r = node(path.join(root, 'scripts/check-csp.mjs'), [], root);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
  } finally { cleanup(); }
});

// --- check-build ------------------------------------------------------------------

test('a build is production, preview or mixed', () => {
  const prodHtml = '<html><head><title>x</title></head></html>';
  const prevHtml = '<html><head><meta name="robots" content="noindex, nofollow"/></head><body><div data-site-preview="">x</div></body></html>';
  assert.equal(classify({ html: prodHtml, robots: 'User-agent: *\nAllow: /\n', headers: '' }), 'production');
  assert.equal(classify({ html: prevHtml, robots: 'User-agent: *\nDisallow: /\n', headers: '' }), 'preview');
  assert.equal(classify({ html: prevHtml, robots: 'User-agent: *\nAllow: /\n', headers: '' }), 'mixed');
  assert.equal(classify({ html: prodHtml, robots: 'Allow: /', headers: 'X-Robots-Tag: noindex, nofollow' }), 'mixed');
});

test('draft pages in a build are reported, and the preview header is added once', () => {
  const { root, cleanup } = makeSite();
  try {
    const out = path.join(root, 'out');
    mkdirSync(path.join(out, 'tutorials/a-lesson-in-progress'), { recursive: true });
    writeFileSync(path.join(out, 'tutorials/a-lesson-in-progress/index.html'), 'x');
    assert.deepEqual(leakedDrafts(root, out), ['/tutorials/a-lesson-in-progress/']);
    writeFileSync(path.join(out, '_headers'), '/*\n  X-Frame-Options: DENY\n');
    assert.equal(markPreview(out, root), 'added');
    assert.equal(markPreview(out, root), 'already present');
    writeFileSync(path.join(out, 'index.html'), '<html></html>');
    writeFileSync(path.join(out, 'robots.txt'), 'Allow: /\n');
    const r = node(path.join(root, 'scripts/check-build.mjs'), ['--expect', 'production'], root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the build is mixed/);
    assert.match(r.stderr, /draft page \/tutorials\/a-lesson-in-progress\/ is in the production build/);
  } finally { cleanup(); }
});

// --- smoke --------------------------------------------------------------------------

test('smoke cases check status, redirect target, type and body', () => {
  const headers = new Headers({ location: 'https://site.test/about/', 'content-type': 'text/html' });
  assert.deepEqual(evaluateCase({ status: [301, 308], location: '/about/' }, { status: 308, headers, body: '' }), []);
  assert.deepEqual(evaluateCase({ status: 200, contentType: 'json', bodyIncludes: 'x' }, { status: 404, headers, body: '' }), [
    'expected status 200, got 404', 'expected content type matching json, got "text/html"', 'body does not contain "x"',
  ]);
  assert.deepEqual(sitemapPaths('<loc>https://a.test/</loc><loc>https://a.test/b/</loc>'), ['/', '/b/']);
});

test('smoke runs a contract and a sitemap sweep against a live origin', async () => {
  let flaky = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/about') { res.writeHead(308, { location: '/about/' }); return res.end(); }
    if (url.pathname === '/sitemap.xml') { res.writeHead(200); return res.end(`<urlset><loc>http://h/</loc><loc>http://h/busy/</loc><loc>http://h/gone/</loc></urlset>`); }
    if (url.pathname === '/busy/' && flaky++ === 0) { res.writeHead(503); return res.end(); }
    if (url.pathname === '/gone/') { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html>ok</html>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const contract = [
      { path: '/', status: 200, bodyIncludes: '<html' },
      { path: '/about', status: [301, 308], location: '/about/' },
      { path: '/draft/', status: 404, preview: { status: 200 } },
    ];
    const prod = await runSmoke({ origin, contract, sweep: true, log: () => {}, retryWait: 1 });
    assert.deepEqual(prod, ['/draft/: expected status 404, got 200', '/gone/: sitemap URL returned 404']);
    const preview = await runSmoke({ origin, contract, preview: true, log: () => {} });
    assert.deepEqual(preview, []);
  } finally { server.close(); }
});
