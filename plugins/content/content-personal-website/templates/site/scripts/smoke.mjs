#!/usr/bin/env node
// Check that a deployed origin serves the site as promised: an explicit
// contract of status, redirect target, content type and a body marker,
// rather than a diff of HTML, which differs by build id on every deploy.
//   node scripts/smoke.mjs --origin https://example.com [--sweep] [--preview] [--contract tests/smoke.json]
//
// --sweep   also fetch every URL in the origin's own sitemap and expect 200
// --preview apply each case's "preview" overrides (drafts are served there)
//
// Run it against production first. A failure there means the contract is
// wrong. Only a contract that passes on production says anything about a
// preview. HTTP checks see delivery, not rendering: pair with a browser look.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isMain, projectRoot } from './lib/site.mjs';

export function evaluateCase(c, { status, headers, body }) {
  const failures = [];
  if (c.status !== undefined) {
    const allowed = [].concat(c.status);
    if (!allowed.includes(status)) failures.push(`expected status ${allowed.join(' or ')}, got ${status}`);
  }
  if (c.location !== undefined) {
    const raw = headers.get('location');
    const got = raw && /^https?:/.test(raw) ? new URL(raw).pathname : raw;
    if (got !== c.location) failures.push(`expected Location ${c.location}, got ${got}`);
  }
  if (c.contentType !== undefined) {
    const got = headers.get('content-type') || '';
    if (!new RegExp(c.contentType, 'i').test(got)) failures.push(`expected content type matching ${c.contentType}, got "${got}"`);
  }
  if (c.bodyIncludes !== undefined && !body.includes(c.bodyIncludes)) failures.push(`body does not contain "${c.bodyIncludes}"`);
  if (c.bodyExcludes !== undefined && body.includes(c.bodyExcludes)) failures.push(`body contains "${c.bodyExcludes}"`);
  return failures;
}

export const sitemapPaths = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);

async function probe(origin, urlPath) {
  const res = await fetch(new URL(urlPath, origin), { redirect: 'manual' });
  return { status: res.status, headers: res.headers, body: await res.text() };
}

/** Retry throttling (429, 503) so a busy host is not reported as a dead page. */
async function statusWithRetry(url, attempts = 3, wait = 1000) {
  let status = 0;
  for (let i = 0; i < attempts; i++) {
    if (i) await new Promise((r) => setTimeout(r, wait * 2 ** i));
    const res = await fetch(url, { redirect: 'manual' });
    await res.arrayBuffer();
    status = res.status;
    if (status !== 429 && status !== 503) break;
  }
  return status;
}

export async function runSmoke({ origin, contract, sweep = false, preview = false, log = console.log, retryWait = 1000 }) {
  const failures = [];
  for (const c of contract) {
    const effective = preview && c.preview ? { ...c, ...c.preview } : c;
    for (const f of evaluateCase(effective, await probe(origin, c.path))) failures.push(`${c.path}: ${f}`);
  }
  log(`contract: ${contract.length} cases, ${failures.length} failures`);
  if (sweep) {
    const xml = await (await fetch(new URL('/sitemap.xml', origin))).text();
    const list = sitemapPaths(xml);
    for (let i = 0; i < list.length; i += 8) {
      const batch = list.slice(i, i + 8);
      const statuses = await Promise.all(batch.map((p) => statusWithRetry(new URL(p, origin), 3, retryWait)));
      statuses.forEach((s, j) => { if (s !== 200) failures.push(`${batch[j]}: sitemap URL returned ${s}`); });
    }
    log(`sweep: ${list.length} sitemap URLs`);
  }
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const origin = value('--origin');
  if (!origin || origin.startsWith('--')) { console.error('usage: smoke.mjs --origin <url> [--sweep] [--preview] [--contract tests/smoke.json]'); process.exit(2); }
  const file = path.resolve(projectRoot(), value('--contract') || 'tests/smoke.json');
  const contract = JSON.parse(readFileSync(file, 'utf8')).cases;
  const failures = await runSmoke({ origin, contract, sweep: args.includes('--sweep'), preview: args.includes('--preview') });
  if (failures.length) {
    for (const f of failures) console.error(`  - ${f}`);
    console.error(`smoke failed: ${failures.length} problems at ${origin}`);
    process.exit(1);
  }
  console.log(`smoke ok: ${origin}`);
}

if (isMain(import.meta)) await main();
