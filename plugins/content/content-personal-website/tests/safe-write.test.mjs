// No script writes through a symlink, existing or dangling (plugins/CONVENTIONS.md). Each case
// plants a link that points outside the project and checks the outside file is never touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { findResizer } from '../bin/lib/images.mjs';
import { createFile, safeWrite } from '../bin/lib/safe-write.mjs';
import { buildFeeds } from '../templates/site/scripts/build-feeds.mjs';
import { buildSearch } from '../templates/site/scripts/build-search.mjs';
import { markPreview } from '../templates/site/scripts/check-build.mjs';
import { writeFileSafe } from '../templates/site/scripts/lib/write.mjs';
import { main as uploadMain, saveIndex } from '../templates/hosting-edge/scripts/upload-images.mjs';
import { makeSite, node, run, tempDir } from './helpers.mjs';

/** An outside folder next to `root`'s parent; `victim` is a path in it that must stay absent. */
function outsideOf(root) {
  const outside = path.join(path.dirname(root), 'outside');
  mkdirSync(outside, { recursive: true });
  return { outside, victim: path.join(outside, 'victim.txt') };
}

/** Replace `rel` in the site with a link to `target`. */
function plant(root, rel, target) {
  rmSync(path.join(root, rel), { recursive: true, force: true });
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  symlinkSync(target, path.join(root, rel));
}

test('the helper refuses a dangling symlink and a linked file', () => {
  const dir = tempDir();
  const { outside, victim } = outsideOf(path.join(dir, 'project'));
  symlinkSync(victim, path.join(dir, 'a.txt'));
  assert.throws(() => safeWrite(path.join(dir, 'a.txt'), 'x'), /symlink/);
  assert.throws(() => createFile(path.join(dir, 'a.txt'), 'x'), /symlink/);
  writeFileSync(path.join(outside, 'kept.txt'), 'mine');
  symlinkSync(path.join(outside, 'kept.txt'), path.join(dir, 'b.txt'));
  assert.throws(() => safeWrite(path.join(dir, 'b.txt'), 'x'), /symlink/);
  assert.equal(readFileSync(path.join(outside, 'kept.txt'), 'utf8'), 'mine');
  assert.equal(existsSync(victim), false);
});

test('site-init refuses a dangling symlink and a linked folder in the target', () => {
  const dir = tempDir();
  const target = path.join(dir, 'site');
  const { outside, victim } = outsideOf(target);
  mkdirSync(target);
  symlinkSync(victim, path.join(target, 'package.json'));
  symlinkSync(outside, path.join(target, 'app'));
  const r = run('site-init', [target, '--name', 'Test Site'], dir);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /refused/);
  assert.match(r.stdout, /package\.json/);
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(existsSync(path.join(target, 'site.config.json')), 'the other files are still copied');
});

test('site-publish refuses a posts folder that links outside, and writes nothing there', () => {
  const { root, cleanup } = makeSite();
  try {
    const { outside } = outsideOf(root);
    plant(root, 'content/posts', outside);
    mkdirSync(path.join(root, 'drafts'));
    writeFileSync(path.join(root, 'drafts/new.md'), '# A new post\n\nBody text.\n');
    const r = run('site-publish', ['drafts/new.md', '--tags', 'Web', '--no-checks'], root);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /symlink/);
    assert.deepEqual(readdirSync(outside), []);
  } finally { cleanup(); }
});

test('site-unpublish refuses a dangling symlink at the tombstones file', () => {
  const { root, cleanup } = makeSite();
  try {
    const { victim } = outsideOf(root);
    plant(root, 'content/posts/removed.json', victim);
    const index = readFileSync(path.join(root, 'content/posts/index.json'), 'utf8');
    const r = run('site-unpublish', ['hello-world', '--reason', 'gone', '--no-checks'], root);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /symlink/);
    assert.equal(existsSync(victim), false);
    assert.equal(readFileSync(path.join(root, 'content/posts/index.json'), 'utf8'), index, 'nothing changed');
  } finally { cleanup(); }
});

test('site-tutorial refuses a dangling symlink at the new page', () => {
  const { root, cleanup } = makeSite();
  try {
    const { victim } = outsideOf(root);
    plant(root, 'content/tutorials/third-lesson.mdx', victim);
    const manifest = readFileSync(path.join(root, 'content/tutorials/manifest.json'), 'utf8');
    const r = run('site-tutorial', ['third-lesson', '--series', 'Getting Started', '--title', 'Third lesson'], root);
    assert.notEqual(r.status, 0);
    assert.equal(existsSync(victim), false);
    assert.equal(readFileSync(path.join(root, 'content/tutorials/manifest.json'), 'utf8'), manifest, 'nothing changed');
  } finally { cleanup(); }
});

test('site-tutorial removes the new page when the manifest cannot be written, so a retry works', { skip: process.getuid?.() === 0 && 'root ignores file modes' }, () => {
  const { root, cleanup } = makeSite();
  const manifestFile = path.join(root, 'content/tutorials/manifest.json');
  const page = path.join(root, 'content/tutorials/third-lesson.mdx');
  const args = ['third-lesson', '--series', 'Getting Started', '--title', 'Third lesson'];
  try {
    chmodSync(manifestFile, 0o444);
    const r = run('site-tutorial', args, root);
    assert.notEqual(r.status, 0);
    assert.equal(existsSync(page), false, 'no page without its manifest entry');
    chmodSync(manifestFile, 0o644);
    const again = run('site-tutorial', args, root);
    assert.equal(again.status, 0, again.stderr);
    assert.ok(existsSync(page));
    assert.match(readFileSync(manifestFile, 'utf8'), /third-lesson/);
  } finally { cleanup(); }
});

function png(width, height) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const resizer = findResizer(tempDir());
test('site-images refuses a dangling symlink at the output image', { skip: !resizer && 'needs sharp in the project or macOS sips' }, () => {
  const { root, cleanup } = makeSite();
  try {
    const { victim } = outsideOf(root);
    mkdirSync(path.join(root, 'originals'));
    writeFileSync(path.join(root, 'originals/photo.png'), png(40, 20));
    plant(root, 'public/images/posts/photo.jpg', victim);
    const r = run('site-images', ['prepare', 'originals/photo.png'], root);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /symlink/);
    assert.equal(existsSync(victim), false);
  } finally { cleanup(); }
});

test('the template build scripts refuse a dangling symlink at their output', () => {
  const { root, cleanup } = makeSite();
  try {
    const { victim } = outsideOf(root);
    plant(root, 'public/feed.xml', victim);
    assert.throws(() => buildFeeds(root, { env: {} }), /symlink/);
    rmSync(path.join(root, 'public/feed.xml'));
    plant(root, 'public/search-index.json', victim);
    assert.throws(() => buildSearch(root, {}), /symlink/);
    mkdirSync(path.join(root, 'out'));
    plant(root, 'out/_headers', victim);
    assert.throws(() => markPreview(path.join(root, 'out'), root), /symlink/);
    assert.equal(existsSync(victim), false);
  } finally { cleanup(); }
});

test('check-build --mark-preview refuses an out folder that is a link, or one outside the project', () => {
  const { root, cleanup } = makeSite();
  try {
    const { outside } = outsideOf(root);
    writeFileSync(path.join(outside, 'index.html'), '<html></html>');
    writeFileSync(path.join(outside, '_headers'), 'mine\n');
    symlinkSync(outside, path.join(root, '..cache'));
    for (const out of ['..cache', outside]) {
      const r = node(path.join(root, 'scripts/check-build.mjs'), ['--mark-preview', '--out', out], root);
      assert.notEqual(r.status, 0, out);
      assert.match(r.stderr, /symlink|outside/, out);
    }
    assert.throws(() => markPreview(outside, root), /outside/);
    assert.equal(readFileSync(path.join(outside, '_headers'), 'utf8'), 'mine\n');
    mkdirSync(path.join(root, 'out'));
    writeFileSync(path.join(root, 'out/index.html'), '<html></html>');
    const ok = node(path.join(root, 'scripts/check-build.mjs'), ['--mark-preview'], root);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(readFileSync(path.join(root, 'out/_headers'), 'utf8'), /noindex/);
  } finally { cleanup(); }
});

test('build-feeds never empties a topic folder reached through a link', () => {
  const { root, cleanup } = makeSite();
  try {
    const { outside } = outsideOf(root);
    writeFileSync(path.join(outside, 'keep.xml'), 'mine');
    plant(root, 'public/blog', outside);
    mkdirSync(path.join(outside, 'topic'));
    writeFileSync(path.join(outside, 'topic/keep.xml'), 'mine');
    assert.throws(() => buildFeeds(root, { env: {} }), /symlink/);
    assert.equal(readFileSync(path.join(outside, 'topic/keep.xml'), 'utf8'), 'mine');
  } finally { cleanup(); }
});

test('writeFileSafe creates, rewrites, and refuses a linked folder under the root', () => {
  const dir = tempDir();
  const { outside } = outsideOf(path.join(dir, 'project'));
  writeFileSafe(path.join(dir, 'a/b.txt'), 'one', dir);
  writeFileSafe(path.join(dir, 'a/b.txt'), 'two', dir);
  assert.equal(readFileSync(path.join(dir, 'a/b.txt'), 'utf8'), 'two');
  symlinkSync(outside, path.join(dir, 'linked'));
  assert.throws(() => writeFileSafe(path.join(dir, 'linked/c.txt'), 'x', dir), /symlink/);
  assert.deepEqual(readdirSync(outside), []);
});

test('upload-images refuses a dangling symlink at the post index', () => {
  const dir = tempDir();
  const { victim } = outsideOf(path.join(dir, 'project'));
  symlinkSync(victim, path.join(dir, 'index.json'));
  assert.throws(() => saveIndex(path.join(dir, 'index.json'), [], dir), /symlink/);
  assert.equal(existsSync(victim), false);
});

test('upload-images refuses a linked folder on the way to the index, before any upload', async () => {
  const dir = tempDir();
  const root = path.join(dir, 'project');
  const { outside } = outsideOf(root);
  mkdirSync(path.join(root, 'content'), { recursive: true });
  const posts = [{ id: 'hello', title: 'Hello' }];
  writeFileSync(path.join(outside, 'index.json'), `${JSON.stringify(posts)}\n`);
  symlinkSync(outside, path.join(root, 'content/posts'));
  assert.throws(() => saveIndex(path.join(root, 'content/posts/index.json'), posts, root), /symlink/);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  mkdirSync(path.join(root, '.prepared'));
  writeFileSync(path.join(root, '.prepared/hello.jpg'), jpeg);
  writeFileSync(path.join(root, '.prepared/manifest.json'), JSON.stringify([{ id: 'hello', bytes: jpeg.length }]));
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return { ok: true, status: 200 }; };
  await assert.rejects(
    uploadMain(['.prepared', '--bucket', 'b', '--base', 'https://img.example.test'], { cwd: root, env: { CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' }, fetchImpl }),
    /symlink/,
  );
  assert.deepEqual(calls, [], 'nothing was uploaded');
  assert.equal(readFileSync(path.join(outside, 'index.json'), 'utf8'), `${JSON.stringify(posts)}\n`);
});
