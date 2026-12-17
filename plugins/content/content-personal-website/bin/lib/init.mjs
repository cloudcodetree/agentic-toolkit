// site-init: copy the starter site, and optionally the edge hosting files, into a folder.
// Never overwrites: a file that exists and differs gets the new version beside it as <name>.new.
// A <name>.new that exists is kept as well.
// Never writes through a symlink: such a path is listed as refused and the exit code is 1.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, slugify } from './common.mjs';
import { createFile, lexists, linkOnPath } from './safe-write.mjs';

export const TEMPLATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates');
export const SECTIONS = ['blog', 'projects', 'tutorials', 'resume'];
const LAYERS = { site: 'site', 'hosting-edge': 'hosting-edge' };

// What each optional section owns in the starter site.
const SECTION_FILES = {
  blog: ['app/blog/', 'content/posts/'],
  projects: ['app/projects/', 'content/projects/'],
  tutorials: ['app/tutorials/', 'content/tutorials/'],
  resume: ['app/resume/', 'content/resume.md'],
};
const SECTION_ROUTES = { blog: ['/blog/', '/feed.xml'], projects: ['/projects/'], tutorials: ['/tutorials/'], resume: ['/resume/'] };

const TEXT = /\.(json|jsonc|md|mdx|mjs|js|ts|tsx|css|svg|txt|tf|yml|yaml|toml|example)$|(^|\/)(dot-[^/]+|_headers|CLAUDE\.md|README\.md)$/;

const USAGE = `usage: site-init <folder> --name "Site name" [options]

  --origin <url>          public address, such as https://example.com (default https://example.com)
  --author <name>         shown in feeds and the footer (default: the site name)
  --description <text>    one line for the home page and feeds
  --sections <list>       any of blog,projects,tutorials,resume (default: all)
  --hosting edge|none     also copy the edge worker, storage and CI deploy files (default none)
  --only site|hosting-edge copy one layer into an existing site
  --dry-run               list what would be written, write nothing`;

/** dot-claude/x -> .claude/x, dot-gitignore -> .gitignore */
export const destName = (rel) => rel.split('/').map((part) => part.replace(/^dot-/, '.')).join('/');

function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.name === '.DS_Store') return [];
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

export function fill(text, values, json) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => {
    if (!(key in values)) return whole;
    return json ? JSON.stringify(String(values[key])).slice(1, -1) : String(values[key]);
  });
}

/** Adjust files that depend on the chosen sections. */
function shape(rel, text, sections) {
  if (rel === 'site.config.json') {
    const config = JSON.parse(text);
    config.sections = SECTIONS.filter((s) => sections.includes(s));
    return `${JSON.stringify(config, null, 2)}\n`;
  }
  if (rel === 'tests/smoke.json') {
    const off = SECTIONS.filter((s) => !sections.includes(s)).flatMap((s) => SECTION_ROUTES[s]);
    const data = JSON.parse(text);
    data.cases = data.cases.filter((c) => !off.some((route) => c.path.startsWith(route)));
    return `${JSON.stringify(data, null, 2)}\n`;
  }
  return text;
}

export function plan(target, options) {
  const values = options.values;
  const files = [];
  for (const layer of options.layers) {
    const dir = path.join(TEMPLATES, LAYERS[layer]);
    for (const rel of walk(dir)) {
      if (layer === 'site') {
        const off = SECTIONS.filter((s) => !options.sections.includes(s)).flatMap((s) => SECTION_FILES[s]);
        if (off.some((p) => rel === p || rel.startsWith(p))) continue;
      }
      const dest = destName(rel);
      const source = path.join(dir, rel);
      let content = readFileSync(source);
      if (TEXT.test(rel)) {
        const text = fill(content.toString('utf8'), values, /\.json$/.test(rel));
        content = Buffer.from(layer === 'site' ? shape(rel, text, options.sections) : text);
      }
      const full = path.join(target, dest);
      let action = 'create';
      if (linkOnPath(full, target) || linkOnPath(`${full}.new`, target)) action = 'refuse';
      else if (lexists(full)) {
        if (readFileSync(full).equals(content)) action = 'unchanged';
        else action = lexists(`${full}.new`) ? 'pending' : 'conflict';
      }
      files.push({ dest, full, target, content, action });
    }
  }
  return files;
}

export function apply(files) {
  for (const f of files) {
    if (f.action === 'create') createFile(f.full, f.content, { root: f.target });
    else if (f.action === 'conflict') createFile(`${f.full}.new`, f.content, { root: f.target });
  }
}

export function options(argv) {
  const args = parseArgs(argv, ['dry-run', 'help']);
  if (args.help || !args._[0]) return { error: USAGE };
  const only = args.only;
  if (only && !LAYERS[only]) return { error: `--only must be site or hosting-edge\n\n${USAGE}` };
  if (!only && typeof args.name !== 'string') return { error: `--name is required\n\n${USAGE}` };

  // Adding a layer to an existing site takes its name, origin and sections from the site's own config.
  const target = path.resolve(args._[0]);
  const existing = existsSync(path.join(target, 'site.config.json')) ? JSON.parse(readFileSync(path.join(target, 'site.config.json'), 'utf8')) : {};
  const sections = typeof args.sections === 'string' ? args.sections.split(',').map((s) => s.trim()).filter(Boolean) : existing.sections || SECTIONS;
  const unknown = sections.filter((s) => !SECTIONS.includes(s));
  if (unknown.length) return { error: `unknown section: ${unknown.join(', ')}. Choose from ${SECTIONS.join(', ')}` };
  const hosting = args.hosting || 'none';
  if (!['edge', 'none'].includes(hosting)) return { error: '--hosting must be edge or none' };
  const name = typeof args.name === 'string' ? args.name : existing.name || '';
  const origin = String(args.origin || existing.origin || 'https://example.com').replace(/\/+$/, '');
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) return { error: `--origin must look like https://example.com, got ${origin}` };
  const slug = slugify(name || path.basename(target), 50) || 'site';
  const layers = only ? [only] : ['site', ...(hosting === 'edge' ? ['hosting-edge'] : [])];
  return {
    target,
    dryRun: Boolean(args['dry-run']),
    layers,
    sections,
    values: {
      SITE_NAME: name,
      SITE_SLUG: slug,
      SITE_ORIGIN: origin,
      SITE_DOMAIN: new URL(origin).hostname,
      AUTHOR_NAME: typeof args.author === 'string' ? args.author : name,
      SITE_DESCRIPTION: typeof args.description === 'string' ? args.description : 'Notes, projects and tutorials.',
    },
  };
}

export function cli(argv) {
  const opts = options(argv);
  if (opts.error) { console.error(opts.error); process.exitCode = 2; return; }
  const files = plan(opts.target, opts);
  const count = (a) => files.filter((f) => f.action === a);
  if (!opts.dryRun) apply(files);
  const verb = opts.dryRun ? 'would write' : 'wrote';
  console.log(`${verb} ${count('create').length} files into ${opts.target} (${opts.layers.join(' + ')})`);
  if (count('unchanged').length) console.log(`unchanged: ${count('unchanged').length} files already match`);
  if (count('conflict').length) {
    console.log(`kept ${count('conflict').length} existing files; the template version is beside each as <name>.new:`);
    for (const f of count('conflict')) console.log(`  ${f.dest}`);
  }
  if (count('pending').length) {
    console.log(`kept ${count('pending').length} existing files that differ; each already has a .new, both kept:`);
    for (const f of count('pending')) console.log(`  ${f.dest}`);
  }
  if (count('refuse').length) {
    console.log(`refused ${count('refuse').length} files: a symlink is at the path or on the way to it. Remove the link and run again:`);
    for (const f of count('refuse')) console.log(`  ${f.dest}`);
    process.exitCode = 1;
  }
  if (opts.values.SITE_ORIGIN === 'https://example.com' && opts.layers.includes('site')) {
    console.log('note: origin is https://example.com. Set "origin" in site.config.json before you deploy.');
  }
  if (!opts.dryRun && opts.layers.includes('site')) console.log('next: cd into the folder, then pnpm install && pnpm run build');
}
