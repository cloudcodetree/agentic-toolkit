// The optional edge hosting layer: worker, env loader, image upload trust boundary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { HOSTING_TEMPLATE, makeSite, node, tempDir } from './helpers.mjs';
import { handleFeed, parseTopics } from '../templates/hosting-edge/worker/index.mjs';
import { loadEnv, parseEnv } from '../templates/hosting-edge/scripts/with-env.mjs';
import { upload, validJpeg, verify } from '../templates/hosting-edge/scripts/upload-images.mjs';

test('the worker tests shipped with the layer pass', () => {
  const r = spawnSync(process.execPath, ['--test', path.join(HOSTING_TEMPLATE, 'tests/worker.test.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('the worker caps topics and answers an upstream failure with a retryable 503', async () => {
  assert.equal(parseTopics(Array.from({ length: 11 }, (_, i) => `t${i}`).join(',')).kind, 'invalid');
  const env = { ASSETS: { fetch: async () => new Response('down', { status: 500 }) } };
  const res = await handleFeed(new Request('https://s.test/blog/feed.xml?topics=web'), env, { waitUntil() {} }, null);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('retry-after'), '60');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const post = await handleFeed(new Request('https://s.test/blog/feed.xml', { method: 'POST' }), env, {}, null);
  assert.equal(post.status, 405);
});

test('a merged feed is cached under the normalised selection', async () => {
  const stored = new Map();
  const cache = { match: async (req) => stored.get(req.url), put: async (req, res) => { stored.set(req.url, res); } };
  const waits = [];
  const feed = '<rss><channel><title>Web - S</title><item><guid>a</guid><pubDate>Thu, 01 Jan 2026 00:00:00 GMT</pubDate></item></channel></rss>';
  const env = { ASSETS: { fetch: async () => new Response(feed) } };
  await handleFeed(new Request('https://s.test/blog/feed.xml?topics=Web'), env, { waitUntil: (p) => waits.push(p) }, cache);
  await Promise.all(waits);
  assert.deepEqual([...stored.keys()], ['https://s.test/blog/feed.xml?topics=web']);
});

const secret = ['tok', 'en', '-', 'value', '-', '42'].join('');

test('env files load with the real environment taking precedence, and values are never printed', () => {
  assert.deepEqual(parseEnv('A=1\nexport B="two"\n#C=3'), { A: '1', B: 'two' });
  const root = tempDir();
  writeFileSync(path.join(root, '.env'), `TOKEN=${secret}\nSHARED=file\n`);
  writeFileSync(path.join(root, '.env.local'), 'LOCAL=1\n');
  const { env, names, files } = loadEnv(root, { SHARED: 'process' });
  assert.deepEqual([env.TOKEN, env.SHARED, env.LOCAL], [secret, 'process', '1']);
  assert.deepEqual(files, ['.env', '.env.local']);
  assert.deepEqual(names.sort(), ['LOCAL', 'SHARED', 'TOKEN']);

  const { root: site, cleanup } = makeSite(['--hosting', 'edge']);
  try {
    writeFileSync(path.join(site, '.env'), `CLOUDFLARE_ACCOUNT_ID=${secret}\n`);
    const r = node(path.join(site, 'scripts/with-env.mjs'), [process.execPath, '-e', 'process.exit(process.env.TF_VAR_account_id ? 0 : 3)'], site);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /1 names from \.env \(CLOUDFLARE_ACCOUNT_ID\)/);
    assert.ok(!r.stdout.includes(secret) && !r.stderr.includes(secret));
  } finally { cleanup(); }
});

function preparedDir(entries) {
  const dir = tempDir();
  for (const [name, bytes] of Object.entries(entries)) writeFileSync(path.join(dir, name), bytes);
  return dir;
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const posts = [{ id: 'post-one' }, { id: 'post-two' }];

test('uploads accept only known posts, regular files and real JPEGs of the stated size', () => {
  const dir = preparedDir({ 'post-one.jpg': JPEG, 'post-two.jpg': Buffer.from('<svg onload=x>') });
  assert.equal(validJpeg(JPEG), true);
  assert.deepEqual(verify(dir, [{ id: 'post-one', bytes: JPEG.length, url: 'https://elsewhere.test/x' }], posts).map((i) => i.key), ['post-one.jpg']);
  assert.throws(() => verify(dir, [{ id: '../post-one', bytes: 7 }], posts), /invalid id/);
  assert.throws(() => verify(dir, [{ id: 'other', bytes: 7 }], posts), /not a post/);
  assert.throws(() => verify(dir, [{ id: 'post-one', bytes: 99 }], posts), /size does not match/);
  assert.throws(() => verify(dir, [{ id: 'post-two', bytes: 14 }], posts), /not a JPEG/);
  assert.throws(() => verify(dir, [{}, {}, {}], posts), /no longer than the post index/);
  mkdirSync(path.join(dir, 'real'));
  writeFileSync(path.join(dir, 'real', 'target.jpg'), JPEG);
  symlinkSync(path.join(dir, 'real', 'target.jpg'), path.join(dir, 'linked.jpg'));
  assert.throws(() => verify(dir, [{ id: 'linked', bytes: 7 }], [{ id: 'linked' }]), /not a regular file/);
});

test('upload sends immutable cache headers and stops on the first failure', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return new Response('', { status: calls.length === 2 ? 500 : 200 }); };
  const items = [{ key: 'a.jpg', bytes: JPEG }, { key: 'b.jpg', bytes: JPEG }, { key: 'c.jpg', bytes: JPEG }];
  await assert.rejects(upload(items, { bucket: 'bkt', accountId: 'acct', token: secret, fetchImpl }), /b\.jpg failed with HTTP 500/);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/accounts\/acct\/r2\/buckets\/bkt\/objects\/a\.jpg$/);
  assert.equal(calls[0].init.headers['cache-control'], 'public, max-age=31536000, immutable');
});

// The deploy job hands the deploy token to an action: a tag can be moved, a commit cannot.
test('the deploy workflow pins every action by full commit SHA, with its version beside it', () => {
  const workflow = readFileSync(path.join(HOSTING_TEMPLATE, 'dot-github/workflows/deploy.yml'), 'utf8');
  const uses = [...workflow.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
  assert.ok(uses.some(([, ref]) => ref.startsWith('cloudflare/wrangler-action@')));
  for (const [, ref, rest] of uses) {
    assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${ref} is pinned by a full commit SHA`);
    assert.match(rest, /^\s+# v\d+\.\d+\.\d+$/, `${ref} names its version in a trailing comment`);
  }
});
