#!/usr/bin/env node
// Guard the Content-Security-Policy in public/_headers.
// A policy that blocks an origin the site really loads gives a page that
// returns 200 and renders blank, which no status check notices.
//   node scripts/check-csp.mjs              check the policy and the required origins
//   node scripts/check-csp.mjs --out out    also scan the built HTML for blocked origins
//
// Required origins come from site.config.json:
//   "csp": { "required": [{ "origin": "https://forms.example", "directive": "connect-src" }] }
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isMain, loadConfig, projectRoot } from './lib/site.mjs';

/** The first Content-Security-Policy line in a _headers file, as directive -> sources. */
export function parseCsp(headersText) {
  const line = headersText.split('\n').map((l) => l.trim()).find((l) => /^content-security-policy:/i.test(l));
  const map = new Map();
  if (!line) return map;
  for (const part of line.slice(line.indexOf(':') + 1).split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/).filter(Boolean);
    if (name) map.set(name.toLowerCase(), sources);
  }
  return map;
}

const FALLBACK = { 'script-src': 'default-src', 'style-src': 'default-src', 'img-src': 'default-src', 'connect-src': 'default-src', 'font-src': 'default-src', 'frame-src': 'child-src', 'child-src': 'default-src', 'media-src': 'default-src' };

/** Sources that govern a directive, following the CSP fallback chain. */
export function sourcesFor(csp, directive) {
  let name = directive;
  while (name) {
    if (csp.has(name)) return csp.get(name);
    name = FALLBACK[name];
  }
  return null;
}

/** True when a source list lets the page load `origin` (an absolute URL origin). */
export function allows(sources, origin) {
  if (!sources) return true; // nothing governs it
  const url = new URL(origin);
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  return sources.some((s) => {
    if (s.startsWith("'")) return false; // keywords such as 'self' never match another origin
    if (s === '*') return web;
    if (s === url.protocol) return true; // a scheme source such as https:
    const m = s.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([^/:]+)(?::(\d+|\*))?/i);
    if (!m) return false;
    const [, scheme, wild, host, port] = m;
    if (scheme ? `${scheme}:` !== url.protocol : !web) return false;
    const hostOk = wild ? url.hostname.endsWith(`.${host}`) : url.hostname === host;
    const actualPort = url.port || (url.protocol === 'https:' ? '443' : url.protocol === 'http:' ? '80' : '');
    return hostOk && (!port || port === '*' || port === actualPort);
  });
}

export function findProblems(csp, required = []) {
  const errors = [];
  const warnings = [];
  if (csp.size === 0) return { errors: ['no Content-Security-Policy line in public/_headers'], warnings };
  if (!csp.has('default-src')) errors.push('default-src is missing, so anything not listed is allowed');
  const scripts = sourcesFor(csp, 'script-src') || [];
  if (scripts.includes("'unsafe-eval'")) errors.push("script-src allows 'unsafe-eval'");
  if (scripts.includes('*') || scripts.includes('https:')) errors.push('script-src allows any origin');
  if (!csp.has('object-src') && !(csp.get('default-src') || []).every((s) => s === "'self'" || s === "'none'")) warnings.push("object-src is not set; add object-src 'none'");
  if (!csp.has('frame-ancestors')) warnings.push("frame-ancestors is not set; add frame-ancestors 'none' unless the site is meant to be framed");
  for (const { origin, directive } of required) {
    if (!allows(sourcesFor(csp, directive), origin)) errors.push(`${directive} does not allow ${origin}, which the site uses`);
  }
  return { errors, warnings };
}

const TAGS = [
  { re: /<script\b[^>]*\ssrc=["']([^"']+)["']/gi, directive: 'script-src' },
  { re: /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/gi, directive: 'style-src' },
  { re: /<iframe\b[^>]*\ssrc=["']([^"']+)["']/gi, directive: 'frame-src' },
  { re: /<img\b[^>]*\ssrc=["']([^"']+)["']/gi, directive: 'img-src' },
];

/** External origins the built pages load, checked against the policy. */
export function scanBuild(outDir, csp) {
  const blocked = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.html')) {
        const html = readFileSync(full, 'utf8');
        for (const { re, directive } of TAGS) {
          for (const m of html.matchAll(re)) {
            if (!/^https?:\/\//i.test(m[1])) continue;
            const origin = new URL(m[1]).origin;
            if (!allows(sourcesFor(csp, directive), origin)) blocked.set(`${directive} ${origin}`, path.relative(outDir, full));
          }
        }
      }
    }
  };
  walk(outDir);
  return [...blocked].map(([what, file]) => `${what} is blocked but loaded by ${file}`);
}

function main() {
  const root = projectRoot();
  const args = process.argv.slice(2);
  const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const file = path.join(root, 'public', '_headers');
  if (!existsSync(file)) { console.error('csp check failed: public/_headers is missing'); process.exit(1); }
  const csp = parseCsp(readFileSync(file, 'utf8'));
  const { errors, warnings } = findProblems(csp, loadConfig(root).csp.required);
  if (outArg && csp.size) {
    const outDir = path.resolve(root, outArg);
    if (!existsSync(outDir)) errors.push(`${outArg}/ does not exist; build first`);
    else errors.push(...scanBuild(outDir, csp));
  }
  for (const w of warnings) console.warn(`  warning: ${w}`);
  if (errors.length) {
    console.error('csp check failed:');
    for (const e of errors) console.error(`  - ${e}`);
    console.error('Fix public/_headers, or update csp.required in site.config.json if an integration is gone.');
    process.exit(1);
  }
  console.log(`csp ok: ${csp.size} directives${outArg ? `, built pages in ${outArg}/ load nothing blocked` : ''}`);
}

if (isMain(import.meta)) main();
