#!/usr/bin/env node
// Check every plugin two ways: against plugins/CONVENTIONS.md, then with `claude plugin validate`.
// Exits non-zero on any convention problem, validation error or validation warning.
// Usage: validate.mjs [--lint-only] [<domain>/<plugin> ...]   With names, checks only those plugins and
// skips the marketplace. --lint-only skips `claude plugin validate`, for CI, which has no claude CLI,
// and says so on every line.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintPlugin } from '../src/lint.mjs';
import { loadTerms } from '../src/public.mjs';
import { listPlugins } from '../src/harvest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const lintOnly = process.argv.includes('--lint-only');
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('--')).map((arg) => arg.replace(/^plugins\//, '').replace(/\/$/, ''));
const all = listPlugins(root).map((p) => p.rel);
const unknown = wanted.filter((rel) => !all.includes(rel));
if (unknown.length) {
  console.error(`not a plugin folder: ${unknown.join(', ')}. Expected <domain>/<plugin> with .claude-plugin/plugin.json`);
  process.exit(2);
}
const plugins = wanted.length ? wanted : all;
let banned;
try {
  banned = loadTerms(root);
} catch (error) {
  console.error(error.message); // names a line number, never a term
  process.exit(2);
}
if (!banned) console.log('note: no tools/harvest/.data/banned-terms.txt or HARVEST_PRIVATE_TERMS, so private terms are not checked');

function validate(target) {
  if (lintOnly) return { ok: true, warnings: 0, components: 0, output: '', skipped: true };
  const run = spawnSync('claude', ['plugin', 'validate', target], { cwd: root, encoding: 'utf8' });
  const output = run.stdout + run.stderr;
  // Count warnings on the plugin's own files, not the public-directory submission checks.
  const own = output.split('Plugin directory checks')[0];
  const warnings = [...own.matchAll(/⚠ Found (\d+) warning/g)].reduce((n, m) => n + Number(m[1]), 0);
  const components = (own.match(/^\s+❯ (skills|commands|agents|workflows|hooks): /gm) ?? []).length;
  return { ok: run.status === 0, warnings, components, output };
}

let failed = 0;
if (!wanted.length) {
  const market = validate('.');
  if (!market.ok) failed += 1;
  console.log(`${market.ok ? 'ok  ' : 'FAIL'} marketplace${market.skipped ? ' (claude plugin validate skipped, --lint-only)' : ''}`);
  if (!market.ok) console.log(market.output.trim());
}

for (const rel of plugins) {
  const name = rel.split('/')[1];
  const problems = lintPlugin(root, rel, { banned });
  const result = validate(`plugins/${rel}`);
  const clean = result.ok && !result.warnings && !problems.length;
  if (!clean) failed += 1;
  const notes = [result.skipped ? 'claude plugin validate skipped (--lint-only)' : `${result.components} components`, result.warnings ? `${result.warnings} warnings` : '', problems.length ? `${problems.length} convention problems` : ''];
  console.log(`${clean ? 'ok  ' : 'FAIL'} ${rel.padEnd(36)} ${notes.filter(Boolean).join(', ')}`);
  for (const problem of problems) console.log(`     ${problem}`);
  if (!result.ok) console.log(result.output.trim().split('\n').slice(0, 40).map((line) => '     ' + line).join('\n'));
}
process.exit(failed ? 1 : 0);
