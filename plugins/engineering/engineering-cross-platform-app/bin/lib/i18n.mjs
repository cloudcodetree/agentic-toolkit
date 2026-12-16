// Translation files keyed by their English: <locales>/<tag>/<namespace>.json, a counted line as its
// plural forms, <tag>/overrides.json a person's corrections. `check` holds every language to the
// English, `extract` writes the English from the code's t() and tn() calls, `literals` finds words
// that reach the screen without passing through t().
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { safeWrite } from './safe-write.mjs';
import { sourceFiles } from './structure.mjs';

const OVERRIDES = 'overrides.json';
const CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const MARKUP = /<\/?[a-zA-Z][^>]*>/;
const length = (text) => [...text].length;

/** The `{{names}}` a line fills, each once, sorted. */
export function placeholders(line) {
  return [...new Set([...line.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort();
}
const same = (a, b, skip) => placeholders(a).filter((n) => n !== skip).join() === placeholders(b).filter((n) => n !== skip).join();
const hasWords = (text) => /\p{L}/u.test(text.replace(/\{\{\w+\}\}/g, ''));

export function languageTags(dir, source = 'en') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => name !== source && !name.startsWith('.') && statSync(join(dir, name)).isDirectory()).sort();
}

/** One language's namespaces: Map of namespace to dictionary. Pushes a problem for a file that is not JSON. */
export function readLocale(dir, tag, problems = []) {
  const map = new Map();
  const folder = join(dir, tag);
  if (!existsSync(folder)) return map;
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith('.json') || name === OVERRIDES) continue;
    try {
      map.set(name.slice(0, -5), JSON.parse(readFileSync(join(folder, name), 'utf8')));
    } catch (error) {
      problems.push(`${tag}/${name} is not JSON: ${error.message}`);
    }
  }
  return map;
}

function readOverrides(dir, tag, problems) {
  const path = join(dir, tag, OVERRIDES);
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problems.push(`${tag}/${OVERRIDES} is not JSON: ${error.message}`);
    return {};
  }
}

/** One translated form against its English: markup, kept names, budget, left in English, length. */
function checkForm(where, en, form, ctx, problems, flags) {
  if (MARKUP.test(form) && !MARKUP.test(en)) problems.push(`${where}: adds markup`);
  for (const term of ctx.keep) if (en.includes(term) && !form.includes(term)) problems.push(`${where}: changes the kept name "${term}"`);
  if (ctx.budget && length(form) > ctx.budget) problems.push(`${where}: ${length(form)} characters, over its budget of ${ctx.budget}`);
  if (form.trim() === en.trim() && hasWords(en)) {
    if (en.trim().split(/\s+/).length >= 3) problems.push(`${where}: left in English`);
    else flags.push(`${where}: same as English`);
  }
  if (length(en) >= 4 && length(form) > ctx.lengthFlag * length(en)) flags.push(`${where}: over ${ctx.lengthFlag} times the English`);
}

/** Every way one line of `tag` disagrees with its English. */
export function checkEntry(where, key, en, got, tag, ctx, problems, flags) {
  if (typeof en === 'string') {
    if (typeof got !== 'string') { problems.push(`${where}: "${key}" is a counted line where English has a line`); return; }
    if (!same(en, got)) problems.push(`${where}: "${key}" has placeholders [${placeholders(got)}] where English has [${placeholders(en)}]`);
    checkForm(`${where}: "${key}"`, en, got, ctx, problems, flags);
    return;
  }
  if (!got || typeof got !== 'object') { problems.push(`${where}: "${key}" is a line where English has a counted line`); return; }
  for (const category of new Intl.PluralRules(tag).resolvedOptions().pluralCategories) {
    if (typeof got[category] !== 'string') problems.push(`${where}: "${key}" has no "${category}" form, which ${tag} needs`);
  }
  for (const [category, form] of Object.entries(got)) {
    if (!CATEGORIES.includes(category)) { problems.push(`${where}: "${key}" has an unknown form "${category}"`); continue; }
    if (typeof form !== 'string') continue;
    if (!same(en.other, form, 'count')) problems.push(`${where}: "${key}" ${category} form has placeholders [${placeholders(form)}] where English has [${placeholders(en.other)}]`);
    checkForm(`${where}: "${key}" ${category}`, en.other, form, ctx, problems, flags);
  }
}

/** Every disagreement between the languages and the English: { problems, flags }. */
export function checkLocales(dir, { source = 'en', tags, complete = false, keep = [], budgets = {}, lengthFlag = 2.5 } = {}) {
  const problems = [];
  const flags = [];
  if (!existsSync(join(dir, source))) return { problems: [`no ${source} folder in ${dir}`], flags };
  const en = readLocale(dir, source, problems);
  const englishKeys = new Map();
  for (const [namespace, dictionary] of en) {
    for (const [key, entry] of Object.entries(dictionary)) {
      englishKeys.set(key, entry);
      if (typeof entry === 'string') continue;
      if (!entry || typeof entry.other !== 'string' || typeof entry.one !== 'string') problems.push(`${source}/${namespace}: "${key}" is a counted line without "one" and "other"`);
    }
  }
  for (const tag of tags ?? languageTags(dir, source)) {
    const lang = readLocale(dir, tag, problems);
    for (const [namespace, dictionary] of lang) {
      const english = en.get(namespace) ?? {};
      for (const [key, got] of Object.entries(dictionary)) {
        if (!(key in english)) { problems.push(`${tag}/${namespace}: "${key}" is not an English key there (run xplat-i18n extract)`); continue; }
        const ctx = { keep, budget: budgets[key], lengthFlag };
        checkEntry(`${tag}/${namespace}`, key, english[key], got, tag, ctx, problems, flags);
      }
    }
    const overrides = readOverrides(dir, tag, problems);
    for (const [key, got] of Object.entries(overrides)) {
      if (!englishKeys.has(key)) problems.push(`${tag}/overrides: "${key}" overrides a key the code no longer asks for`);
      else if (typeof englishKeys.get(key) === 'string' && !same(englishKeys.get(key), got)) problems.push(`${tag}/overrides: "${key}" has placeholders [${placeholders(got)}] where English has [${placeholders(englishKeys.get(key))}]`);
    }
    if (!complete) continue;
    for (const [namespace, dictionary] of en) {
      const have = lang.get(namespace) ?? {};
      const missing = Object.keys(dictionary).filter((key) => !(key in have) && !(key in overrides)).sort();
      if (missing.length) problems.push(`${tag}/${namespace}: ${missing.length} key(s) missing, first "${missing[0]}"`);
    }
  }
  return { problems, flags };
}

const QUOTED = String.raw`('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\`(?:[^\`\\$]|\\.)*\`)`;
const T_CALL = new RegExp(String.raw`(?<![\w.$])t\(\s*(?:${QUOTED}\s*[,)])?`, 'g');
const TN_CALL = new RegExp(String.raw`(?<![\w.$])tn\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*${QUOTED}\s*,\s*${QUOTED}`, 'g');
const unquote = (quoted) => quoted.slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t' }[c] ?? c));

/** The t() and tn() calls in one file, comments aside: `entries` ({ key, one?, line }) and `dynamic` lines whose key is not a literal. */
export function extractCalls(source) {
  const text = scanStrings(source).code;
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  const entries = [];
  const dynamic = [];
  for (const match of text.matchAll(T_CALL)) {
    if (match[1] !== undefined) entries.push({ key: unquote(match[1]), line: lineAt(match.index) });
    else dynamic.push(lineAt(match.index));
  }
  for (const match of text.matchAll(TN_CALL)) entries.push({ key: unquote(match[2]), one: unquote(match[1]), line: lineAt(match.index) });
  return { entries, dynamic };
}

/** The English the code asks for: Map of namespace to dictionary, plus warnings. */
export function extractTree(root, settings) {
  const roots = [...settings.i18n.roots].sort((a, b) => b.dir.length - a.dir.length);
  const seen = new Set();
  const english = new Map();
  const warnings = [];
  for (const { dir, namespace } of roots) {
    for (const file of sourceFiles(join(root, dir), settings)) {
      if (seen.has(file)) continue;
      seen.add(file);
      const { entries, dynamic } = extractCalls(readFileSync(file, 'utf8'));
      for (const line of dynamic) warnings.push(`${relative(root, file)}:${line}: t() with a key that is not a literal; the extractor cannot see it`);
      const dictionary = english.get(namespace) ?? {};
      for (const entry of entries) {
        const value = entry.one === undefined ? entry.key : { one: entry.one, other: entry.key };
        const before = dictionary[entry.key];
        if (before !== undefined && typeof before !== typeof value) warnings.push(`${relative(root, file)}:${entry.line}: "${entry.key}" is both a line and a counted line`);
        dictionary[entry.key] = value;
      }
      if (Object.keys(dictionary).length) english.set(namespace, dictionary);
    }
  }
  return { english, warnings };
}

const sortedText = (dictionary) => `${JSON.stringify(Object.fromEntries(Object.keys(dictionary).sort().map((k) => [k, dictionary[k]])), null, 2)}\n`;

const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/** `name` when it is one plain file or folder name: no separator, no leading dot. */
export function plainName(name, what) {
  if (typeof name !== 'string' || !PLAIN_NAME.test(name)) throw new Error(`${what} ${JSON.stringify(name)} is not a plain name (letters, digits, ".", "_", "-"; no "/" and no leading ".")`);
  return name;
}

/** `path` resolved against `base`, when it stays inside `base` and nothing between them is a symlink,
 *  so its real path is inside `base` too. Throws otherwise. */
export function insideBase(base, path, what) {
  const full = resolve(base, path);
  const rel = relative(resolve(base), full);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`${what} ${path} is outside the project (${base})`);
  let at = resolve(base);
  for (const part of rel.split(sep).filter(Boolean)) {
    at = join(at, part);
    let stat;
    try {
      stat = lstatSync(at);
    } catch {
      break;
    }
    if (stat.isSymbolicLink()) throw new Error(`${what} ${path} goes through the symlink ${at}; point the setting at the real folder inside the project`);
  }
  return full;
}

/** Writes the English files, and drops the keys the code no longer asks for from every language.
 *  Every path it would touch is checked first: nothing is written through a symlink or outside `dir`. */
export function writeExtraction(dir, source, english) {
  plainName(source, 'the source language');
  for (const namespace of english.keys()) plainName(namespace, 'the namespace');
  const folder = insideBase(dir, source, 'the source folder');
  const plan = [];
  if (existsSync(folder)) {
    for (const name of readdirSync(folder)) {
      if (name.endsWith('.json') && name !== OVERRIDES && !english.has(name.slice(0, -5))) plan.push({ path: join(folder, name), change: `${source}/${name} removed` });
    }
  }
  for (const [namespace, dictionary] of english) {
    const path = join(folder, `${namespace}.json`);
    const text = sortedText(dictionary);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) plan.push({ path, text, change: `${source}/${namespace}.json written` });
  }
  for (const tag of languageTags(dir, source)) {
    for (const [namespace, dictionary] of readLocale(dir, tag)) {
      const keep = english.get(namespace) ?? {};
      const kept = Object.fromEntries(Object.entries(dictionary).filter(([key]) => key in keep));
      const dropped = Object.keys(dictionary).length - Object.keys(kept).length;
      if (!dropped) continue;
      plan.push({ path: join(dir, tag, `${namespace}.json`), text: Object.keys(kept).length ? sortedText(kept) : undefined, change: `${tag}/${namespace}.json: ${dropped} key(s) the code dropped` });
    }
  }
  for (const { path } of plan) insideBase(dir, relative(dir, path), 'the translation file');
  mkdirSync(folder, { recursive: true });
  for (const { path, text } of plan) {
    if (text === undefined) rmSync(path);
    else safeWrite(path, text);
  }
  return plan.map(({ change }) => change);
}

/** What the English files lack or hold beyond the extraction, one line each. */
export function extractionDrift(dir, source, english) {
  const drift = [];
  const onDisk = readLocale(dir, source);
  for (const [namespace, dictionary] of english) {
    const have = onDisk.get(namespace) ?? {};
    for (const key of Object.keys(dictionary)) if (JSON.stringify(have[key]) !== JSON.stringify(dictionary[key])) drift.push(`${source}/${namespace}: "${key}" ${key in have ? 'changed' : 'missing'}`);
    for (const key of Object.keys(have)) if (!(key in dictionary)) drift.push(`${source}/${namespace}: "${key}" no longer asked for`);
  }
  for (const namespace of onDisk.keys()) if (!english.has(namespace)) drift.push(`${source}/${namespace}.json: no code asks for it`);
  return drift;
}

// ---- literals: words on screen that skip t() ----

const USER_FACING = String.raw`(?:accessibilityLabel|aria-label|placeholder|title|label|hint|message|text|subtitle|caption|description|tooltip|alt|\w+(?:Label|Title|Hint|Text|Message))`;
const PROP_BEFORE = new RegExp(String.raw`\b${USER_FACING}\s*[=:]\s*\{?\s*$`);
const SAID_BEFORE = /\b(?:announce|alert|toast\w*|notify|setError|setMessage|setNote|setStatus|showError|showMessage)\s*\(\s*$/;
const QUIET_BEFORE = /(?:\bimport\s*\(?|\bfrom|\brequire\s*\(|\bconsole\.\w+\s*\(|(?<![\w.$])tn?\(\s*|(?<![\w.$])tn\([^()]*,\s*|\[|\bcase|\b(?:key|id|\w+Id|\w+ID|className|style|href|src|type|role|testID|data-\w+)\s*=\s*\{?)\s*$/;
const SENTENCE = /^[A-Z][\p{L}0-9’'-]*[,:]? [A-Za-z$]/u;
const SLUG = /^[a-z0-9][a-z0-9._:/-]*$/;

/** The source three ways: `code` with comments blanked, `masked` with string bodies blanked too
 *  (lengths and newlines kept), and each string with its place. */
export function scanStrings(text) {
  const masked = text.split('');
  const code = text.split('');
  const strings = [];
  const blank = (from, to, both = false) => {
    for (let k = from; k < to; k += 1) {
      if (masked[k] === '\n') continue;
      masked[k] = ' ';
      if (both) code[k] = ' ';
    }
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') { const end = text.indexOf('\n', i); const stop = end === -1 ? text.length : end; blank(i, stop, true); i = stop; continue; }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); const stop = end === -1 ? text.length : end + 2; blank(i, stop, true); i = stop; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      let body = '';
      let depth = 0;
      while (j < text.length) {
        const d = text[j];
        if (d === '\\') { body += text.slice(j, j + 2); j += 2; continue; }
        if (c === '`' && d === '$' && text[j + 1] === '{' && depth === 0) { depth = 1; body += '{}'; j += 2; continue; }
        if (depth > 0) { if (d === '{') depth += 1; else if (d === '}') depth -= 1; j += 1; continue; }
        if (d === c) break;
        if (d === '\n' && c !== '`') break;
        body += d;
        j += 1;
      }
      strings.push({ start: i, end: j + 1, text: body.replace(/\\(.)/g, '$1') });
      blank(i + 1, j);
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return { code: code.join(''), masked: masked.join(''), strings };
}

const JSX_TAG = /^<\/?[A-Za-z][\w.:-]*(\s[^<>]*)?\/?$|^<\/?$/;

/** Each bare literal in a file: { line, text, why }. `allow` is a list of RegExps. */
export function findLiterals(text, fileName, allow = []) {
  const { masked, strings } = scanStrings(text);
  const lines = text.split('\n');
  const findings = [];
  const lineAt = (index) => text.slice(0, index).split('\n').length;
  const report = (index, raw, why) => {
    const words = raw.replace(/\s+/g, ' ').trim();
    if (!/\p{L}{2,}/u.test(words) || (why !== 'jsx-text' && SLUG.test(words))) return;
    if (allow.some((pattern) => pattern.test(words))) return;
    const line = lineAt(index);
    if (lines[line - 1]?.includes('i18n-ignore')) return;
    findings.push({ line, text: words, why });
  };
  for (const { start, end, text: body } of strings) {
    const before = masked.slice(Math.max(0, start - 80), start);
    const after = masked.slice(end, end + 40);
    const objectKey = /^\s*:/.test(after) && !/\?\s*$/.test(before);
    if (QUIET_BEFORE.test(before) || objectKey) continue;
    if (PROP_BEFORE.test(before)) report(start, body, 'prop');
    else if (SAID_BEFORE.test(before)) report(start, body, 'said');
    else if (/\?\?\s*$/.test(before) && (/^[A-Z]/.test(body) || /\s/.test(body.trim()))) report(start, body, 'fallback');
    else if (SENTENCE.test(body.trim())) report(start, body, 'sentence');
  }
  if (/\.(tsx|jsx)$/.test(fileName)) {
    for (const match of masked.matchAll(/>([^<>{}]+)(?=<|\{)/g)) {
      const close = match.index;
      const open = masked.lastIndexOf('<', close);
      if (open === -1 || !JSX_TAG.test(masked.slice(open, close))) continue;
      const body = match[1];
      if (/[;=]|&&|\|\|/.test(body) || /^\s*\(/.test(body)) continue;
      const lead = body.length - body.trimStart().length;
      report(close + 1 + lead, text.slice(close + 1, close + 1 + body.length), 'jsx-text');
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

const USAGE = `usage: xplat-i18n check [--complete]
       xplat-i18n extract [--check]
       xplat-i18n literals [<folder>...] [--list] [--strict]`;

export async function main(argv) {
  await run('i18n', () => {
    const { options, rest: [command, ...args] } = parseArgs(argv, ['complete', 'check', 'list', 'strict']);
    const root = findRoot();
    const settings = loadSettings(root);
    const i18n = settings.i18n;
    const dir = insideBase(root, i18n.locales, 'i18n.locales');
    const source = plainName(i18n.source ?? 'en', 'i18n.source');
    for (const { namespace } of i18n.roots) plainName(namespace, 'the i18n.roots namespace');
    if (command === 'check') {
      const budgets = i18n.budgets ? JSON.parse(readFileSync(join(root, i18n.budgets), 'utf8')) : {};
      const { problems, flags } = checkLocales(dir, { source, complete: options.complete, keep: i18n.keep ?? [], budgets, lengthFlag: i18n.lengthFlag ?? 2.5 });
      for (const flag of flags) console.log(`[i18n] flag: ${flag}`);
      for (const problem of problems) console.error(`[i18n] ${problem}`);
      const tags = languageTags(dir, source);
      console.log(problems.length ? `[i18n] FAIL: ${problems.length} problem(s)` : `[i18n] PASS: ${tags.length} language(s) agree with ${source}${options.complete ? ', none missing a line' : ''}`);
      return problems.length ? 1 : 0;
    }
    if (command === 'extract') {
      const { english, warnings } = extractTree(root, settings);
      for (const warning of warnings) console.log(`[i18n] warning: ${warning}`);
      if (options.check) {
        const drift = extractionDrift(dir, source, english);
        for (const line of drift) console.error(`[i18n] ${line}`);
        console.log(drift.length ? `[i18n] FAIL: the ${source} files are not what the code asks for: run xplat-i18n extract` : `[i18n] PASS: the ${source} files match the code`);
        return drift.length ? 1 : 0;
      }
      const changes = writeExtraction(dir, source, english);
      for (const change of changes) console.log(`[i18n] ${change}`);
      const keys = [...english.values()].reduce((n, d) => n + Object.keys(d).length, 0);
      console.log(`[i18n] ${keys} key(s) in ${english.size} namespace(s)${changes.length ? '' : ', nothing changed'}`);
      return 0;
    }
    if (command === 'literals') {
      const allow = (i18n.allow ?? []).map((pattern) => new RegExp(pattern, 'u'));
      const folders = args.length ? args : i18n.roots.map((r) => r.dir);
      const list = options.list || options.strict;
      let count = 0;
      for (const folder of folders) {
        for (const file of sourceFiles(join(root, folder), settings)) {
          for (const finding of findLiterals(readFileSync(file, 'utf8'), file, allow)) {
            count += 1;
            if (list) console.log(`${relative(root, file)}:${finding.line}  ${finding.text}  (${finding.why})`);
          }
        }
      }
      console.log(`[i18n] ${count} bare literal(s)${options.strict ? '' : ' (not blocking: --list names them, --strict blocks)'}`);
      return options.strict && count ? 1 : 0;
    }
    throw new Error(USAGE);
  });
}
