// What a built export must never carry: another environment's hosts or link scheme, a script
// loaded from the network, the builder's home folder, a secret-shaped value, and any pattern the
// project forbids (a paid feature's endpoint in a free build, a debug flag).
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { identity, loadTable } from './env.mjs';

// A file larger than one chunk is read in pieces that share OVERLAP_BYTES, so any hit up to 1 MiB
// long is seen whole in at least one piece.
const CHUNK_BYTES = 16 * 1024 * 1024;
const OVERLAP_BYTES = 1024 * 1024;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Built from parts so this file is not itself secret-shaped.
const KEY_HEADER = new RegExp(['-----BEGIN', ' (?:[A-Z]+ )?PRIVATE', ' KEY-----'].join(''));
export const DEFAULT_SECRET_PREFIXES = [['sk', 'live'].join('_') + '_', ['sb', 'secret'].join('_') + '_', ['gh', 'p_'].join(''), ['xox', 'b-'].join(''), ['AK', 'IA'].join('')];
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;

/** A JWT is safe to ship only when its payload says a public role. */
function riskyJwt(payload) {
  try {
    const claims = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return !(claims && ['anon', 'public'].includes(claims.role));
  } catch {
    return false;
  }
}

/** The rules for one scan: [{ label, test(text) }]. */
export function buildRules({ forbid = [], otherHosts = [], otherSchemes = [], home = homedir(), secretPrefixes = DEFAULT_SECRET_PREFIXES } = {}) {
  const rules = [];
  for (const { label, pattern } of forbid) rules.push({ label, re: new RegExp(pattern) });
  for (const host of otherHosts) rules.push({ label: `another environment's host ${host}`, re: new RegExp(`(?<![\\w.-])${escape(host)}(?![\\w-])`) });
  for (const scheme of otherSchemes) rules.push({ label: `another environment's link scheme ${scheme}://`, re: new RegExp(`(?<![\\w+.-])${escape(scheme)}://`) });
  if (home) rules.push({ label: 'the builder\'s home folder', re: new RegExp(escape(home.endsWith('/') || home.endsWith('\\') ? home : `${home}/`)) });
  rules.push({ label: 'a private key', re: KEY_HEADER });
  for (const prefix of secretPrefixes) rules.push({ label: `a value shaped like a secret (${prefix}...)`, re: new RegExp(`(?<![A-Za-z0-9])${escape(prefix)}[A-Za-z0-9_-]{8,}`) });
  rules.push({ label: 'a token that is not a public role', test: (text) => [...text.matchAll(JWT)].some((m) => riskyJwt(m[1])) });
  return rules;
}

const REMOTE_SCRIPT = /<script[^>]+src\s*=\s*["']?(?:https?:)?\/\//i;

/** Calls `each(text)` over the whole file, `chunkBytes` at a time, each piece starting with the
 *  last `overlap` bytes of the one before, so a match shorter than `overlap` is never cut in two. */
function readInChunks(path, size, { chunkBytes, overlap }, each) {
  if (size <= chunkBytes) { each(readFileSync(path).toString('latin1')); return; }
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(chunkBytes);
    let carry = 0;
    let position = 0;
    for (;;) {
      const read = readSync(fd, buf, carry, chunkBytes - carry, position);
      position += read;
      const filled = carry + read;
      each(buf.toString('latin1', 0, filled));
      if (filled < chunkBytes || position >= size) break;
      buf.copy(buf, 0, chunkBytes - overlap, chunkBytes);
      carry = overlap;
    }
  } finally {
    closeSync(fd);
  }
}

/** Every hit in the folder: `file: label`. Files of any size are read whole, in overlapping chunks. */
export function scanFolder(dir, rules, { chunkBytes = CHUNK_BYTES, overlap = OVERLAP_BYTES } = {}) {
  if (!(overlap > 0 && chunkBytes > overlap)) throw new Error(`the chunk (${chunkBytes} bytes) must be larger than its overlap (${overlap} bytes)`);
  const hits = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      const stat = statSync(full);
      if (stat.isDirectory()) { walk(full); continue; }
      const rel = relative(dir, full);
      const found = new Set();
      const html = /\.html?$/i.test(name);
      readInChunks(full, stat.size, { chunkBytes, overlap }, (text) => {
        for (const rule of rules) {
          if (!found.has(rule.label) && (rule.re ? rule.re.test(text) : rule.test(text))) found.add(rule.label);
        }
        if (html && REMOTE_SCRIPT.test(text)) found.add('a script loaded from the network');
      });
      for (const label of found) hits.push(`${rel}: ${label}`);
    }
  };
  walk(dir);
  return hits;
}

const USAGE = 'usage: xplat-bundle-scan <export folder> [--env <name>] [--forbid <regex>]... [--home <path>]';

export async function main(argv) {
  await run('bundle-scan', () => {
    const { options, rest: [dir] } = parseArgs(argv);
    if (!dir) throw new Error(USAGE);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`no folder at ${dir}`);
    const root = findRoot();
    const settings = loadSettings(root);
    const forbid = [...(settings.bundleScan.forbid ?? []), ...[].concat(options.forbid ?? []).map((pattern) => ({ label: `forbidden /${pattern}/`, pattern }))];
    const otherHosts = [];
    const otherSchemes = [];
    if (options.env) {
      const table = loadTable(root, settings);
      const own = identity(table, options.env);
      for (const env of Object.keys(table.environments)) {
        if (env === options.env) continue;
        const other = identity(table, env);
        otherHosts.push(...other.hosts.filter((host) => !own.hosts.includes(host)));
        if (other.scheme !== own.scheme) otherSchemes.push(other.scheme);
      }
    }
    const rules = buildRules({ forbid, otherHosts, otherSchemes, home: options.home ?? homedir(), secretPrefixes: settings.bundleScan.secretPrefixes ?? DEFAULT_SECRET_PREFIXES });
    const hits = scanFolder(dir, rules);
    for (const hit of hits) console.error(`[bundle-scan] ${hit}`);
    console.log(hits.length ? `[bundle-scan] FAIL: ${hits.length} hit(s)` : `[bundle-scan] PASS: ${dir}${options.env ? ` holds ${options.env}'s names only` : ''}, no secret shapes, no remote scripts`);
    return hits.length ? 1 : 0;
  });
}
