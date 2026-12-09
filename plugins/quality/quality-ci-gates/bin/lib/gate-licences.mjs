// gate-licences [--write-notices <file>] [--check-notices <file>] [--repo <dir>] [--config <file>]
//
// Every package the project ships carries a licence it may ship beside. Reads package-lock.json
// (npm's lockfile v2 or v3): each installed package, without dev-only ones unless
// `licences.include_dev`. The licence comes from the lockfile entry, else from the package's own
// package.json under node_modules. A package with no licence found is a finding, never a silent row:
// the list is an obligation. An SPDX expression is parsed (parentheses, AND before OR, WITH) and
// passes when some OR branch has every AND term on `licences.allow`; a malformed one never passes; `licences.exceptions` names a package with the reason it
// may ship anyway. Copyleft is not on the default list, so a copyleft package stops the check until
// someone decides.
//   --write-notices <file>   writes a third-party notices file: each package, version and licence,
//                            the copyright lines and licence texts found in node_modules, texts
//                            stored once. Needs node_modules installed.
//   --check-notices <file>   exits 1 when that file no longer matches what the lockfile ships.
// Exit 0 clean, 1 a finding or stale notices, 2 could not read.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, main, matcher, parseArgs, repoRoot, sayer } from './common.mjs';

const MODULES = 'node_modules/';

/** Installed packages from a lockfile: [{ name, version, licence, at }], sorted by name. */
export function packagesOf(lock, { includeDev = false } = {}) {
  if (!lock?.packages) throw new Error('package-lock.json has no "packages" section (npm 7 or later writes one)');
  const rows = [];
  for (const [at, entry] of Object.entries(lock.packages)) {
    if (!at.includes(MODULES) || entry.link) continue;
    if (!includeDev && (entry.dev || entry.devOptional)) continue;
    const name = entry.name ?? at.slice(at.lastIndexOf(MODULES) + MODULES.length);
    const licence = typeof entry.license === 'string' ? entry.license : entry.license?.type;
    rows.push({ name, version: entry.version ?? '', licence: licence ?? null, at });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Parses an SPDX expression into a tree: { or: [...] }, { and: [...] } or { id, exception }.
 *  AND binds tighter than OR, parentheses group, `<id> WITH <exception>` is one term. Throws on
 *  anything malformed. Operators are matched case-insensitively. */
export function parseSpdx(expression) {
  const tokens = String(expression).match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const op = (word) => tokens[i]?.toUpperCase() === word;
  const fail = (why) => { throw new Error(`${why} in "${expression}"`); };
  const term = () => {
    if (tokens[i] === '(') {
      i += 1;
      const inner = or();
      if (tokens[i] !== ')') fail('a missing )');
      i += 1;
      return inner;
    }
    const id = tokens[i];
    if (!id || id === ')' || ['AND', 'OR', 'WITH'].includes(id.toUpperCase())) fail(`a licence expected at ${id ?? 'the end'}`);
    i += 1;
    if (!op('WITH')) return { id };
    i += 1;
    const exception = tokens[i];
    if (!exception || exception === '(' || exception === ')' || ['AND', 'OR', 'WITH'].includes(exception.toUpperCase())) fail('an exception expected after WITH');
    i += 1;
    return { id, exception };
  };
  const and = () => { const parts = [term()]; while (op('AND')) { i += 1; parts.push(term()); } return parts.length > 1 ? { and: parts } : parts[0]; };
  const or = () => { const parts = [and()]; while (op('OR')) { i += 1; parts.push(and()); } return parts.length > 1 ? { or: parts } : parts[0]; };
  const tree = or();
  if (i !== tokens.length) fail(`unexpected ${tokens[i]}`);
  return tree;
}

/** Whether an SPDX expression is allowed: some OR branch has every AND term on the list. A term
 *  `X WITH Y` passes when that pair or X alone is listed: an exception only adds permission. A
 *  malformed expression is never allowed. */
export function allowed(expression, allow) {
  const set = new Set(allow);
  let tree;
  try { tree = parseSpdx(expression); } catch { return false; }
  const ok = (node) => {
    if (node.or) return node.or.some(ok);
    if (node.and) return node.and.every(ok);
    return set.has(node.id) || (node.exception !== undefined && set.has(`${node.id} WITH ${node.exception}`));
  };
  return ok(tree);
}

/** Findings for a list of packages. */
export function licenceProblems(rows, { allow, exceptions }) {
  const excepted = matcher(Object.keys(exceptions));
  return rows.filter((r) => !excepted(r.name)).flatMap((r) => {
    if (!r.licence) return [`${r.name}@${r.version}: no licence found: read it, then name it in licences.exceptions with the reason`];
    if (!allowed(r.licence, allow)) return [`${r.name}@${r.version}: ${r.licence} is not on licences.allow`];
    return [];
  });
}

const HOLDER = /^\s*(?:\/\/+|#+|\*+)?\s*(copyright\s*(\(c\)|©|\d)|(\(c\)|©)\s*(\d|copyright\b))/i;

function licenceText(dir) {
  if (!existsSync(dir)) return null;
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(f));
  return file ? readFileSync(path.join(dir, file), 'utf8') : null;
}

/** The notices file's text for these packages. */
export function noticesText(rows, repo) {
  const texts = new Map();
  const blocks = rows.map((r) => {
    const text = licenceText(path.join(repo, r.at));
    const lines = [`## ${r.name} ${r.version}`, '', `Licence: ${r.licence ?? 'unknown'}`];
    if (text) {
      const holders = [...new Set(text.split('\n').filter((l) => HOLDER.test(l)).map((l) => l.trim()))];
      for (const h of holders) lines.push(`${h}  `);
      const body = text.split('\n').filter((l) => !HOLDER.test(l)).join('\n').trim();
      const id = createHash('sha256').update(body.replace(/\s+/g, ' ')).digest('hex').slice(0, 12);
      texts.set(id, body);
      lines.push(`Text: [${id}](#text-${id})`);
    }
    return lines.join('\n');
  });
  const appendix = [...texts].sort(([a], [b]) => a.localeCompare(b)).map(([id, body]) => `### text-${id}\n\n\`\`\`\n${body}\n\`\`\``);
  return ['# Third-party notices', '', 'Generated by gate-licences from package-lock.json. Do not edit by hand.', '', ...blocks.flatMap((b) => [b, '']),
    '## Licence texts', '', ...appendix.flatMap((a) => [a, ''])].join('\n');
}

export const cli = (argv) => main('gate-licences', () => {
  const say = sayer('gate-licences');
  const { flags } = parseArgs(argv, ['repo', 'config', 'write-notices', 'check-notices']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const config = loadConfig(repo, flags.config).licences;
  const lockFile = path.join(repo, 'package-lock.json');
  if (!existsSync(lockFile)) { say('no package-lock.json: nothing to check'); return 0; }
  const rows = packagesOf(JSON.parse(readFileSync(lockFile, 'utf8')), { includeDev: config.include_dev });
  for (const r of rows) {
    if (r.licence) continue;
    const own = path.join(repo, r.at, 'package.json');
    if (existsSync(own)) { const l = JSON.parse(readFileSync(own, 'utf8')).license; r.licence = typeof l === 'string' ? l : l?.type ?? null; }
  }
  const problems = licenceProblems(rows, config);
  for (const p of problems) say(`FAIL ${p}`);
  let status = problems.length ? 1 : 0;
  if (flags['write-notices']) {
    writeFileSync(path.resolve(repo, flags['write-notices']), noticesText(rows, repo));
    say(`notices written for ${rows.length} package(s): ${flags['write-notices']}`);
  }
  if (flags['check-notices']) {
    const at = path.resolve(repo, flags['check-notices']);
    const have = existsSync(at) ? readFileSync(at, 'utf8') : '';
    if (have !== noticesText(rows, repo)) { say(`FAIL ${flags['check-notices']} does not match what the lockfile ships: run gate-licences --write-notices ${flags['check-notices']}`); status = 1; }
  }
  if (!status) say(`${rows.length} package(s), every licence allowed`);
  return status;
});
