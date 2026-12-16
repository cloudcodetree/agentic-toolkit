// Store-readiness checks for an Android build: 16 KB page alignment of native libraries, the
// permission allowlist, and an App Bundle held to the APK the other checks passed.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { readElf } from './binary.mjs';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { checkEmbeddedConfig, loadTable } from './env.mjs';
import { createFile } from './safe-write.mjs';
import { openZip, storedZip } from './zip.mjs';

const LIB = /^lib\/([^/]+)\/[^/]+\.so$/;

/** Each native library's problems with a `page`-byte page size. Input: [{ name, bytes, dataOffset?, stored? }]. */
export function alignmentProblems(libs, page = 16384) {
  const problems = [];
  const notes = [];
  let checked = 0;
  for (const lib of libs) {
    let elf;
    try {
      elf = readElf(lib.bytes);
    } catch {
      problems.push(`${lib.name}: not an ELF library`);
      continue;
    }
    if (elf.bits !== 64) { notes.push(`${lib.name}: 32-bit, not held to ${page}`); continue; }
    checked += 1;
    const bad = elf.loadAligns.filter((align) => align < page || align % page !== 0);
    if (!elf.loadAligns.length) problems.push(`${lib.name}: no LOAD segments`);
    else if (bad.length) problems.push(`${lib.name}: LOAD alignment ${[...new Set(elf.loadAligns)].map((a) => `0x${a.toString(16)}`).join(' ')}, needs 0x${page.toString(16)}`);
    if (lib.stored && lib.dataOffset % page !== 0) {
      problems.push(`${lib.name}: stored uncompressed at offset ${lib.dataOffset}, not on a ${page}-byte boundary (zipalign -P ${page / 1024})`);
    }
  }
  return { problems, notes, checked };
}

/** The native libraries of an APK, a folder, or one .so file. */
export function collectLibs(path) {
  if (statSync(path).isDirectory()) {
    const out = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name.endsWith('.so')) out.push({ name: relative(path, full), bytes: readFileSync(full) });
      }
    };
    walk(path);
    return out;
  }
  if (path.endsWith('.so')) return [{ name: basename(path), bytes: readFileSync(path) }];
  const zip = openZip(path);
  return [...zip.entries.values()].filter((entry) => LIB.test(entry.name)).map((entry) => ({
    name: entry.name, bytes: zip.read(entry.name), dataOffset: entry.dataOffset, stored: entry.method === 0,
  }));
}

/** The allowlist: `<name> [maxSdk=<n>] [flags=<flags>] [page]` a line, `#` comments, a leading `*` matching any prefix. */
export function parseAllow(text) {
  return text.split('\n').map((line) => line.replace(/#.*/, '').trim()).filter(Boolean).map((line) => {
    const [name, ...rest] = line.split(/\s+/);
    const entry = { name, maxSdk: null, flags: null, page: false };
    for (const token of rest) {
      if (token === 'page') entry.page = true;
      else if (token.startsWith('maxSdk=')) entry.maxSdk = token.slice(7);
      else if (token.startsWith('flags=')) entry.flags = token.slice(6);
      else throw new Error(`the allowlist has an unknown "${token}" on ${name}`);
    }
    return entry;
  });
}

const attr = (tag, name) => new RegExp(`android:${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1] ?? null;

/** Requested permissions from `aapt2 dump permissions` output or a merged AndroidManifest.xml.
 *  Throws when the text is neither, so a file that could not be read never counts as "none requested". */
export function requestedPermissions(text) {
  const out = [];
  if (/<manifest[\s>]/.test(text)) {
    for (const [tag] of text.matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*>/g)) {
      out.push({ name: attr(tag, 'name'), maxSdk: attr(tag, 'maxSdkVersion'), flags: attr(tag, 'usesPermissionFlags') });
    }
    return out;
  }
  if (!/^package: \S/m.test(text)) {
    throw new Error('found no manifest to read: pass a text AndroidManifest.xml (the merged one under build/intermediates), an APK, an App Bundle, or `aapt2 dump permissions` output');
  }
  for (const line of text.split('\n')) {
    const match = /^uses-permission(?:-sdk-23)?: name='([^']+)'(.*)$/.exec(line.trim());
    if (!match) continue;
    out.push({
      name: match[1],
      maxSdk: /maxSdkVersion='(\d+)'/.exec(match[2])?.[1] ?? null,
      flags: /usesPermissionFlags='([^']+)'/.exec(match[2])?.[1] ?? null,
    });
  }
  return out;
}

const matches = (entry, name) => (entry.name.startsWith('*') ? name.endsWith(entry.name.slice(1)) : entry.name === name);

/** What the build asks for that the list does not allow, and allowed `page` permissions a privacy page does not name. */
export function permissionProblems(requested, allow, pageText = null) {
  const problems = [];
  for (const p of requested) {
    const entry = allow.find((candidate) => matches(candidate, p.name));
    if (!entry) { problems.push(`${p.name} is not on the allowlist`); continue; }
    if (entry.maxSdk !== p.maxSdk) problems.push(`${p.name} has maxSdkVersion ${p.maxSdk ?? 'none'}; the list says ${entry.maxSdk ?? 'none'}`);
    if (entry.flags !== p.flags) problems.push(`${p.name} has flags ${p.flags ?? 'none'}; the list says ${entry.flags ?? 'none'}`);
    if (pageText !== null && entry.page) {
      const short = p.name.split('.').pop();
      if (!pageText.includes(p.name) && !pageText.includes(short)) problems.push(`${p.name} is marked page, and the privacy page does not name it`);
    }
  }
  return problems;
}

const INSTALL_AAPT2 = 'install the Android SDK build-tools (aapt2) and set ANDROID_HOME, or pass the merged text AndroidManifest.xml';

function aapt2(what) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error(`reading ${what} needs aapt2: ${INSTALL_AAPT2}`);
  const tools = join(sdk, 'build-tools');
  const versions = existsSync(tools) ? readdirSync(tools).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
  const found = versions.map((version) => join(tools, version, 'aapt2')).find((path) => existsSync(path));
  if (!found) throw new Error(`reading ${what} needs aapt2, and there is none under ${tools}: ${INSTALL_AAPT2}`);
  return found;
}

function aapt2Permissions(apk, what) {
  // An absolute path never starts with "-", so aapt2 cannot read it as an option.
  const dump = spawnSync(aapt2(what), ['dump', 'permissions', resolve(apk)], { encoding: 'utf8', maxBuffer: 1 << 24 });
  if (dump.error || dump.status !== 0) throw new Error(`aapt2 could not read ${what}: ${(dump.stderr || dump.error?.message || '').trim()}`);
  return dump.stdout;
}

/** The first bytes of compiled (binary XML) Android resources: RES_XML_TYPE with an 8-byte header. */
const isBinaryXml = (bytes) => bytes.length >= 8 && bytes.readUInt16LE(0) === 0x0003 && bytes.readUInt16LE(2) === 0x0008;

/** Text that `requestedPermissions` reads: an APK and a binary manifest through aapt2, an App Bundle through bundletool. */
export function readPermissionSource(path) {
  if (path.endsWith('.apk')) return aapt2Permissions(path, path);
  if (path.endsWith('.aab')) {
    const dump = spawnSync('bundletool', ['dump', 'manifest', `--bundle=${resolve(path)}`], { encoding: 'utf8', maxBuffer: 1 << 24 });
    if (dump.error?.code === 'ENOENT') throw new Error(`reading the App Bundle ${path} needs bundletool on the PATH: install bundletool, or pass the APK or the merged text AndroidManifest.xml`);
    if (dump.error || dump.status !== 0) throw new Error(`bundletool could not read ${path}: ${(dump.stderr || dump.error?.message || '').trim()}`);
    return dump.stdout;
  }
  const bytes = readFileSync(path);
  if (!isBinaryXml(bytes)) return bytes.toString('utf8');
  // aapt2 reads archives, not a loose file: hand it a one-entry APK holding the manifest.
  const dir = mkdtempSync(join(tmpdir(), 'xplat-manifest-'));
  try {
    const apk = join(dir, 'manifest.apk');
    createFile(apk, storedZip({ 'AndroidManifest.xml': bytes }));
    return aapt2Permissions(apk, `the binary manifest ${path}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** What keeps an App Bundle from carrying the APK's JavaScript bundle and native libraries byte for byte. */
export function bundleMatchProblems(aabPath, apkPath, { js = 'assets/index.android.bundle' } = {}) {
  const aab = openZip(aabPath);
  const apk = openZip(apkPath);
  const problems = [];
  const notes = [];
  const compare = (name) => {
    if (!apk.entries.has(name)) { problems.push(`the APK has no ${name}`); return; }
    if (!aab.entries.has(`base/${name}`)) { problems.push(`the bundle lacks ${name}`); return; }
    if (sha(apk.read(name)) !== sha(aab.read(`base/${name}`))) problems.push(`${name} differs from the APK's`);
  };
  if (js) compare(js);
  const apkLibs = [...apk.entries.keys()].filter((name) => LIB.test(name));
  const abis = new Set(apkLibs.map((name) => LIB.exec(name)[1]));
  for (const name of apkLibs) compare(name);
  for (const entry of aab.entries.keys()) {
    const name = entry.slice('base/'.length);
    if (!entry.startsWith('base/') || !LIB.test(name) || apk.entries.has(name)) continue;
    if (abis.has(LIB.exec(name)[1])) problems.push(`the bundle has ${name}, the APK does not`);
    else notes.push(`${name}: an ABI the APK was not built for, not compared`);
  }
  return { problems, notes, compared: apkLibs.length + (js ? 1 : 0) };
}

const USAGE = `usage: xplat-android-check align <apk|folder|lib.so> [--page 16384]
       xplat-android-check permissions <apk|AndroidManifest.xml|aapt2 dump.txt> [--allow <file>] [--privacy-page <file>]
       xplat-android-check bundle-match <aab> <apk> [--js assets/index.android.bundle] [--env <name>]`;

export async function main(argv) {
  await run('android', () => {
    const { options, rest: [command, ...args] } = parseArgs(argv);
    const root = findRoot();
    const settings = loadSettings(root);
    if (command === 'align') {
      if (!args[0]) throw new Error(USAGE);
      if (!existsSync(args[0])) throw new Error(`no file at ${args[0]}`);
      const page = Number(options.page ?? settings.android.pageSize);
      const { problems, notes, checked } = alignmentProblems(collectLibs(args[0]), page);
      for (const note of notes) console.log(`[16k] note: ${note}`);
      for (const problem of problems) console.error(`[16k] ${problem}`);
      if (problems.length) { console.error(`[16k] FAIL: ${problems.length} problem(s)`); return 1; }
      console.log(checked ? `[16k] PASS: ${checked} 64-bit native libraries aligned to ${page}` : '[16k] PASS: no 64-bit native libraries to align');
      return 0;
    }
    if (command === 'permissions') {
      if (!args[0]) throw new Error(USAGE);
      const allowFile = options.allow ?? join(root, settings.android.permissionsAllow);
      if (!existsSync(allowFile)) throw new Error(`no allowlist at ${allowFile}`);
      const pageFile = options['privacy-page'] ?? (settings.android.privacyPage ? join(root, settings.android.privacyPage) : null);
      const pageText = pageFile ? readFileSync(pageFile, 'utf8') : null;
      const requested = requestedPermissions(readPermissionSource(args[0]));
      const problems = permissionProblems(requested, parseAllow(readFileSync(allowFile, 'utf8')), pageText);
      for (const problem of problems) console.error(`[permissions] ${problem}`);
      if (problems.length) {
        console.error('[permissions] block an unwanted one in the app config (Expo: android.blockedPermissions; Gradle: tools:node="remove"), or list it and name it on the privacy page');
        return 1;
      }
      console.log(`[permissions] PASS: ${requested.length} requested, every one on the list`);
      return 0;
    }
    if (command === 'bundle-match') {
      if (args.length < 2) throw new Error(USAGE);
      const { problems, notes, compared } = bundleMatchProblems(args[0], args[1], { js: options.js === 'none' ? null : options.js ?? 'assets/index.android.bundle' });
      if (options.env) {
        const config = ['base/assets/app.config'].find((name) => openZip(args[0]).entries.has(name));
        if (!config) problems.push('the bundle has no base/assets/app.config to hold to the environment');
        else problems.push(...checkEmbeddedConfig(JSON.parse(openZip(args[0]).read(config).toString('utf8')), loadTable(root, settings), options.env).map((p) => `the bundle: ${p}`));
      }
      for (const note of notes) console.log(`[aab] note: ${note}`);
      for (const problem of problems) console.error(`[aab] ${problem}`);
      if (problems.length) return 1;
      console.log(`[aab] PASS: the bundle carries the APK's ${compared} checked file(s) byte for byte`);
      return 0;
    }
    throw new Error(USAGE);
  });
}
