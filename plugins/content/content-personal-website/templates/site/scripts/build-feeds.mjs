#!/usr/bin/env node
// Generate the site's reader feeds, sitemap and robots.txt from content.
// Every output is rebuilt on each build and gitignored, so none is hand-kept.
//   node scripts/build-feeds.mjs
//
// Outputs under public/:
//   feed.xml, rss.xml, index.xml      newest posts (aliases share one body)
//   blog/feed.xml                     same items, for the blog section
//   blog/topic/<slug>/feed.xml        newest posts per tag
//   tutorials/feed.xml                newest public lessons
//   sitemap.xml, robots.txt
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  absoluteUrl, escapeXml, isMain, isPreview, loadConfig, markdownToHtml, paths, projectHasPage, projectRoot,
  readPostBody, readPosts, topicTags, tutorialFullTitle, visibleProjects, visibleTutorials,
} from './lib/site.mjs';

const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
const noon = (isoDate) => new Date(`${isoDate}T12:00:00Z`);
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

export function rssChannel({ title, description, self, link, items, language = 'en', now = new Date() }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(link)}</link>
    <atom:link href="${escapeXml(self)}" rel="self" type="application/rss+xml" />
    <description>${escapeXml(description)}</description>
    <language>${escapeXml(language)}</language>
    <lastBuildDate>${now.toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>
`;
}

export function postItem(config, post, body) {
  const link = absoluteUrl(config, `/blog/${post.id}/`);
  const date = post.publishedAt && !Number.isNaN(Date.parse(post.publishedAt)) ? new Date(post.publishedAt) : noon(post.date);
  const image = post.image ? (post.image.startsWith('/') ? absoluteUrl(config, post.image) : post.image) : null;
  const type = image ? MIME[image.split('.').pop().toLowerCase()] || 'image/jpeg' : null;
  const lines = [
    '    <item>',
    `      <title>${cdata(post.title)}</title>`,
    `      <link>${escapeXml(link)}</link>`,
    `      <guid isPermaLink="false">${escapeXml(post.id)}</guid>`,
    `      <pubDate>${date.toUTCString()}</pubDate>`,
  ];
  if (post.author || config.author) lines.push(`      <dc:creator>${cdata(post.author || config.author)}</dc:creator>`);
  for (const tag of post.tags || []) lines.push(`      <category>${cdata(tag)}</category>`);
  lines.push(`      <description>${cdata(post.excerpt || '')}</description>`);
  lines.push(`      <content:encoded>${cdata((image ? `<p><img src="${escapeXml(image)}" alt="" /></p>\n` : '') + markdownToHtml(body))}</content:encoded>`);
  if (image) lines.push(`      <media:content url="${escapeXml(image)}" medium="image" type="${type}" />`);
  lines.push('    </item>');
  return lines.join('\n');
}

function write(root, rel, text) {
  const file = path.join(paths(root).public, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export function buildFeeds(root = projectRoot(), { now = new Date(), env = process.env } = {}) {
  const config = loadConfig(root);
  const on = (section) => config.sections.includes(section);
  const posts = on('blog') ? readPosts(root) : [];
  const bodies = new Map(posts.map((p) => [p.id, readPostBody(p.id, root)]));
  const limit = config.feedLimit;
  const written = [];
  const emit = (rel, text) => { write(root, rel, text); written.push(rel); };

  // Topic folders are regenerated whole, so a retired tag cannot leave a stale feed behind.
  rmSync(path.join(paths(root).public, 'blog', 'topic'), { recursive: true, force: true });

  if (on('blog')) {
    const items = posts.slice(0, limit).map((p) => postItem(config, p, bodies.get(p.id)));
    const channel = (self) => rssChannel({ title: config.name, description: config.description, self, link: absoluteUrl(config, '/blog/'), items, language: config.language, now });
    for (const alias of ['feed.xml', 'rss.xml', 'index.xml']) emit(alias, channel(absoluteUrl(config, '/feed.xml')));
    emit('blog/feed.xml', channel(absoluteUrl(config, '/blog/feed.xml')));
    for (const { tag, slug } of topicTags(posts, config.tags.hidden)) {
      const tagged = posts.filter((p) => (p.tags || []).includes(tag)).slice(0, limit);
      emit(`blog/topic/${slug}/feed.xml`, rssChannel({
        title: `${tag} - ${config.name}`,
        description: `Posts tagged ${tag}.`,
        self: absoluteUrl(config, `/blog/topic/${slug}/feed.xml`),
        link: absoluteUrl(config, `/blog/topic/${slug}/`),
        items: tagged.map((p) => postItem(config, p, bodies.get(p.id))),
        language: config.language,
        now,
      }));
    }
  }

  const tutorials = on('tutorials') ? visibleTutorials(root, env) : [];
  if (on('tutorials')) {
    const newest = [...tutorials].sort((a, b) => b.date.localeCompare(a.date) || b.part - a.part).slice(0, limit);
    const items = newest.map((t) => [
      '    <item>',
      `      <title>${cdata(tutorialFullTitle(t))}</title>`,
      `      <link>${escapeXml(absoluteUrl(config, `/tutorials/${t.slug}/`))}</link>`,
      `      <guid isPermaLink="false">tutorial-${escapeXml(t.slug)}</guid>`,
      `      <pubDate>${noon(t.date).toUTCString()}</pubDate>`,
      `      <category>${cdata(t.series)}</category>`,
      ...(t.tags || []).map((tag) => `      <category>${cdata(tag)}</category>`),
      `      <description>${cdata(t.excerpt || '')}</description>`,
      '    </item>',
    ].join('\n'));
    emit('tutorials/feed.xml', rssChannel({
      title: `Tutorials - ${config.name}`, description: 'Hands-on tutorials.', self: absoluteUrl(config, '/tutorials/feed.xml'),
      link: absoluteUrl(config, '/tutorials/'), items, language: config.language, now,
    }));
  }

  const urls = [{ loc: '/', lastmod: posts[0]?.date }, { loc: '/about/' }];
  if (on('blog')) {
    urls.push({ loc: '/blog/', lastmod: posts[0]?.date });
    for (const { slug } of topicTags(posts, config.tags.hidden)) urls.push({ loc: `/blog/topic/${slug}/` });
    for (const p of posts) urls.push({ loc: `/blog/${p.id}/`, lastmod: p.date });
  }
  if (on('tutorials')) {
    urls.push({ loc: '/tutorials/' });
    for (const t of tutorials) urls.push({ loc: `/tutorials/${t.slug}/`, lastmod: t.date });
  }
  if (on('projects')) {
    urls.push({ loc: '/projects/' });
    for (const pr of visibleProjects(root, env)) if (projectHasPage(pr.slug, root)) urls.push({ loc: `/projects/${pr.slug}/` });
  }
  if (on('resume')) urls.push({ loc: '/resume/' });
  const entries = urls.map((u) => `  <url><loc>${escapeXml(absoluteUrl(config, u.loc))}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`);
  emit('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`);

  // A preview build must never be indexed, whatever host serves it.
  emit('robots.txt', isPreview(env)
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl(config, '/sitemap.xml')}\n`);

  return { written, posts: posts.length, tutorials: tutorials.length, urls: urls.length };
}

if (isMain(import.meta)) {
  const result = buildFeeds();
  console.log(`feeds ok: ${result.written.length} files, ${result.posts} posts, ${result.tutorials} lessons, ${result.urls} sitemap urls`);
}
