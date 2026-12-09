#!/usr/bin/env node
// Build the browser search index and the related-posts map. No network, no model.
//   node scripts/build-search.mjs
//
// public/search-index.json  one small record per post, lesson and project; no bodies
// public/related.json       { postId: [nearest post ids] } by TF-IDF cosine
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  isMain, loadConfig, paths, projectHasPage, projectRoot, readPostBody, readPosts, stripMarkdown,
  tutorialFullTitle, visibleProjects, visibleTutorials,
} from './lib/site.mjs';

const STOP = new Set('a an and are as at be but by for from has have i in is it its of on or that the this to was we were will with you your'.split(' '));

export function tokens(text) {
  return String(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
}

function vectorize(docs) {
  const df = new Map();
  for (const words of docs) for (const w of new Set(words)) df.set(w, (df.get(w) || 0) + 1);
  return docs.map((words) => {
    const tf = new Map();
    for (const w of words) tf.set(w, (tf.get(w) || 0) + 1);
    const v = new Map();
    let norm = 0;
    for (const [w, n] of tf) {
      const weight = (n / words.length) * Math.log(1 + docs.length / df.get(w));
      v.set(w, weight);
      norm += weight * weight;
    }
    return { v, norm: Math.sqrt(norm) };
  });
}

function cosine(a, b) {
  if (!a.norm || !b.norm) return 0;
  const [small, large] = a.v.size < b.v.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [w, x] of small.v) dot += x * (large.v.get(w) || 0);
  return dot / (a.norm * b.norm);
}

/**
 * Nearest posts by content, with a small recency nudge so a near tie favours
 * the newer post. Posts that share nothing are never paired.
 */
export function relatedPosts(posts, bodies, { k = 3, recencyWeight = 0.02 } = {}) {
  const docs = posts.map((p) => tokens([p.title, p.title, p.excerpt, (p.tags || []).join(' '), stripMarkdown(bodies.get(p.id))].join(' ')));
  const vectors = vectorize(docs);
  const times = posts.map((p) => Date.parse(`${p.date}T00:00:00Z`) || 0);
  const min = Math.min(...times);
  const span = Math.max(...times) - min;
  const out = {};
  posts.forEach((self, i) => {
    out[self.id] = posts
      .map((other, j) => ({ id: other.id, j, raw: i === j ? -1 : cosine(vectors[i], vectors[j]) }))
      .filter((x) => x.raw > 0)
      .map((x) => ({ ...x, score: x.raw + recencyWeight * (span ? (times[x.j] - min) / span : 0) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      .slice(0, k)
      .map((x) => x.id);
  });
  return out;
}

export function searchRecords(root = projectRoot(), env = process.env) {
  const config = loadConfig(root);
  const on = (s) => config.sections.includes(s);
  const records = [];
  if (on('blog')) for (const p of readPosts(root)) records.push({ id: `post:${p.id}`, kind: 'post', title: p.title, excerpt: p.excerpt, tags: p.tags || [], date: p.date, url: `/blog/${p.id}/` });
  if (on('tutorials')) for (const t of visibleTutorials(root, env)) records.push({ id: `tutorial:${t.slug}`, kind: 'tutorial', title: tutorialFullTitle(t), excerpt: t.excerpt, tags: t.tags || [], date: t.date, url: `/tutorials/${t.slug}/` });
  if (on('projects')) {
    for (const pr of visibleProjects(root, env)) {
      const url = projectHasPage(pr.slug, root) ? `/projects/${pr.slug}/` : pr.url || pr.repoUrl || '/projects/';
      records.push({ id: `project:${pr.slug}`, kind: 'project', title: pr.title, excerpt: pr.summary, tags: pr.tech || [], date: pr.date || '', url });
    }
  }
  return records;
}

export function buildSearch(root = projectRoot(), env = process.env) {
  const out = paths(root).public;
  mkdirSync(out, { recursive: true });
  const records = searchRecords(root, env);
  writeFileSync(path.join(out, 'search-index.json'), JSON.stringify(records));
  const config = loadConfig(root);
  const posts = config.sections.includes('blog') ? readPosts(root) : [];
  const related = relatedPosts(posts, new Map(posts.map((p) => [p.id, readPostBody(p.id, root)])));
  writeFileSync(path.join(out, 'related.json'), JSON.stringify(related));
  return { records: records.length, related: Object.keys(related).length };
}

if (isMain(import.meta)) {
  const r = buildSearch();
  console.log(`search ok: ${r.records} records, related posts for ${r.related}`);
}
