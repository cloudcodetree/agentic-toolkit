// The one place that knows where content lives and what is public.
// Build scripts and the app both import it, so a page, its feed, its sitemap
// entry and its search entry can never disagree about a slug or a draft.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** True when the module was run directly, even through a symlinked path. */
export function isMain(meta) {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(meta.url));
  } catch {
    return false;
  }
}

export const POST_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const SECTIONS = ['blog', 'projects', 'tutorials', 'resume'];

const DEFAULT_CONFIG = {
  name: 'My site',
  description: '',
  origin: 'http://localhost:3000',
  author: '',
  language: 'en',
  sections: SECTIONS,
  feedLimit: 20,
  tags: { vocabulary: [], requireOneOf: [], retired: {}, hidden: [] },
  csp: { required: [] },
};

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function projectRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  while (true) {
    if (existsSync(path.join(dir, 'site.config.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function loadConfig(root = projectRoot()) {
  const file = path.join(root, 'site.config.json');
  const own = existsSync(file) ? readJson(file) : {};
  const config = { ...DEFAULT_CONFIG, ...own, tags: { ...DEFAULT_CONFIG.tags, ...(own.tags || {}) }, csp: { ...DEFAULT_CONFIG.csp, ...(own.csp || {}) } };
  config.origin = String(config.origin).replace(/\/+$/, '');
  return config;
}

/** Preview builds show drafts, carry a banner and are never indexed. */
export function isPreview(env = process.env) {
  return env.SITE_PREVIEW === '1' || env.NEXT_PUBLIC_SITE_PREVIEW === '1';
}

export const paths = (root = projectRoot()) => ({
  root,
  posts: path.join(root, 'content', 'posts'),
  postIndex: path.join(root, 'content', 'posts', 'index.json'),
  tombstones: path.join(root, 'content', 'posts', 'removed.json'),
  tutorials: path.join(root, 'content', 'tutorials'),
  tutorialManifest: path.join(root, 'content', 'tutorials', 'manifest.json'),
  projects: path.join(root, 'content', 'projects'),
  projectManifest: path.join(root, 'content', 'projects', 'manifest.json'),
  public: path.join(root, 'public'),
});

// --- posts -------------------------------------------------------------------

/** Index entries, newest first. Bodies stay in <id>.md beside the index. */
export function readPosts(root = projectRoot()) {
  const file = paths(root).postIndex;
  if (!existsSync(file)) return [];
  const data = readJson(file);
  return Array.isArray(data) ? data : data.posts || [];
}

export function readPostBody(id, root = projectRoot()) {
  if (!POST_ID.test(id)) throw new Error(`invalid post id: ${id}`);
  const file = path.join(paths(root).posts, `${id}.md`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

// --- tutorials ----------------------------------------------------------------

export function readTutorialManifest(root = projectRoot()) {
  const file = paths(root).tutorialManifest;
  if (!existsSync(file)) return { releasedSeries: [], tutorials: [] };
  const data = readJson(file);
  return { releasedSeries: data.releasedSeries || [], tutorials: data.tutorials || [] };
}

/**
 * Two independent gates: the series must be released AND the lesson must say
 * draft: false. Adding a series to the release list publishes nothing alone.
 */
export function isTutorialPublic(tutorial, releasedSeries) {
  return tutorial.draft === false && releasedSeries.includes(tutorial.series);
}

/** Lessons this build shows, in series then part order, with the visible total per series. */
export function visibleTutorials(root = projectRoot(), env = process.env) {
  const { releasedSeries, tutorials } = readTutorialManifest(root);
  const preview = isPreview(env);
  const shown = tutorials.filter((t) => preview || isTutorialPublic(t, releasedSeries));
  const totals = new Map();
  for (const t of shown) totals.set(t.series, (totals.get(t.series) || 0) + 1);
  return shown
    .map((t) => ({ ...t, total: totals.get(t.series) }))
    .sort((a, b) => a.series.localeCompare(b.series) || a.part - b.part);
}

export function tutorialFullTitle(t) {
  return `${t.series}: ${t.title} (Part ${t.part} of ${t.total})`;
}

// --- projects -----------------------------------------------------------------

export function readProjects(root = projectRoot()) {
  const file = paths(root).projectManifest;
  if (!existsSync(file)) return [];
  const data = readJson(file);
  return data.projects || [];
}

export function visibleProjects(root = projectRoot(), env = process.env) {
  const preview = isPreview(env);
  return readProjects(root).filter((p) => preview || p.draft !== true);
}

export function projectHasPage(slug, root = projectRoot()) {
  return SLUG.test(slug) && existsSync(path.join(paths(root).projects, `${slug}.mdx`));
}

// --- topics -------------------------------------------------------------------

export function slugForTag(tag) {
  return String(tag)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Every topic with its count, most used first, ties alphabetical. Hidden tags never get a page. */
export function topicTags(items, hidden = []) {
  const skip = new Set(hidden.map((h) => h.toLowerCase()));
  const counts = new Map();
  for (const item of items) {
    for (const tag of item.tags || []) {
      if (skip.has(tag.toLowerCase())) continue;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, slug: slugForTag(tag), count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

// --- text ---------------------------------------------------------------------

export function stripMarkdown(md) {
  return String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export const escapeXml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text) {
  return escapeXml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
}

/** Small, escaping Markdown to HTML for feed readers. The site itself renders with the full parser. */
export function markdownToHtml(md) {
  const blocks = [];
  let current = [];
  let fence = null;
  const flush = () => { if (current.length) blocks.push(current.join('\n')); current = []; };
  for (const line of String(md || '').replace(/\r\n/g, '\n').split('\n')) {
    if (fence) {
      if (/^```\s*$/.test(line)) { blocks.push({ code: fence.join('\n') }); fence = null; } else fence.push(line);
    } else if (/^```/.test(line)) { flush(); fence = []; }
    else if (!line.trim()) flush();
    else current.push(line);
  }
  if (fence) blocks.push({ code: fence.join('\n') });
  flush();

  const out = [];
  for (const raw of blocks) {
    if (typeof raw === 'object') { out.push(`<pre><code>${escapeXml(raw.code)}</code></pre>`); continue; }
    const block = raw.trim();
    const heading = block.match(/^(#{1,6})\s+(.+)$/);
    if (heading && !block.includes('\n')) { out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`); continue; }
    if (/^---+$/.test(block)) { out.push('<hr />'); continue; }
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[-*+]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*+]\s+/, ''))}</li>`).join('')}</ul>`);
      continue;
    }
    if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
      out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+\.\s+/, ''))}</li>`).join('')}</ol>`);
      continue;
    }
    if (lines.every((l) => /^\s*>/.test(l))) {
      out.push(`<blockquote><p>${inline(lines.map((l) => l.replace(/^\s*>\s?/, '')).join(' '))}</p></blockquote>`);
      continue;
    }
    out.push(`<p>${inline(lines.join(' '))}</p>`);
  }
  return out.join('\n');
}

export const absoluteUrl = (config, pathname) => `${config.origin}${pathname.startsWith('/') ? '' : '/'}${pathname}`;
