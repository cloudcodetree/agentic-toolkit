// The monorepo's shape and the lines that keep it honest: every app and shared library is a
// workspace, every app has a host folder with the same files and exports as the others, and shared
// code imports nothing it must not.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { loadTable, validateTable } from './env.mjs';

/** Source files under `dir`, skipping the folders the settings name and type declarations. */
export function sourceFiles(dir, settings) {
  const out = [];
  if (!existsSync(dir)) return out;
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      if (statSync(full).isDirectory()) {
        if (!settings.skipDirs.includes(name)) walk(full);
      } else if (settings.sourceExtensions.includes(extname(name)) && !name.endsWith('.d.ts')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

const IMPORT = /(?:\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?|\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

/** Each import specifier in `text` with its line. */
export function importsOf(text) {
  const out = [];
  for (const match of text.matchAll(IMPORT)) {
    out.push({ spec: match[1], line: text.slice(0, match.index).split('\n').length });
  }
  return out;
}

/** Every boundary a file breaks: `file:line  what  (why)`. */
export function boundaryProblems(root, settings) {
  const problems = [];
  for (const rule of settings.boundaries ?? []) {
    const forbidImports = (rule.forbidImports ?? []).map((p) => new RegExp(p));
    const allowImports = (rule.allowImports ?? []).map((p) => new RegExp(p));
    const forbidText = (rule.forbidText ?? []).map((p) => new RegExp(p));
    const forbidPaths = (rule.forbidPaths ?? []).map((p) => normalize(p));
    for (const file of sourceFiles(join(root, rule.files), settings)) {
      const rel = relative(root, file);
      const text = readFileSync(file, 'utf8');
      const lines = text.split('\n');
      const ignored = (line) => /xplat-ignore/.test(lines[line - 1] ?? '');
      for (const { spec, line } of importsOf(text)) {
        if (ignored(line) || allowImports.some((p) => p.test(spec))) continue;
        const banned = forbidImports.find((p) => p.test(spec));
        if (banned) { problems.push(`${rel}:${line}  imports ${spec}  (${rule.why ?? rule.files})`); continue; }
        if (spec.startsWith('.')) {
          const target = relative(root, join(dirname(file), spec));
          if (forbidPaths.some((p) => target === p.replace(/[\\/]$/, '') || target.startsWith(p.endsWith(sep) ? p : p + sep))) {
            problems.push(`${rel}:${line}  reaches ${target}  (${rule.why ?? rule.files})`);
          }
        }
      }
      lines.forEach((content, index) => {
        if (ignored(index + 1)) return;
        const hit = forbidText.find((p) => p.test(content));
        if (hit) problems.push(`${rel}:${index + 1}  uses ${hit.source.replaceAll('\\', '')}  (${rule.why ?? rule.files})`);
      });
    }
  }
  return problems;
}

/** The names a module exports, sorted: declarations, `export { a, b as c }`, `default`, and `* from`. */
export function exportsOf(text) {
  const names = new Set();
  for (const match of text.matchAll(/\bexport\s+(?:declare\s+)?(default\s+)?(?:async\s+)?(?:abstract\s+)?(function\*?|const|let|var|class|interface|type|enum|namespace)?\s*([A-Za-z_$][\w$]*)?/g)) {
    if (match[1]) names.add('default');
    else if (match[2] && match[3]) names.add(match[3]);
  }
  for (const match of text.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of match[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      names.add(part.split(/\s+as\s+/).pop().replace(/^type\s+/, ''));
    }
  }
  for (const match of text.matchAll(/\bexport\s+\*\s+(?:as\s+(\w+)\s+)?from\s+['"]([^'"]+)['"]/g)) names.add(match[1] ?? `* from ${match[2]}`);
  return [...names].sort();
}

/** Host files by name without extension, for one app. */
function hostFiles(root, app, settings) {
  const dir = join(root, app, settings.hostDir);
  const out = new Map();
  for (const file of sourceFiles(dir, settings)) {
    const rel = relative(dir, file);
    out.set(rel.slice(0, -extname(rel).length), file);
  }
  return out;
}

/** Every way the apps' host folders differ in file names or exports, against the first app. */
export function twinProblems(root, settings) {
  const apps = settings.apps.filter((app) => existsSync(join(root, app)));
  if (apps.length < 2) return [];
  const [first, ...others] = apps;
  const base = hostFiles(root, first, settings);
  const problems = [];
  for (const app of others) {
    const own = hostFiles(root, app, settings);
    for (const name of base.keys()) if (!own.has(name)) problems.push(`${app}/${settings.hostDir}: no ${name} (${first} has one)`);
    for (const name of own.keys()) if (!base.has(name)) problems.push(`${app}/${settings.hostDir}: ${name} has no twin in ${first}`);
    for (const [name, file] of own) {
      if (!base.has(name)) continue;
      const want = exportsOf(readFileSync(base.get(name), 'utf8'));
      const have = exportsOf(readFileSync(file, 'utf8'));
      const missing = want.filter((n) => !have.includes(n));
      const extra = have.filter((n) => !want.includes(n));
      if (missing.length) problems.push(`${app}/${settings.hostDir}/${name}: lacks ${missing.join(', ')} (${first} exports it)`);
      if (extra.length) problems.push(`${app}/${settings.hostDir}/${name}: exports ${extra.join(', ')}, which ${first} does not`);
    }
  }
  return problems;
}

const covers = (pattern, path) => (pattern.endsWith('/*') ? dirname(path) === pattern.slice(0, -2) : pattern === path);

/** The layout: root workspaces, a package.json per app and library, a host folder per app, the
 *  environments table and the source language's locale folder. */
export function layoutProblems(root, settings) {
  const problems = [];
  const pkgPath = join(root, 'package.json');
  if (!existsSync(pkgPath)) return ['no package.json at the root'];
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const workspaces = Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages ?? [];
  for (const folder of [...settings.apps, ...settings.libs]) {
    if (!existsSync(join(root, folder))) { problems.push(`${folder} does not exist (list only what the project has in the settings file)`); continue; }
    if (!existsSync(join(root, folder, 'package.json'))) problems.push(`${folder} has no package.json`);
    if (!workspaces.some((pattern) => covers(pattern, folder))) problems.push(`${folder} is not in the root package.json workspaces`);
  }
  for (const app of settings.apps) {
    if (existsSync(join(root, app)) && !existsSync(join(root, app, settings.hostDir))) problems.push(`${app} has no ${settings.hostDir}/ folder`);
  }
  try {
    problems.push(...validateTable(loadTable(root, settings)).map((p) => `${settings.environments}: ${p}`));
  } catch (error) {
    problems.push(error.message);
  }
  if (settings.i18n?.locales && !existsSync(join(root, settings.i18n.locales, settings.i18n.source ?? 'en'))) {
    problems.push(`no ${settings.i18n.locales}/${settings.i18n.source ?? 'en'} folder`);
  }
  return problems;
}

const USAGE = 'usage: xplat-structure [layout|boundaries|twins|all]';

export async function main(argv) {
  await run('structure', () => {
    const { rest: [what = 'all'] } = parseArgs(argv);
    if (!['layout', 'boundaries', 'twins', 'all'].includes(what)) throw new Error(USAGE);
    const root = findRoot();
    const settings = loadSettings(root);
    const parts = what === 'all' ? ['layout', 'boundaries', 'twins'] : [what];
    const check = { layout: layoutProblems, boundaries: boundaryProblems, twins: twinProblems };
    let failed = 0;
    for (const part of parts) {
      const problems = check[part](root, settings);
      for (const problem of problems) console.error(`[structure] ${part}: ${problem}`);
      console.log(`[structure] ${part}: ${problems.length ? `FAIL, ${problems.length} problem(s)` : 'PASS'}`);
      failed += problems.length;
    }
    if (!settings.fromFile) console.log('[structure] note: no .claude/engineering-cross-platform-app.json, so the defaults were used');
    return failed ? 1 : 0;
  });
}
