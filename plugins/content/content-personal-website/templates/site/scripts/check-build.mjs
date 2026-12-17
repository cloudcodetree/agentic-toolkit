#!/usr/bin/env node
// Refuse to ship the wrong build. A preview build (drafts, banner, noindex)
// deployed to production leaks drafts; a production build deployed as the
// preview misses the noindex rule. Both look healthy to a status check.
//   node scripts/check-build.mjs --expect production [--out out]
//   node scripts/check-build.mjs --expect preview [--out out]
//   node scripts/check-build.mjs --mark-preview [--out out]   add a noindex header rule to out/_headers (out must be inside the project)
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isMain, isTutorialPublic, projectRoot, readProjects, readTutorialManifest } from './lib/site.mjs';
import { refuseLinks, writeFileSafe } from './lib/write.mjs';

const NOINDEX_HEADER = 'X-Robots-Tag: noindex, nofollow';

export function classify({ html, robots, headers }) {
  const banner = html.includes('data-site-preview');
  const metaNoindex = /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html);
  const robotsClosed = /^Disallow:\s*\/\s*$/m.test(robots);
  const headerNoindex = headers.includes(NOINDEX_HEADER);
  if (banner && metaNoindex && robotsClosed) return 'preview';
  if (!banner && !metaNoindex && !robotsClosed && !headerNoindex) return 'production';
  return 'mixed';
}

/** Pages that exist in the build but must not be public. */
export function leakedDrafts(root, outDir) {
  const { releasedSeries, tutorials } = readTutorialManifest(root);
  const leaks = [];
  for (const t of tutorials) {
    if (!isTutorialPublic(t, releasedSeries) && existsSync(path.join(outDir, 'tutorials', t.slug, 'index.html'))) leaks.push(`/tutorials/${t.slug}/`);
  }
  for (const p of readProjects(root)) {
    if (p.draft === true && existsSync(path.join(outDir, 'projects', p.slug, 'index.html'))) leaks.push(`/projects/${p.slug}/`);
  }
  return leaks;
}

/** Adds the noindex rule to <outDir>/_headers. `outDir` must be inside the project `root`, and
 * nothing from `root` down to the file, `outDir` included, may be a link. */
export function markPreview(outDir, root) {
  const file = path.join(outDir, '_headers');
  refuseLinks(file, root);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (current.includes(NOINDEX_HEADER)) return 'already present';
  writeFileSafe(file, `${current.trimEnd()}\n\n# preview build only: never index this origin\n/*\n  ${NOINDEX_HEADER}\n`, root);
  return 'added';
}

function main() {
  const args = process.argv.slice(2);
  const root = projectRoot();
  const outDir = path.resolve(root, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'out');
  const read = (name) => (existsSync(path.join(outDir, name)) ? readFileSync(path.join(outDir, name), 'utf8') : '');
  if (!existsSync(path.join(outDir, 'index.html'))) { console.error(`build check failed: ${path.relative(root, outDir)}/index.html is missing; build first`); process.exit(1); }

  if (args.includes('--mark-preview')) {
    let result;
    try { result = markPreview(outDir, root); } catch (e) { console.error(`mark preview failed: ${e.message}`); process.exit(1); }
    console.log(`preview noindex rule ${result} in ${path.relative(root, outDir)}/_headers`);
    return;
  }
  const want = args[args.indexOf('--expect') + 1];
  if (!['production', 'preview'].includes(want)) { console.error('usage: check-build.mjs --expect production|preview [--out out] | --mark-preview'); process.exit(2); }

  const kind = classify({ html: read('index.html'), robots: read('robots.txt'), headers: read('_headers') });
  const problems = [];
  if (kind !== want) problems.push(`the build is ${kind}, not ${want}. Rebuild with ${want === 'preview' ? 'pnpm run build:preview' : 'pnpm run build'}`);
  if (want === 'production') problems.push(...leakedDrafts(root, outDir).map((p) => `draft page ${p} is in the production build`));
  if (want === 'preview' && !read('_headers').includes(NOINDEX_HEADER)) problems.push('_headers has no noindex rule; run with --mark-preview');
  if (problems.length) {
    console.error('build check failed:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`build ok: ${path.relative(root, outDir)}/ is a ${want} build`);
}

if (isMain(import.meta)) main();
