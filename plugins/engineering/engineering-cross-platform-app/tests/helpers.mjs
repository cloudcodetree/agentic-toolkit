// Shared fixtures for the plugin's tests: scratch projects, and the smallest valid zip, ELF and
// Mach-O files each check needs. Nothing here touches the network or a real build.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

export const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = join(PLUGIN, 'bin');

const made = [];
process.on('exit', () => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A fresh temporary folder, removed when the test process exits. */
export function scratch(prefix = 'xplat-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

/** A folder holding `files` ({ path: text | Buffer | object }); objects are written as JSON. */
export function project(files = {}, root = scratch()) {
  for (const [path, body] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    const data = Buffer.isBuffer(body) || typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`;
    writeFileSync(full, data);
  }
  return root;
}

/** Runs a bin/ script in `cwd`. */
export function runBin(name, args, { cwd, env = {} } = {}) {
  return spawnSync(process.execPath, [join(BIN, name), ...args], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
}

export const environments = () => ({
  variable: 'APP_ENV',
  default: 'dev',
  environments: {
    dev: { appId: 'com.example.app.dev', name: 'Example Dev', scheme: 'example-dev', iconBackground: '#d9480f', hosts: ['api.dev.example.com'] },
    beta: { appId: 'com.example.app.beta', name: 'Example Beta', scheme: 'example-beta', iconBackground: '#1c7ed6', hosts: ['api.beta.example.com'] },
    prod: { appId: 'com.example.app', name: 'Example', scheme: 'example', iconBackground: null, hosts: ['api.example.com'] },
  },
});

/** A zip of stored entries, each data block starting on a multiple of `align`; `deflate` names entries to compress. */
export function zip(files, { align = 4, deflate = [] } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  const names = Object.keys(files);
  for (const name of names) {
    const raw = Buffer.isBuffer(files[name]) ? files[name] : Buffer.from(files[name]);
    const compressed = deflate.includes(name);
    const data = compressed ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const pad = compressed ? 0 : (align - ((offset + 30 + nameBuf.length) % align)) % align;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(compressed ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(pad, 28);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(compressed ? 8 : 0, 10);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt32LE(raw.length, 24);
    record.writeUInt16LE(nameBuf.length, 28);
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBuf);
    parts.push(local, nameBuf, Buffer.alloc(pad), data);
    offset += 30 + nameBuf.length + pad + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** A little-endian ELF with LOAD segments at the given alignments and the named sections. */
export function elf({ bits = 64, aligns = [0x4000, 0x4000], sections = [], extra = '' } = {}) {
  const is64 = bits === 64;
  const ehsize = is64 ? 64 : 52;
  const phentsize = is64 ? 56 : 32;
  const shentsize = is64 ? 64 : 40;
  const names = ['', ...sections, '.shstrtab'];
  const nameOffsets = [];
  let strtab = '';
  for (const name of names) { nameOffsets.push(strtab.length); strtab += `${name}\0`; }
  const strBuf = Buffer.from(strtab + extra, 'latin1');
  const phoff = ehsize;
  const strOffset = phoff + aligns.length * phentsize;
  const shoff = strOffset + strBuf.length;
  const buf = Buffer.alloc(shoff + names.length * shentsize);
  buf.writeUInt32LE(0x464c457f, 0);
  buf[4] = is64 ? 2 : 1;
  buf[5] = 1;
  buf[6] = 1;
  const word = (at, value) => (is64 ? buf.writeBigUInt64LE(BigInt(value), at) : buf.writeUInt32LE(value, at));
  word(is64 ? 32 : 28, phoff);
  word(is64 ? 40 : 32, shoff);
  buf.writeUInt16LE(ehsize, is64 ? 52 : 40);
  buf.writeUInt16LE(phentsize, is64 ? 54 : 42);
  buf.writeUInt16LE(aligns.length, is64 ? 56 : 44);
  buf.writeUInt16LE(shentsize, is64 ? 58 : 46);
  buf.writeUInt16LE(names.length, is64 ? 60 : 48);
  buf.writeUInt16LE(names.length - 1, is64 ? 62 : 50);
  aligns.forEach((align, i) => {
    const at = phoff + i * phentsize;
    buf.writeUInt32LE(1, at);
    word(at + (is64 ? 48 : 28), align);
  });
  strBuf.copy(buf, strOffset);
  names.forEach((_, i) => {
    const at = shoff + i * shentsize;
    buf.writeUInt32LE(nameOffsets[i], at);
    if (i === names.length - 1) word(at + (is64 ? 24 : 16), strOffset);
  });
  return buf;
}

const CPU = { arm64: 0x0100000c, x86_64: 0x01000007 };

/** A Mach-O header: thin for one architecture, fat for several; `tail` is appended as text. */
export function macho(archs, tail = '') {
  let head;
  if (archs.length === 1) {
    head = Buffer.alloc(32);
    head.writeUInt32LE(0xfeedfacf, 0);
    head.writeUInt32LE(CPU[archs[0]], 4);
  } else {
    head = Buffer.alloc(8 + 20 * archs.length);
    head.writeUInt32BE(0xcafebabe, 0);
    head.writeUInt32BE(archs.length, 4);
    archs.forEach((arch, i) => head.writeUInt32BE(CPU[arch], 8 + i * 20));
  }
  return Buffer.concat([head, Buffer.from(tail, 'latin1')]);
}

export const plist = (body) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${body}\n</plist>\n`;
