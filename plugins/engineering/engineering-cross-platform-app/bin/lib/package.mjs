// Desktop packages: fill a packaging template with an environment's identity, and check a Linux
// package folder or a macOS app bundle before it is signed, notarized or uploaded.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { machoArchs, readElf } from './binary.mjs';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { identity, loadTable } from './env.mjs';
import { readPlist } from './plist.mjs';
import { createFile, lexists } from './safe-write.mjs';

// What each value may hold: these land inside XML, shell strings and installer scripts.
const SHAPES = {
  NAME: /^[A-Za-z0-9][A-Za-z0-9 -]*$/,
  ID: /^[A-Za-z0-9][A-Za-z0-9.-]*$/,
  SCHEME: /^[a-z][a-z0-9+.-]*$/,
  VERSION: /^\d+(\.\d+){1,3}$/,
};
const OTHER = /^[A-Za-z0-9 ._/+-]*$/;

/** The template with every @KEY@ replaced. Throws on a value of the wrong shape or a mark left unfilled. */
export function fillTemplate(text, values) {
  for (const [key, value] of Object.entries(values)) {
    if (!(SHAPES[key] ?? OTHER).test(String(value))) throw new Error(`${key}="${value}" holds characters a package cannot carry safely`);
  }
  const out = text.replace(/@([A-Z][A-Z0-9_]*)@/g, (mark, key) => (Object.hasOwn(values, key) ? String(values[key]) : mark));
  const left = [...new Set([...out.matchAll(/@([A-Z][A-Z0-9_]*)@/g)].map((m) => m[1]))];
  if (left.length) throw new Error(`no value for ${left.join(', ')}`);
  return out;
}

function walkFiles(dir) {
  const out = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      const stat = statSync(full, { throwIfNoEntry: false });
      if (!stat) continue;
      if (stat.isDirectory()) walk(full);
      else out.push({ path: full, stat });
    }
  };
  walk(dir);
  return out;
}

const homeMark = (home) => (home.endsWith('/') ? home : `${home}/`);

/** A Linux package folder: install and uninstall scripts, no unfilled marks, no debug sections, a size cap, the link scheme. */
export function linuxProblems(dir, { maxMiB = null, scheme = null, home = homedir() } = {}) {
  const problems = [];
  for (const script of ['install.sh', 'uninstall.sh']) {
    const path = join(dir, script);
    if (!existsSync(path)) problems.push(`no ${script}`);
    else if (!(statSync(path).mode & 0o111)) problems.push(`${script} is not executable`);
  }
  let total = 0;
  let schemeSeen = false;
  for (const { path, stat } of walkFiles(dir)) {
    const rel = relative(dir, path);
    total += stat.size;
    const bytes = readFileSync(path);
    const text = bytes.toString('latin1');
    if (/\.(sh|desktop|in)$/.test(rel) && /@[A-Z][A-Z0-9_]*@/.test(text)) problems.push(`${rel} has an unfilled @MARK@`);
    if (scheme && text.includes(`x-scheme-handler/${scheme}`)) schemeSeen = true;
    if (bytes.length > 52 && bytes.readUInt32LE(0) === 0x464c457f) {
      try {
        const debug = readElf(bytes).sections.filter((name) => name.startsWith('.debug_'));
        if (debug.length) problems.push(`${rel} keeps debug sections (${debug.slice(0, 3).join(', ')}): strip it`);
      } catch (error) {
        problems.push(`${rel}: ${error.message}`);
      }
      if (text.includes(homeMark(home))) problems.push(`${rel} names the builder's home folder: build with -ffile-prefix-map`);
    }
  }
  if (maxMiB && total > maxMiB * 1024 * 1024) problems.push(`the package is ${(total / 1048576).toFixed(1)} MiB, over the ${maxMiB} MiB cap`);
  if (scheme && !schemeSeen) problems.push(`nothing registers x-scheme-handler/${scheme}: sign-in links will not open the app`);
  return problems;
}

const inside = (base, path) => {
  const rel = relative(base, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

/** Throws when an output outside the project goes through a symlink. The realpath of the nearest
 *  existing folder must match its resolved path, except through links the system owns (uid 0,
 *  such as /var or /tmp on macOS): a cloned repository or another user cannot plant those. */
export function refuseRedirect(full) {
  let near = dirname(full);
  while (!lexists(near)) near = dirname(near);
  let real;
  try { real = realpathSync(near); } catch { throw new Error(`${full} goes through the dangling symlink ${near}: write to the real folder`); }
  if (real === near) return;
  let at = parse(near).root;
  for (const part of relative(at, near).split(sep).filter(Boolean)) {
    at = join(at, part);
    const stat = lstatSync(at);
    if (!stat.isSymbolicLink() || stat.uid === 0) continue;
    throw new Error(`${full} goes through the symlink ${at}: write to the real folder`);
  }
}

/** Writes `--out` as a new file: no link is followed, inside the project or outside it. */
export function writeOut(out, text, root, mode) {
  const full = resolve(out);
  if (lexists(full)) throw new Error(`${out} exists: remove it first`);
  if (inside(resolve(root), full)) createFile(full, text, { root, mode });
  else {
    refuseRedirect(full);
    createFile(full, text, { mode });
  }
}

function codesignEntitlements(app) {
  // An absolute path never starts with "-", so codesign cannot read it as an option.
  const result = spawnSync('codesign', ['-d', '--entitlements', ':-', resolve(app)], { encoding: 'utf8' });
  if (result.error || result.status !== 0 || !result.stdout.includes('<plist')) return null;
  const dir = mkdtempSync(join(tmpdir(), 'xplat-ent-'));
  try {
    createFile(join(dir, 'e.plist'), result.stdout);
    return readPlist(join(dir, 'e.plist'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A macOS app bundle before signing or upload. `store` adds the Mac App Store's rules. */
export function macProblems(app, { version, archs, require = [], store = false, entitlements, allowEntitlements, home = homedir() } = {}) {
  const problems = [];
  const notes = [];
  const plistPath = join(app, 'Contents', 'Info.plist');
  if (!existsSync(plistPath)) return { problems: ['no Contents/Info.plist'], notes };
  const info = readPlist(plistPath);
  if (version && info.CFBundleShortVersionString !== version) problems.push(`CFBundleShortVersionString is ${info.CFBundleShortVersionString}, not ${version}: a stale build`);
  const exe = join(app, 'Contents', 'MacOS', info.CFBundleExecutable ?? '');
  if (!info.CFBundleExecutable || !existsSync(exe)) problems.push('the executable CFBundleExecutable names is not in Contents/MacOS');
  else {
    const bytes = readFileSync(exe);
    try {
      const have = machoArchs(bytes);
      if (archs && have.join(' ') !== [...archs].sort().join(' ')) problems.push(`the executable holds ${have.join(' ')}, not ${[...archs].sort().join(' ')}`);
    } catch (error) {
      problems.push(`the executable: ${error.message}`);
    }
    if (bytes.toString('latin1').includes(homeMark(home))) problems.push('the executable names the builder\'s home folder: build with -ffile-prefix-map and strip -S');
  }
  for (const rel of require) {
    const path = join(app, rel);
    if (!existsSync(path) || statSync(path).size === 0) problems.push(`${rel} is missing or empty`);
  }
  if (!store) return { problems, notes };
  const macos = join(app, 'Contents', 'MacOS');
  const executables = existsSync(macos) ? readdirSync(macos) : [];
  if (executables.length !== 1) problems.push(`Contents/MacOS holds ${executables.length} files; the store build holds one executable`);
  for (const { path, stat } of walkFiles(app)) {
    if ((stat.mode & 0o044) !== 0o044) { problems.push(`${relative(app, path)} is not readable by everyone, and App Store validation refuses that`); break; }
  }
  if (typeof info.ITSAppUsesNonExemptEncryption !== 'boolean') problems.push('Info.plist has no ITSAppUsesNonExemptEncryption: every upload then asks the export question');
  if (!existsSync(join(app, 'Contents', 'embedded.provisionprofile'))) problems.push('no Contents/embedded.provisionprofile');
  const rights = entitlements ? readPlist(entitlements) : codesignEntitlements(app);
  if (!rights) notes.push('entitlements not read: pass --entitlements, or run on a Mac with codesign after signing');
  else {
    if (rights['com.apple.security.app-sandbox'] !== true) problems.push('the entitlements do not turn on com.apple.security.app-sandbox');
    if (rights['com.apple.security.get-task-allow'] === true) problems.push('the entitlements allow a debugger (get-task-allow)');
    if (allowEntitlements) {
      const fixed = ['com.apple.application-identifier', 'com.apple.developer.team-identifier'];
      const extra = Object.keys(rights).filter((key) => !allowEntitlements.includes(key) && !fixed.includes(key));
      if (extra.length) problems.push(`entitlements beyond the reviewed list: ${extra.join(', ')}`);
    }
  }
  return { problems, notes };
}

const USAGE = `usage: xplat-package fill <template> --env <name> --version <x.y.z> [--set KEY=value]... [--out <file>]
       xplat-package linux <package folder> [--max-mib 50] [--scheme <scheme>]
       xplat-package mac <App.app> [--version x.y.z] [--archs arm64,x86_64] [--require <path>]... [--store]
                         [--entitlements <plist>] [--allow-entitlements a,b]`;

export async function main(argv) {
  await run('package', () => {
    const { options, rest: [command, target] } = parseArgs(argv, ['store']);
    if (!target) throw new Error(USAGE);
    const root = findRoot();
    const settings = loadSettings(root);
    if (command === 'fill') {
      const values = {};
      if (options.env) {
        const id = identity(loadTable(root, settings), options.env);
        Object.assign(values, { NAME: id.name, ID: id.desktopId, SCHEME: id.scheme, FILE: id.file });
      }
      if (options.version) values.VERSION = options.version;
      for (const pair of [].concat(options.set ?? [])) {
        const [key, ...value] = pair.split('=');
        values[key] = value.join('=');
      }
      const out = fillTemplate(readFileSync(target, 'utf8'), values);
      if (options.out) {
        writeOut(options.out, out, root, statSync(target).mode);
      } else process.stdout.write(out);
      return 0;
    }
    if (command === 'linux') {
      const problems = linuxProblems(target, { maxMiB: options['max-mib'] ? Number(options['max-mib']) : null, scheme: options.scheme ?? null, home: options.home ?? homedir() });
      for (const problem of problems) console.error(`[package] ${problem}`);
      console.log(problems.length ? `[package] FAIL: ${problems.length} problem(s)` : `[package] PASS: ${target} is ready to archive`);
      return problems.length ? 1 : 0;
    }
    if (command === 'mac') {
      const { problems, notes } = macProblems(target, {
        version: options.version,
        archs: options.archs ? options.archs.split(',') : null,
        require: [].concat(options.require ?? []),
        store: options.store,
        entitlements: options.entitlements,
        allowEntitlements: options['allow-entitlements'] ? options['allow-entitlements'].split(',') : null,
        home: options.home ?? homedir(),
      });
      for (const note of notes) console.log(`[package] note: ${note}`);
      for (const problem of problems) console.error(`[package] ${problem}`);
      console.log(problems.length ? `[package] FAIL: ${problems.length} problem(s)` : `[package] PASS: ${target}${options.store ? ' fits the Mac App Store rules checked here' : ' is ready to sign'}`);
      return problems.length ? 1 : 0;
    }
    throw new Error(USAGE);
  });
}
