#!/usr/bin/env node
// Validate every content source before a build: the post index and post files,
// tutorials and their release gates, projects and tombstones.
// Errors stop the build. Warnings print and let it through.
//   node scripts/check-content.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  ISO_DATE, POST_ID, SECTIONS, SLUG, isMain, isTutorialPublic, loadConfig, paths, projectRoot, readPosts,
  readProjects, readTutorialManifest, topicTags, visibleProjects, visibleTutorials,
} from './lib/site.mjs';

const REQUIRED_POST_FIELDS = ['id', 'title', 'excerpt', 'date', 'tags'];
const validDate = (s) => ISO_DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function checkPosts(root, config, errors, warnings) {
  const p = paths(root);
  if (!existsSync(p.postIndex)) {
    if (config.sections.includes('blog')) errors.push('blog: content/posts/index.json is missing');
    return [];
  }
  let posts;
  try { posts = readPosts(root); } catch (e) { errors.push(`blog: index.json is not valid JSON (${e.message})`); return []; }
  if (!Array.isArray(posts)) { errors.push('blog: index.json must be a list of posts'); return []; }

  const seen = new Set();
  const { vocabulary, requireOneOf, retired } = config.tags;
  posts.forEach((post, i) => {
    const where = `blog: entry ${i + 1} (${post?.id || '?'})`;
    if (!post || typeof post !== 'object') { errors.push(`${where}: not an object`); return; }
    for (const field of REQUIRED_POST_FIELDS) {
      if (post[field] === undefined || post[field] === null || post[field] === '') errors.push(`${where}: missing "${field}"`);
    }
    if (post.id && !POST_ID.test(post.id)) errors.push(`${where}: id must be lowercase letters, digits and hyphens, at most 96 characters`);
    if (post.id && seen.has(post.id)) errors.push(`${where}: duplicate id`);
    seen.add(post.id);
    if (post.date && !validDate(post.date)) errors.push(`${where}: date must be YYYY-MM-DD, got "${post.date}"`);
    if (post.tags !== undefined && !Array.isArray(post.tags)) errors.push(`${where}: tags must be a list`);
    if (post.readTime !== undefined && typeof post.readTime !== 'number') errors.push(`${where}: readTime must be a number`);
    if (post.image) {
      if (post.image.startsWith('/')) {
        if (!existsSync(path.join(p.public, post.image))) errors.push(`${where}: image ${post.image} is not in public/`);
      } else if (!/^https:\/\//.test(post.image)) errors.push(`${where}: image must be a site path or an https URL`);
    }
    if (post.id && POST_ID.test(post.id)) {
      const file = path.join(p.posts, `${post.id}.md`);
      if (!existsSync(file)) errors.push(`${where}: body file ${post.id}.md is missing`);
      else {
        const body = readFileSync(file, 'utf8');
        if (!body.trim()) errors.push(`${where}: body file is empty`);
        if (/^\uFEFF?---\s*\n/.test(body)) errors.push(`${where}: body starts with frontmatter, which renders as text. Metadata belongs in the index`);
      }
    }
    if (Array.isArray(post.tags)) {
      for (const tag of post.tags) {
        if (retired[tag]) errors.push(`${where}: retired tag "${tag}", use "${retired[tag]}"`);
        else if (vocabulary.length && !vocabulary.includes(tag)) warnings.push(`${where}: tag "${tag}" is not in site.config.json tags.vocabulary`);
      }
      if (requireOneOf.length) {
        const kinds = post.tags.filter((t) => requireOneOf.includes(t));
        if (kinds.length !== 1) errors.push(`${where}: needs exactly one of ${requireOneOf.join(', ')}`);
      }
    }
  });

  for (let i = 1; i < posts.length; i++) {
    if (validDate(posts[i - 1].date) && validDate(posts[i].date) && posts[i - 1].date < posts[i].date) {
      errors.push(`blog: index is not newest first at "${posts[i].id}". Publish through the script instead of editing by hand`);
      break;
    }
  }

  if (existsSync(p.posts)) {
    for (const file of readdirSync(p.posts).filter((f) => f.endsWith('.md'))) {
      if (!seen.has(file.slice(0, -3))) warnings.push(`blog: ${file} has no index entry and will not be published`);
    }
  }

  const bySlug = new Map();
  for (const { tag, slug } of topicTags(posts, config.tags.hidden)) {
    if (!slug) errors.push(`blog: tag "${tag}" has no usable characters for a topic page`);
    else if (bySlug.has(slug)) errors.push(`blog: tags "${bySlug.get(slug)}" and "${tag}" share the topic page /blog/topic/${slug}/`);
    else bySlug.set(slug, tag);
  }

  if (existsSync(p.tombstones)) {
    for (const t of readJson(p.tombstones)) {
      if (t?.id && seen.has(t.id)) errors.push(`blog: "${t.id}" is in removed.json but still in the index, so a removed post is still live`);
    }
  }

  return posts;
}

function checkTutorials(root, errors, warnings) {
  const p = paths(root);
  if (!existsSync(p.tutorialManifest)) return;
  let manifest;
  try { manifest = readTutorialManifest(root); } catch (e) { errors.push(`tutorials: manifest.json is not valid JSON (${e.message})`); return; }
  const slugs = new Set();
  const parts = new Set();
  for (const [i, t] of manifest.tutorials.entries()) {
    const where = `tutorials: entry ${i + 1} (${t?.slug || '?'})`;
    if (!t.slug || !SLUG.test(t.slug)) errors.push(`${where}: slug must be lowercase words joined by hyphens`);
    if (slugs.has(t.slug)) errors.push(`${where}: duplicate slug`);
    slugs.add(t.slug);
    for (const field of ['series', 'title', 'excerpt']) if (!t[field]) errors.push(`${where}: missing "${field}"`);
    if (!Number.isInteger(t.part) || t.part < 1) errors.push(`${where}: part must be a whole number from 1`);
    const key = `${t.series}#${t.part}`;
    if (parts.has(key)) errors.push(`${where}: part ${t.part} of "${t.series}" appears twice`);
    parts.add(key);
    if (!validDate(t.date || '')) errors.push(`${where}: date must be YYYY-MM-DD`);
    // Required on purpose: a lesson that never states its status must not go public by omission.
    if (typeof t.draft !== 'boolean') errors.push(`${where}: "draft" must be stated as true or false`);
    if (t.type && !['verified', 'anchored'].includes(t.type)) errors.push(`${where}: type must be verified or anchored`);
    const file = path.join(p.tutorials, `${t.slug}.mdx`);
    if (t.slug && !existsSync(file)) errors.push(`${where}: ${t.slug}.mdx is missing`);
    else if (t.slug && isTutorialPublic(t, manifest.releasedSeries) && /\bTODO\b/.test(readFileSync(file, 'utf8'))) {
      errors.push(`${where}: a public lesson still contains TODO markers`);
    }
  }
  for (const series of manifest.releasedSeries) {
    if (!manifest.tutorials.some((t) => t.series === series)) warnings.push(`tutorials: released series "${series}" has no lessons`);
  }
}

function checkProjects(root, errors) {
  if (!existsSync(paths(root).projectManifest)) return;
  let projects;
  try { projects = readProjects(root); } catch (e) { errors.push(`projects: manifest.json is not valid JSON (${e.message})`); return; }
  const seen = new Set();
  for (const [i, pr] of projects.entries()) {
    const where = `projects: entry ${i + 1} (${pr?.slug || '?'})`;
    if (!pr.slug || !SLUG.test(pr.slug)) errors.push(`${where}: slug must be lowercase words joined by hyphens`);
    if (seen.has(pr.slug)) errors.push(`${where}: duplicate slug`);
    seen.add(pr.slug);
    for (const field of ['title', 'summary']) if (!pr[field]) errors.push(`${where}: missing "${field}"`);
    for (const field of ['url', 'repoUrl']) if (pr[field] && !/^https:\/\//.test(pr[field])) errors.push(`${where}: ${field} must be an https URL`);
    if (pr.draft !== undefined && typeof pr.draft !== 'boolean') errors.push(`${where}: draft must be true or false`);
  }
}

/** Static export cannot build a dynamic route with no pages, so say it plainly. */
function checkSectionsHaveContent(root, config, posts, errors) {
  const empty = (section, what) => errors.push(`${section}: the section is on but has no ${what}. Add one, or remove "${section}" from sections in site.config.json`);
  if (config.sections.includes('blog') && posts.length === 0) empty('blog', 'posts');
  if (config.sections.includes('tutorials') && visibleTutorials(root).length === 0) empty('tutorials', 'public lessons');
  if (config.sections.includes('projects') && visibleProjects(root).length === 0) empty('projects', 'projects');
  if (config.sections.includes('resume') && !existsSync(path.join(root, 'content', 'resume.md'))) errors.push('resume: content/resume.md is missing');
}

export function checkSite(root = projectRoot()) {
  const errors = [];
  const warnings = [];
  const config = loadConfig(root);
  for (const s of config.sections) if (!SECTIONS.includes(s)) errors.push(`site.config.json: unknown section "${s}"`);
  if (!/^https?:\/\/[^/]+$/.test(config.origin)) errors.push('site.config.json: origin must look like https://example.com');
  const posts = checkPosts(root, config, errors, warnings);
  checkTutorials(root, errors, warnings);
  checkProjects(root, errors);
  if (!errors.length) checkSectionsHaveContent(root, config, posts, errors);
  return { errors, warnings, posts: posts.length };
}

function main() {
  const { errors, warnings, posts } = checkSite();
  for (const w of warnings) console.warn(`  warning: ${w}`);
  if (errors.length) {
    console.error(`content check failed (${errors.length}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`content ok: ${posts} posts${warnings.length ? `, ${warnings.length} warnings` : ''}`);
}

if (isMain(import.meta)) main();
