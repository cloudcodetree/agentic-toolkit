// Checks on the built site in out/. Skipped until `pnpm run build` has run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { leakedDrafts } from '../scripts/check-build.mjs';
import { isTutorialPublic, projectRoot, readTutorialManifest } from '../scripts/lib/site.mjs';

const root = projectRoot(path.dirname(new URL(import.meta.url).pathname));
const out = path.join(root, 'out');
const skip = !existsSync(path.join(out, 'index.html')) && 'no build in out/; run pnpm run build first';

function pages(dir = out) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '_next' ? [] : pages(full);
    return e.name.endsWith('.html') ? [full] : [];
  });
}

/** The file a site path is served from. */
function fileFor(urlPath) {
  const clean = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  return clean.endsWith('/') ? path.join(out, clean, 'index.html') : path.join(out, clean);
}

test('every sitemap URL has a page', { skip }, () => {
  const xml = readFileSync(path.join(out, 'sitemap.xml'), 'utf8');
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  assert.ok(urls.length > 0);
  for (const u of urls) assert.ok(existsSync(fileFor(u)), `${u} has no file in out/`);
});

test('every internal link resolves', { skip }, () => {
  const broken = [];
  for (const file of pages()) {
    const html = readFileSync(file, 'utf8');
    for (const [, href] of html.matchAll(/href="(\/[^"]*)"/g)) {
      if (href.startsWith('/_next/') || href.startsWith('//')) continue;
      if (!existsSync(fileFor(href))) broken.push(`${path.relative(out, file)} -> ${href}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('every page has a title and a canonical link', { skip }, () => {
  for (const file of pages()) {
    const rel = path.relative(out, file);
    if (rel === '404.html' || rel.startsWith('404/') || rel.startsWith('_not-found')) continue;
    const html = readFileSync(file, 'utf8');
    assert.match(html, /<title>[^<]+<\/title>/, `${rel} has no title`);
    assert.match(html, /<link rel="canonical"/, `${rel} has no canonical link`);
  }
});

const previewBuild = !skip && readFileSync(path.join(out, 'index.html'), 'utf8').includes('data-site-preview');

test('no draft page is in the build', { skip: skip || (previewBuild && 'a preview build shows drafts on purpose') }, () => {
  assert.deepEqual(leakedDrafts(root, out), []);
});

test('nothing of a private lesson reaches any built file, scripts included', { skip: skip || (previewBuild && 'a preview build shows drafts on purpose') }, () => {
  const { releasedSeries, tutorials } = readTutorialManifest(root);
  const hidden = tutorials.filter((t) => !isTutorialPublic(t, releasedSeries));
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const leaks = [];
  for (const file of files(out).filter((f) => /\.(html|js|json|txt|xml)$/.test(f))) {
    const text = readFileSync(file, 'utf8');
    for (const t of hidden) if (text.includes(t.slug) || (t.excerpt && text.includes(t.excerpt))) leaks.push(`${t.slug} in ${path.relative(out, file)}`);
  }
  assert.deepEqual(leaks, []);
});

test('headings never skip a level on any page', { skip }, () => {
  const skips = [];
  for (const file of pages()) {
    const levels = [...readFileSync(file, 'utf8').matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
    for (let i = 1; i < levels.length; i++) {
      if (levels[i] > levels[i - 1] + 1) { skips.push(`${path.relative(out, file)}: h${levels[i - 1]} then h${levels[i]}`); break; }
    }
  }
  assert.deepEqual(skips, []);
});

test('placeholder text uses the muted colour from the design tokens', { skip }, () => {
  const cssDir = path.join(out, '_next', 'static', 'css');
  const css = existsSync(cssDir) ? readdirSync(cssDir).map((f) => readFileSync(path.join(cssDir, f), 'utf8')).join('\n') : '';
  assert.match(css, /placeholder\\:text-muted::placeholder\{[^}]*color:/, 'the search box sets placeholder:text-muted');
});

test('the build ships the security headers', { skip }, () => {
  assert.match(readFileSync(path.join(out, '_headers'), 'utf8'), /Content-Security-Policy:/);
});
