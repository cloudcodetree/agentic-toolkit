import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { check, dimensions, findResizer, jpegOrientation, sniff, stripJpegMetadata } from '../bin/lib/images.mjs';
import { makeSite, run, tempDir } from './helpers.mjs';

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A solid-colour RGB PNG, built by hand so the test needs no image library. */
function png(width, height) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x55)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** JPEG markers only: an EXIF block with an orientation, a comment, a frame header, then scan data. */
function jpegHeaders({ width, height, orientation }) {
  const seg = (marker, data) => { const len = Buffer.alloc(2); len.writeUInt16BE(data.length + 2); return Buffer.concat([Buffer.from([0xff, marker]), len, data]); };
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'ascii'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8); tiff.writeUInt16BE(0x0112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(orientation, 18);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
  const sof = Buffer.alloc(6); sof[0] = 8; sof.writeUInt16BE(height, 1); sof.writeUInt16BE(width, 3); sof[5] = 1;
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'binary')), seg(0xe1, exif), seg(0xfe, Buffer.from('camera note')), seg(0xc0, sof), seg(0xda, Buffer.alloc(4)), Buffer.from([1, 2, 3, 0xff, 0xd9])]);
}

test('file signatures, not names, decide what an image is', () => {
  assert.equal(sniff(png(2, 2)), 'png');
  assert.equal(sniff(jpegHeaders({ width: 1, height: 1, orientation: 1 })), 'jpeg');
  assert.equal(sniff(Buffer.from('<script>alert(1)</script>')), null);
  assert.equal(sniff(Buffer.from('GIF89a\x10\x00\x20\x00......', 'binary')), 'gif');
});

test('dimensions come from headers without decoding', () => {
  assert.deepEqual(dimensions(png(300, 200)), { width: 300, height: 200 });
  assert.deepEqual(dimensions(jpegHeaders({ width: 4000, height: 3000, orientation: 1 })), { width: 4000, height: 3000 });
  assert.deepEqual(dimensions(Buffer.from('GIF89a\x10\x00\x20\x00......', 'binary')), { width: 16, height: 32 });
});

test('orientation is read and metadata segments are removed', () => {
  const jpg = jpegHeaders({ width: 10, height: 10, orientation: 6 });
  assert.equal(jpegOrientation(jpg), 6);
  const clean = stripJpegMetadata(jpg);
  assert.equal(jpegOrientation(clean), 1);
  assert.ok(!clean.includes(Buffer.from('Exif')) && !clean.includes(Buffer.from('camera note')));
  assert.ok(clean.includes(Buffer.from('JFIF')));
  assert.deepEqual(dimensions(clean), { width: 10, height: 10 });
  assert.ok(clean.subarray(-5).equals(Buffer.from([1, 2, 3, 0xff, 0xd9])), 'scan data kept as it was');
});

test('check flags oversized files and files that only pretend to be images', () => {
  const dir = tempDir();
  writeFileSync(path.join(dir, 'ok.png'), png(10, 10));
  writeFileSync(path.join(dir, 'fake.jpg'), 'not an image at all, just text');
  writeFileSync(path.join(dir, 'huge.png'), png(3000, 10));
  const big = Buffer.alloc(400 * 1024, 1); png(1, 1).copy(big);
  writeFileSync(path.join(dir, 'heavy.png'), big);
  const { files, problems } = check(dir, 300);
  assert.equal(files, 4);
  const byFile = Object.fromEntries(problems.map((p) => [path.basename(p.file), p.message]));
  assert.match(byFile['fake.jpg'], /not an image/);
  assert.match(byFile['huge.png'], /larger than any screen/);
  assert.match(byFile['heavy.png'], /over the 300 KB budget/);
  assert.equal(byFile['ok.png'], undefined);
});

const resizer = findResizer(tempDir());
test('prepare makes a bounded JPEG and can set the post image', { skip: !resizer && 'needs sharp in the project or macOS sips' }, () => {
  const { root, cleanup } = makeSite();
  try {
    mkdirSync(path.join(root, 'originals'));
    writeFileSync(path.join(root, 'originals/Big Photo.png'), png(1600, 900));
    const r = run('site-images', ['prepare', 'originals/Big Photo.png', '--max', '800', '--post', 'hello-world'], root);
    assert.equal(r.status, 0, r.stderr);
    const out = readFileSync(path.join(root, 'public/images/posts/big-photo.jpg'));
    assert.equal(sniff(out), 'jpeg');
    const size = dimensions(out);
    assert.equal(Math.max(size.width, size.height), 800);
    const post = JSON.parse(readFileSync(path.join(root, 'content/posts/index.json'), 'utf8')).find((p) => p.id === 'hello-world');
    assert.equal(post.image, '/images/posts/big-photo.jpg');

    writeFileSync(path.join(root, 'originals/small.png'), png(200, 100));
    assert.equal(run('site-images', ['prepare', 'originals/small.png', '--out', '.prepared', '--manifest'], root).status, 0);
    assert.deepEqual(dimensions(readFileSync(path.join(root, '.prepared/small.jpg'))), { width: 200, height: 100 }, 'never enlarged');
    assert.equal(JSON.parse(readFileSync(path.join(root, '.prepared/manifest.json'), 'utf8'))[0].id, 'small');

    writeFileSync(path.join(root, 'originals/fake.png'), 'text');
    const bad = run('site-images', ['prepare', 'originals/fake.png'], root);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /not an image/);
  } finally { cleanup(); }
});
