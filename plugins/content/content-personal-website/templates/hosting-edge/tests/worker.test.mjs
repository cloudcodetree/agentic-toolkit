// The edge worker, run in Node against a fake asset store. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseTopics, parseFeed } from '../worker/index.mjs';

const item = (guid, date) => `    <item>\n      <title><![CDATA[${guid}]]></title>\n      <guid isPermaLink="false">${guid}</guid>\n      <pubDate>${new Date(date).toUTCString()}</pubDate>\n    </item>`;
const feed = (tag, items) => `<?xml version="1.0"?><rss><channel><title>${tag} - Site</title>\n${items.join('\n')}\n</channel></rss>`;

const assets = {
  '/blog/feed.xml': 'STATIC',
  '/blog/topic/web/feed.xml': feed('Web', [item('a', '2026-01-03'), item('b', '2026-01-01')]),
  '/blog/topic/tools/feed.xml': feed('Tools', [item('a', '2026-01-03'), item('c', '2026-01-02')]),
};
const env = { ASSETS: { fetch: async (req) => { const p = new URL(req.url).pathname; return p in assets ? new Response(assets[p]) : new Response('missing', { status: 404 }); } } };
const get = (path) => worker.fetch(new Request(`https://site.test${path}`), env, { waitUntil() {} });

test('topics are normalised, deduplicated and sorted', () => {
  assert.deepEqual(parseTopics(' Web ,tools,web'), { kind: 'ok', slugs: ['tools', 'web'] });
  assert.deepEqual(parseTopics(''), { kind: 'none' });
  assert.equal(parseTopics('../etc').kind, 'invalid');
});

test('a feed with a broken item boundary is an error, not a short feed', () => {
  assert.throws(() => parseFeed('<channel><item><guid>a</guid></channel>'), /boundary/);
});

test('without topics the static feed is served untouched', async () => {
  assert.equal(await (await get('/blog/feed.xml')).text(), 'STATIC');
});

test('topics merge newest first with no duplicates', async () => {
  const res = await get('/blog/feed.xml?topics=web,tools');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /rss\+xml/);
  const guids = [...(await res.text()).matchAll(/<guid[^>]*>([^<]+)<\/guid>/g)].map((m) => m[1]);
  assert.deepEqual(guids, ['a', 'c', 'b']);
});

test('bad and unknown topics are refused plainly', async () => {
  assert.equal((await get('/blog/feed.xml?topics=bad!')).status, 400);
  assert.equal((await get('/blog/feed.xml?topics=nothing')).status, 404);
});

test('every other path goes to the static files', async () => {
  assert.equal((await get('/blog/topic/web/feed.xml')).status, 200);
  assert.equal((await get('/nope/')).status, 404);
});
