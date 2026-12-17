// site-images: size images before they reach the site, and check what is already there.
//   site-images prepare <file>... [--out public/images/posts] [--id name] [--max 1200] [--quality 78] [--post <id>] [--manifest]
//   site-images check [--dir public/images] [--budget 300]
// Output is always a JPEG, at most --max pixels on its longest side, never enlarged,
// with location and camera metadata removed. Uses sharp from the project when installed,
// else the macOS sips tool.
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { POST_ID, findRoot, loadSettings, parseArgs, slugify } from './common.mjs';
import { postPaths, readIndex, writeIndex } from './publish.mjs';
import { refuseLinks, safeWrite, trustedPlace } from './safe-write.mjs';

const MAX_INPUT = 25_000_000;

export function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'heif';
  return null;
}

/** Width and height from the file header, without decoding. Null when unknown. */
export function dimensions(buf) {
  const kind = sniff(buf);
  if (kind === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (kind === 'gif') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (kind === 'webp') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) }; }
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (kind === 'jpeg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const length = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      i += 2 + length;
    }
  }
  return null;
}

/** EXIF orientation (1 to 8) of a JPEG, or 1 when it has none. */
export function jpegOrientation(buf) {
  let i = 2;
  while (i + 4 < buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker === 0xe1 && buf.toString('ascii', i + 4, i + 10) === 'Exif\0\0') {
      const t = i + 10;
      const le = buf.toString('ascii', t, t + 2) === 'II';
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + u32(t + 4);
      for (let n = 0, count = u16(ifd); n < count; n++) {
        const entry = ifd + 2 + n * 12;
        if (u16(entry) === 0x0112) return u16(entry + 8);
      }
      return 1;
    }
    if (marker === 0xda) break;
    i += 2 + length;
  }
  return 1;
}

/** Drop EXIF, XMP and IPTC segments (location, camera, author) from a JPEG. Keeps JFIF and colour profiles. */
export function stripJpegMetadata(buf) {
  const parts = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda) break; // image data follows; keep the rest as it is
    const length = buf.readUInt16BE(i + 2);
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (!drop) parts.push(buf.subarray(i, i + 2 + length));
    i += 2 + length;
  }
  parts.push(buf.subarray(i));
  return Buffer.concat(parts);
}

/** The resizer this machine has: sharp from the project, else sips on macOS, else null. */
export function findResizer(root) {
  try {
    const sharpPath = createRequire(path.join(root, 'package.json')).resolve('sharp');
    return { name: 'sharp', path: sharpPath };
  } catch { /* not installed in the project */ }
  if (process.platform === 'darwin' && spawnSync('sips', ['--help'], { stdio: 'ignore' }).status === 0) return { name: 'sips' };
  return null;
}

async function resize(resizer, input, output, { max, quality, size, orientation }) {
  if (resizer.name === 'sharp') {
    const sharp = (await import(resizer.path)).default;
    await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toFile(output);
    return;
  }
  const args = ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality)];
  const turn = { 3: 180, 6: 90, 8: 270 }[orientation];
  if (turn) args.push('-r', String(turn));
  if (size && Math.max(size.width, size.height) > max) args.push('-Z', String(max));
  const r = spawnSync('sips', [...args, input, '--out', output], { encoding: 'utf8' });
  if (r.status !== 0 || !existsSync(output)) throw new Error(`sips could not convert ${path.basename(input)}: ${(r.stderr || '').trim()}`);
  safeWrite(output, stripJpegMetadata(readFileSync(output)));
}

export async function prepare(root, files, opts) {
  const resizer = findResizer(root);
  if (!resizer) throw new Error('no image tool found. Install sharp in the project (pnpm add -D sharp), or run on macOS where sips is built in');
  // Inside the project every folder from the root down is checked; outside it, the folder is made
  // a real path once with no link on the way.
  const { dir: out, root: base } = trustedPlace(root, path.resolve(root, opts.out));
  refuseLinks(out, base);
  const done = [];
  for (const file of files) {
    const stat = lstatSync(file);
    if (!stat.isFile()) throw new Error(`${file} is not a regular file`);
    if (stat.size > MAX_INPUT) throw new Error(`${file} is over ${MAX_INPUT / 1e6} MB`);
    const buf = readFileSync(file);
    const kind = sniff(buf);
    if (!kind) throw new Error(`${file} is not an image (unknown file signature)`);
    const id = slugify(files.length === 1 && opts.id ? opts.id : path.basename(file).replace(/\.[^.]+$/, ''));
    if (!POST_ID.test(id)) throw new Error(`cannot make a file name from ${path.basename(file)}; pass --id`);
    const target = path.join(out, `${id}.jpg`);
    // A private folder of its own, so no other user can plant a link at the converter's output.
    const work = mkdtempSync(path.join(os.tmpdir(), 'site-images-'));
    let result;
    try {
      const tmp = path.join(work, `${id}.jpg`);
      await resize(resizer, file, tmp, { max: opts.max, quality: opts.quality, size: dimensions(buf), orientation: kind === 'jpeg' ? jpegOrientation(buf) : 1 });
      result = readFileSync(tmp);
    } finally { rmSync(work, { recursive: true, force: true }); }
    if (sniff(result) !== 'jpeg') throw new Error(`conversion of ${file} did not produce a JPEG`);
    safeWrite(target, result, { root: base });
    done.push({ id, file: path.relative(root, target), bytes: result.length, ...(dimensions(result) || {}), before: buf.length });
  }
  if (opts.manifest) safeWrite(path.join(out, 'manifest.json'), `${JSON.stringify(done.map(({ id, bytes }) => ({ id, bytes })), null, 2)}\n`, { root: base });
  return { done, resizer: resizer.name };
}

export function check(dir, budgetKb) {
  const problems = [];
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(jpe?g|png|gif|webp|avif)$/i.test(e.name)) files.push(full);
    }
  };
  if (existsSync(dir)) walk(dir);
  for (const f of files) {
    const buf = readFileSync(f);
    const size = dimensions(buf);
    if (!sniff(buf)) problems.push({ file: f, message: 'not an image despite its name' });
    else if (buf.length > budgetKb * 1024) problems.push({ file: f, message: `${Math.round(buf.length / 1024)} KB, over the ${budgetKb} KB budget. Run site-images prepare on the original` });
    else if (size && Math.max(size.width, size.height) > 2400) problems.push({ file: f, message: `${size.width}x${size.height}, larger than any screen needs` });
  }
  return { files: files.length, problems };
}

export async function cli(argv) {
  const args = parseArgs(argv, ['manifest', 'help']);
  const [command, ...rest] = args._;
  const root = findRoot();
  const settings = loadSettings(root);
  if (command === 'prepare' && rest.length) {
    const max = Number(args.max ?? 1200);
    const quality = Number(args.quality ?? 78);
    if (!(max >= 64 && max <= 8000) || !(quality >= 30 && quality <= 100)) { console.error('--max must be 64 to 8000 and --quality 30 to 100'); process.exitCode = 2; return; }
    try {
      const { done, resizer } = await prepare(root, rest.map((f) => path.resolve(f)), { out: args.out || settings.imagesDir, id: args.id, max, quality, manifest: args.manifest });
      for (const d of done) console.log(`prepared: ${d.file} ${d.width}x${d.height}, ${Math.round(d.bytes / 1024)} KB (was ${Math.round(d.before / 1024)} KB) with ${resizer}`);
      if (typeof args.post === 'string') {
        const out = path.resolve(root, args.out || settings.imagesDir);
        const pub = path.join(root, 'public');
        if (!out.startsWith(pub + path.sep)) throw new Error('--post needs --out inside public/ so the image has a site path');
        const p = postPaths(root, settings);
        const index = readIndex(p.index);
        const post = index.list.find((x) => x.id === args.post);
        if (!post) throw new Error(`no post with id ${args.post}`);
        post.image = `/${path.relative(pub, path.join(root, done[0].file)).split(path.sep).join('/')}`;
        writeIndex(p.index, index.list, index.wrapped, root);
        console.log(`set image of ${post.id} to ${post.image}`);
      }
    } catch (e) { console.error(e.message); process.exitCode = 1; }
    return;
  }
  if (command === 'check') {
    const { files, problems } = check(path.resolve(root, args.dir || 'public/images'), Number(args.budget ?? 300));
    for (const p of problems) console.error(`  - ${path.relative(root, p.file)}: ${p.message}`);
    console.log(`${files} images checked, ${problems.length} problems`);
    if (problems.length) process.exitCode = 1;
    return;
  }
  console.error('usage: site-images prepare <file>... [--out <dir>] [--id <name>] [--max 1200] [--quality 78] [--post <post-id>] [--manifest]\n       site-images check [--dir public/images] [--budget 300]');
  process.exitCode = 2;
}
