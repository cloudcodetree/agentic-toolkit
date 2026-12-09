// Edge worker in front of the static files. Static assets answer every ordinary
// request at the edge; this code runs only for the paths listed in
// run_worker_first in wrangler.jsonc, and for misses.
//
// GET /blog/feed.xml?topics=a,b  one feed merged from the per-topic feeds the build
//                                already wrote, newest first, deduplicated by guid.
// Without ?topics it returns the static file untouched.

const MAX_TOPICS = 10;
const ITEM_LIMIT = 20;
const TTL_SECONDS = 3600;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** " Web ,tools" -> { kind: 'ok', slugs: ['tools', 'web'] } */
export function parseTopics(raw) {
  if (!raw) return { kind: 'none' };
  const parts = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return { kind: 'none' };
  const slugs = [...new Set(parts)].sort();
  if (slugs.length > MAX_TOPICS || !slugs.every((s) => SLUG.test(s))) return { kind: 'invalid' };
  return { kind: 'ok', slugs };
}

const uncdata = (s) => s.replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, '$1').trim();
const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The channel title and the <item> blocks of one feed the build wrote.
 * Items are found by the literal <item> markers. The generator never writes that
 * literal inside CDATA, and the count check turns a broken assumption into an
 * error instead of a feed that silently drops posts.
 */
export function parseFeed(body) {
  const head = body.split('<item>')[0];
  const title = uncdata(head.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
  const blocks = [...body.matchAll(/<item>[\s\S]*?<\/item>/g)].map((m) => m[0]);
  const opens = (body.match(/<item>/g) || []).length;
  if (opens !== blocks.length) throw new Error(`item boundary mismatch: ${opens} markers, ${blocks.length} parsed`);
  const items = blocks.map((xml) => {
    const guid = uncdata(xml.match(/<guid[^>]*>([\s\S]*?)<\/guid>/)?.[1] || '');
    const time = Date.parse(uncdata(xml.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || ''));
    return { guid, time: Number.isNaN(time) ? 0 : time, xml };
  }).filter((i) => i.guid);
  return { title, items };
}

export function channel({ title, description, self, link, items, now = new Date() }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(link)}</link>
    <atom:link href="${escapeXml(self)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(description)}</description>
    <lastBuildDate>${now.toUTCString()}</lastBuildDate>
${items.map((i) => i.xml).join('\n')}
  </channel>
</rss>
`;
}

const json = (status, body, headers = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function handleFeed(request, env, ctx, cache = globalThis.caches?.default) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  const url = new URL(request.url);
  const topics = parseTopics(url.searchParams.get('topics'));
  if (topics.kind === 'none') return env.ASSETS.fetch(request);
  if (topics.kind === 'invalid') return json(400, { error: 'invalid topics' });

  // One cache entry per normalised selection, so a shared subscription URL costs one build.
  const self = new URL(`/blog/feed.xml?topics=${topics.slugs.join(',')}`, url).toString();
  const key = new Request(self, { method: 'GET' });
  const hit = await cache?.match(key);
  if (hit) return hit;

  const tags = [];
  const merged = new Map();
  try {
    for (const slug of topics.slugs) {
      const res = await env.ASSETS.fetch(new Request(new URL(`/blog/topic/${slug}/feed.xml`, url), { method: 'GET' }));
      if (res.status === 404) continue; // unknown topic: skip it
      if (!res.ok) return json(503, { error: 'feed unavailable' }, { 'retry-after': '60' });
      const { title, items } = parseFeed(await res.text());
      tags.push(title.split(' - ')[0] || slug);
      for (const item of items) if (!merged.has(item.guid)) merged.set(item.guid, item);
    }
  } catch (error) {
    // Log counts only: which topics a reader follows is theirs.
    console.log(JSON.stringify({ event: 'feed_error', message: String(error.message).slice(0, 200) }));
    return json(503, { error: 'feed unavailable' }, { 'retry-after': '60' });
  }
  if (!tags.length) return json(404, { error: 'no such topics' });

  const items = [...merged.values()].sort((a, b) => b.time - a.time).slice(0, ITEM_LIMIT);
  const body = channel({ title: `Posts tagged ${tags.join(' or ')}`, description: `Posts tagged ${tags.join(' or ')}.`, self, link: new URL('/blog/', url).toString(), items });
  const response = new Response(body, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': `public, max-age=${TTL_SECONDS}`,
      'x-content-type-options': 'nosniff',
    },
  });
  if (cache && ctx?.waitUntil) ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/blog/feed.xml') return handleFeed(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
