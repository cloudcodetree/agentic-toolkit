// Shared helpers for the site-* commands: arguments, settings, the project root, text.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const SETTINGS_FILE = path.join('.claude', 'content-personal-website.json');

export const DEFAULTS = {
  postsDir: 'content/posts',
  indexFile: 'index.json',
  tutorialsDir: 'content/tutorials',
  tutorialManifest: 'content/tutorials/manifest.json',
  imagesDir: 'public/images/posts',
  // Run after a publish or an unpublish, in order, when the file exists in the project.
  afterPublish: ['scripts/check-content.mjs', 'scripts/build-feeds.mjs', 'scripts/build-search.mjs'],
  env: [],
};

export const POST_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `--key value`, `--key=value` and bare `--flag` into an object; the rest, and everything after `--`, into `_`. */
export function parseArgs(argv, flags = []) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (!arg.startsWith('--')) { out._.push(arg); continue; }
    const eq = arg.indexOf('=');
    const key = arg.slice(2, eq === -1 ? undefined : eq);
    if (eq !== -1) out[key] = arg.slice(eq + 1);
    else if (flags.includes(key) || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) out[key] = true;
    else out[key] = argv[++i];
  }
  return out;
}

/** The nearest folder at or above `start` that holds the site config, a settings file or a package.json. */
export function findRoot(start = process.cwd()) {
  let dir = path.resolve(start);
  while (true) {
    for (const marker of ['site.config.json', SETTINGS_FILE, 'package.json']) {
      if (existsSync(path.join(dir, marker))) return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

export function loadSettings(root) {
  const file = path.join(root, SETTINGS_FILE);
  if (!existsSync(file)) return { ...DEFAULTS };
  try {
    return { ...DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8')) };
  } catch (error) {
    throw new Error(`cannot read ${SETTINGS_FILE}: ${error.message}`);
  }
}

export function loadSiteConfig(root) {
  const file = path.join(root, 'site.config.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

export function slugify(text, max = 96) {
  return String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, max)
    .replace(/^-+|-+$/g, '');
}

/** Split a leading `---` YAML block into simple key/value data and the body. */
export function parseFrontmatter(text) {
  const clean = String(text).replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(clean);
  if (!m) return { data: {}, body: clean };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if (/^\[.*\]$/.test(value)) value = value.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    else value = value.replace(/^["']|["']$/g, '');
    data[kv[1]] = value;
  }
  return { data, body: clean.slice(m[0].length) };
}

export const wordCount = (text) => String(text).replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
export const readTime = (text) => Math.max(1, Math.ceil(wordCount(text) / 200));

/** First real paragraph as plain text, cut at a word boundary. */
export function deriveExcerpt(body, max = 200) {
  const para = String(body)
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^(#|>|```|---|!\[|[-*+] |\d+\. |\||<)/.test(p)) || '';
  const plain = para
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length <= max ? plain : `${plain.slice(0, max - 3).replace(/\s+\S*$/, '')}...`;
}

export function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const validDate = (s) => ISO_DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Run the project's own post-change scripts. Returns the first failure, or null. */
export function runProjectScripts(root, scripts, log = console.log) {
  for (const rel of scripts) {
    const file = path.join(root, rel);
    if (!existsSync(file)) continue;
    const result = spawnSync(process.execPath, [file], { cwd: root, encoding: 'utf8' });
    const out = `${result.stdout || ''}${result.stderr || ''}`.trim();
    if (result.status !== 0) return { script: rel, output: out };
    if (out) log(out.split('\n').at(-1));
  }
  return null;
}

/** After a rollback, rebuild generated files from the restored content. Checks are skipped. */
export function regenerate(root, scripts) {
  runProjectScripts(root, scripts.filter((s) => !/(^|\/)check[^/]*$/.test(s)), () => {});
}
