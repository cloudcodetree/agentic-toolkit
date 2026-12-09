// site-env: report the shape of the project's environment files without printing a value.
// Expected names come from --expect, else .env.example, else the "env" list in
// .claude/content-personal-website.json. Prints present or missing and the length only.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findRoot, loadSettings, parseArgs } from './common.mjs';

export function parseEnvText(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function report(expected, sources) {
  const lines = [];
  let missing = 0;
  for (const name of expected) {
    const hit = sources.find((s) => s.values[name]);
    if (hit) lines.push(`ok       ${name.padEnd(32)} ${hit.values[name].length} chars, from ${hit.label}`);
    else { lines.push(`missing  ${name}`); missing++; }
  }
  return { lines, missing };
}

/** Names that look like a typo of an expected name: same letters, one edit apart. */
export function nearMisses(expected, present) {
  const close = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
  };
  return present.filter((n) => !expected.includes(n)).flatMap((n) => expected.filter((e) => close(e, n)).map((e) => `${n} looks like a typo of ${e}`));
}

export function cli(argv) {
  const args = parseArgs(argv, ['process', 'help']);
  if (args.help) { console.error('usage: site-env [--expect NAME,NAME] [--files .env,.env.local] [--process]'); process.exitCode = 2; return; }
  const root = findRoot();
  const files = (typeof args.files === 'string' ? args.files : '.env.local,.env').split(',').map((f) => f.trim()).filter(Boolean);
  let expected = typeof args.expect === 'string' ? args.expect.split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (!expected.length && existsSync(path.join(root, '.env.example'))) expected = Object.keys(parseEnvText(readFileSync(path.join(root, '.env.example'), 'utf8')));
  if (!expected.length) expected = loadSettings(root).env || [];
  if (!expected.length) { console.error('no expected names: pass --expect, add .env.example, or list "env" in .claude/content-personal-website.json'); process.exitCode = 2; return; }

  const sources = files.filter((f) => existsSync(path.join(root, f))).map((f) => ({ label: f, values: parseEnvText(readFileSync(path.join(root, f), 'utf8')) }));
  if (args.process) sources.push({ label: 'the environment', values: process.env });
  const { lines, missing } = report(expected, sources);
  console.log(`checked ${expected.length} names in ${sources.map((s) => s.label).join(', ') || 'no files'}`);
  for (const l of lines) console.log(l);
  for (const hint of nearMisses(expected, sources.flatMap((s) => (s.label === 'the environment' ? [] : Object.keys(s.values))))) console.log(`hint     ${hint}`);
  if (missing) process.exitCode = 1;
}
