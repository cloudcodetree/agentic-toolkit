// site-publish: turn Markdown drafts into published posts through one path.
// Strips frontmatter, derives metadata, writes <postsDir>/<id>.md, puts the entry in the
// index newest first, then runs the project's checks and generators. Rolls back on failure.
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  POST_ID, deriveExcerpt, findRoot, loadSettings, loadSiteConfig, parseArgs, parseFrontmatter,
  readTime, regenerate, runProjectScripts, slugify, today, validDate,
} from './common.mjs';
import { refuseLinks, safeWrite } from './safe-write.mjs';

const USAGE = `usage: site-publish <draft.md>... [options]
       site-publish --intake <folder> [options]

  --title <text>      override the title (default: frontmatter title, then the first heading)
  --id <slug>         override the post id (default: from the title)
  --tags a,b          override the tags (default: frontmatter tags, then words matched to the tag vocabulary)
  --date YYYY-MM-DD   override the date (default: frontmatter date, the existing date, then today)
  --excerpt <text>    override the excerpt (default: first paragraph, 200 characters at most)
  --author <name>     override the author
  --image <path|url>  featured image, such as /images/posts/<id>.jpg
  --restore           allow an id that was removed before
  --no-checks         skip the project's checks and generators
  --dry-run           show the entries, write nothing
  --commit            commit the posts folder after a clean publish`;

export function postPaths(root, settings) {
  const dir = path.join(root, settings.postsDir);
  return { dir, index: path.join(dir, settings.indexFile), tombstones: path.join(dir, 'removed.json') };
}

export function readIndex(file) {
  if (!existsSync(file)) return { list: [], wrapped: false };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  return Array.isArray(data) ? { list: data, wrapped: false } : { list: data.posts || [], wrapped: true };
}

/** Writes the post index. With `root`, no folder between it and the file may be a link. */
export const writeIndex = (file, list, wrapped, root) =>
  safeWrite(file, `${JSON.stringify(wrapped ? { posts: list } : list, null, 2)}\n`, { root });

/** Tags from the vocabulary, or else from tags already in use, whose words appear in the post. */
export function inferTags(text, vocabulary, used) {
  const pool = vocabulary.length ? vocabulary : used;
  const lower = text.toLowerCase();
  const hits = pool.filter((tag) => new RegExp(`(^|[^a-z0-9])${tag.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(lower));
  return hits.slice(0, 4);
}

/** Build the index entry and body for one draft. Throws with a plain message when it cannot. */
export function prepare(raw, { opts = {}, existing = [], tombstones = [], config = {}, fileName = '' } = {}) {
  const { data, body: rawBody } = parseFrontmatter(raw);
  const firstHeading = /^\s*#\s+(.+?)\s*#*\s*$/m.exec(rawBody)?.[1];
  const title = (opts.title || data.title || firstHeading || '').trim();
  if (!title) throw new Error(`${fileName || 'draft'}: no title. Add a "title:" line to the frontmatter, a "# Heading", or pass --title`);

  const id = slugify(opts.id || data.id || data.slug || title);
  if (!POST_ID.test(id)) throw new Error(`${fileName}: cannot make a valid id from "${opts.id || title}". Pass --id with lowercase words joined by hyphens`);
  if (tombstones.some((t) => t.id === id) && !opts.restore) {
    throw new Error(`${id} was removed before (see removed.json). Pass --restore to publish it again, or choose another --id`);
  }

  // The page shows the title, so a leading heading that repeats it would show twice.
  let body = rawBody.replace(/^\s+/, '');
  const lead = /^#\s+(.+?)\s*#*\s*\n+/.exec(body);
  if (lead && lead[1].trim() === title) body = body.slice(lead[0].length);
  body = `${body.trimEnd()}\n`;
  if (!body.trim()) throw new Error(`${fileName}: the draft has no body`);

  const prior = existing.find((p) => p.id === id);
  const date = String(opts.date || data.date || prior?.date || today());
  if (!validDate(date)) throw new Error(`${fileName}: date must be YYYY-MM-DD, got "${date}"`);

  const listed = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((t) => String(t).trim()).filter(Boolean);
  const used = [...new Set(existing.flatMap((p) => p.tags || []))];
  let tags = listed(opts.tags);
  if (!tags.length) tags = listed(data.tags);
  if (!tags.length) tags = inferTags(`${title}\n${body}`, config.tags?.vocabulary || [], used);
  if (!tags.length && prior) tags = prior.tags || [];
  if (!tags.length) throw new Error(`${fileName}: no tags found. Add "tags: [a, b]" to the frontmatter or pass --tags a,b`);

  const entry = {
    id,
    title,
    excerpt: String(opts.excerpt || data.excerpt || deriveExcerpt(body)).trim(),
    date,
    tags,
    readTime: readTime(body),
  };
  if (!entry.excerpt) throw new Error(`${fileName}: no excerpt. The draft needs a first paragraph, or pass --excerpt`);
  const author = opts.author || data.author || prior?.author;
  if (author && author !== config.author) entry.author = author;
  const image = opts.image || data.image || prior?.image;
  if (image) entry.image = image;
  return { entry, body };
}

/** Insert or replace, then keep the list newest first. A new entry leads its date. */
export function upsert(list, entry) {
  const rest = list.filter((p) => p.id !== entry.id);
  const at = rest.findIndex((p) => !(p.date > entry.date));
  rest.splice(at === -1 ? rest.length : at, 0, entry);
  return rest;
}

export function cli(argv) {
  const args = parseArgs(argv, ['dry-run', 'commit', 'restore', 'no-checks', 'help']);
  if (args.help || (!args._.length && !args.intake)) { console.error(USAGE); process.exitCode = 2; return; }

  const root = findRoot();
  let settings;
  try { settings = loadSettings(root); } catch (e) { console.error(e.message); process.exitCode = 1; return; }
  const config = loadSiteConfig(root);
  const p = postPaths(root, settings);

  let drafts = args._.map((f) => path.resolve(f));
  if (args.intake) {
    const dir = path.resolve(String(args.intake));
    if (!existsSync(dir)) { console.error(`intake folder not found: ${dir}`); process.exitCode = 1; return; }
    drafts = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.md')).sort().map((f) => path.join(dir, f));
    if (!drafts.length) { console.log(`no .md drafts in ${dir}; nothing to publish`); return; }
  }
  if (drafts.length > 1 && (args.id || args.title)) { console.error('--id and --title apply to one draft at a time'); process.exitCode = 2; return; }

  let index;
  try { index = readIndex(p.index); } catch (e) { console.error(`cannot read ${path.relative(root, p.index)}: ${e.message}`); process.exitCode = 1; return; }
  const tombstones = existsSync(p.tombstones) ? JSON.parse(readFileSync(p.tombstones, 'utf8')) : [];

  let list = index.list;
  const results = [];
  for (const file of drafts) {
    if (!existsSync(file)) { console.error(`draft not found: ${file}`); process.exitCode = 1; return; }
    try {
      const r = prepare(readFileSync(file, 'utf8'), { opts: args, existing: list, tombstones, config, fileName: path.basename(file) });
      if (results.some((x) => x.entry.id === r.entry.id)) throw new Error(`two drafts make the id ${r.entry.id}`);
      results.push(r);
      list = upsert(list, r.entry);
    } catch (e) { console.error(e.message); process.exitCode = 1; return; }
  }

  if (args['dry-run']) {
    for (const r of results) console.log(`would publish: ${r.entry.id} -> ${path.relative(root, path.join(p.dir, `${r.entry.id}.md`))}\n${JSON.stringify(r.entry, null, 2)}`);
    return;
  }

  // Keep what was there so a failed check leaves the project as it was.
  const before = existsSync(p.index) ? readFileSync(p.index) : null;
  const priorBodies = results.map((r) => {
    const file = path.join(p.dir, `${r.entry.id}.md`);
    return { file, text: existsSync(file) ? readFileSync(file) : null };
  });
  // Every path is checked before the first write, so a refusal leaves the project as it was.
  try {
    for (const file of [p.index, ...priorBodies.map((b) => b.file)]) refuseLinks(file, root);
  } catch (e) { console.error(`not published: ${e.message}`); process.exitCode = 1; return; }
  for (const r of results) safeWrite(path.join(p.dir, `${r.entry.id}.md`), r.body, { root });
  writeIndex(p.index, list, index.wrapped, root);

  const failure = args['no-checks'] ? null : runProjectScripts(root, settings.afterPublish);
  if (failure) {
    if (before) safeWrite(p.index, before, { root }); else rmSync(p.index, { force: true });
    for (const b of priorBodies) { if (b.text) safeWrite(b.file, b.text, { root }); else rmSync(b.file, { force: true }); }
    regenerate(root, settings.afterPublish);
    console.error(`not published: ${failure.script} failed, so every change was rolled back.\n${failure.output}`);
    process.exitCode = 1;
    return;
  }

  for (const r of results) {
    console.log(`published: ${r.entry.id} -> ${path.relative(root, path.join(p.dir, `${r.entry.id}.md`))}`);
    console.log(`index:     ${JSON.stringify(r.entry)}`);
  }
  console.log(`checks:    ${args['no-checks'] ? 'skipped' : 'pass'}`);

  if (args.commit) {
    const files = [path.relative(root, p.dir), ...results.map((r) => r.entry.image).filter((i) => i && i.startsWith('/')).map((i) => path.join('public', i))];
    const add = spawnSync('git', ['add', '--', ...files], { cwd: root, stdio: 'inherit' });
    const msg = `post: publish ${results.map((r) => r.entry.title).join('; ')}`;
    const commit = add.status === 0 ? spawnSync('git', ['commit', '-m', msg, '--', ...files], { cwd: root, stdio: 'inherit' }) : add;
    if (commit.status !== 0) { console.error('published, but the commit failed; commit by hand'); process.exitCode = 1; }
  }
}
