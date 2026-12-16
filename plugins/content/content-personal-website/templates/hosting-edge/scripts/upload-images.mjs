#!/usr/bin/env node
// Upload prepared post images to the bucket, then point each post at its image.
// Prepare first, on a machine or job that holds no token:
//   site-images prepare <originals...> --out .prepared-images --manifest
// Then upload, where the token is:
//   node scripts/with-env.mjs node scripts/upload-images.mjs .prepared-images --bucket <name> --base https://images.example.com
//
// The prepared folder is treated as data from elsewhere. Only ids of existing
// posts, regular files, bounded JPEGs and sizes that match the manifest pass.
// The destination URL is built here, never read from the folder.
import { closeSync, constants, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const POST_ID = /^[a-z0-9][a-z0-9-]{0,95}$/;
const MAX_BYTES = 10_000_000;
const API = 'https://api.cloudflare.com/client/v4';

export const validJpeg = (buf) => buf.length >= 4 && buf.length <= MAX_BYTES && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

/** The checked list of uploads, or an error naming the first entry that fails. */
export function verify(dir, manifest, posts) {
  if (!Array.isArray(manifest) || manifest.length > posts.length) throw new Error('manifest.json must be a list no longer than the post index');
  const known = new Set(posts.map((p) => p.id));
  return manifest.map((entry) => {
    if (!entry || typeof entry.id !== 'string' || !POST_ID.test(entry.id)) throw new Error('manifest entry has an invalid id');
    if (!known.has(entry.id)) throw new Error(`manifest entry ${entry.id} is not a post`);
    const file = path.join(dir, `${entry.id}.jpg`);
    const stat = lstatSync(file);
    if (!stat.isFile()) throw new Error(`${entry.id}.jpg is not a regular file`);
    if (stat.size > MAX_BYTES || stat.size !== entry.bytes) throw new Error(`${entry.id}.jpg size does not match the manifest`);
    const bytes = readFileSync(file);
    if (!validJpeg(bytes)) throw new Error(`${entry.id}.jpg is not a JPEG`);
    return { id: entry.id, key: `${entry.id}.jpg`, bytes };
  });
}

/** Throws when `file`, or a folder between `root` and it, is a symlink, or when it is outside
 *  `root`. Every component is checked with lstat, so a linked folder cannot redirect the write. */
export function refuseLinks(file, root) {
  const rel = path.relative(path.resolve(root), path.resolve(file));
  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`${file} is outside ${root}`);
  let at = path.resolve(root);
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    let stat;
    try { stat = lstatSync(at); } catch { return; }
    if (stat.isSymbolicLink()) throw new Error(`${at} is a symlink. Refusing to write through it. Remove the link and run again.`);
  }
}

/** Rewrites the post index under `root`. Every folder on the way is checked, and O_NOFOLLOW
 *  closes the gap between the check and the open. */
export function saveIndex(file, posts, root) {
  refuseLinks(file, root);
  const fd = openSync(file, constants.O_WRONLY | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0));
  try { writeFileSync(fd, `${JSON.stringify(posts, null, 2)}\n`); } finally { closeSync(fd); }
}

export async function upload(items, { bucket, accountId, token, fetchImpl = fetch }) {
  for (const item of items) {
    const res = await fetchImpl(`${API}/accounts/${accountId}/r2/buckets/${bucket}/objects/${encodeURIComponent(item.key)}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' },
      body: item.bytes,
    });
    if (!res.ok) throw new Error(`upload of ${item.key} failed with HTTP ${res.status}`);
  }
}

/** upload-images <dir> --bucket <name> --base <url> [--dry-run], run from the project root. */
export async function main(args = process.argv.slice(2), { cwd = process.cwd(), env = process.env, fetchImpl = fetch } = {}) {
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const dir = path.resolve(cwd, args[0] || '.prepared-images');
  const bucket = value('--bucket');
  const base = (value('--base') || '').replace(/\/+$/, '');
  if (!bucket || !/^https:\/\/[^/]+$/.test(base)) { console.error('usage: upload-images.mjs <dir> --bucket <name> --base https://images.example.com [--dry-run]'); process.exit(2); }
  const indexFile = path.resolve(cwd, 'content/posts/index.json');
  // The index is written after the upload: refuse a link on its path before anything is sent.
  refuseLinks(indexFile, cwd);
  const posts = JSON.parse(readFileSync(indexFile, 'utf8'));
  const items = verify(dir, JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')), posts);
  if (args.includes('--dry-run')) { console.log(`would upload ${items.length} images to ${bucket}`); return; }
  const token = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) { console.error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set; run through scripts/with-env.mjs'); process.exit(1); }
  await upload(items, { bucket, accountId, token, fetchImpl });
  // Objects are immutable per key. Re-uploading under the same key needs a cache purge to show.
  for (const item of items) posts.find((p) => p.id === item.id).image = `${base}/${item.key}`;
  saveIndex(indexFile, posts, cwd);
  console.log(`uploaded ${items.length} images; index updated. Run pnpm run check, then commit content/posts/index.json`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
