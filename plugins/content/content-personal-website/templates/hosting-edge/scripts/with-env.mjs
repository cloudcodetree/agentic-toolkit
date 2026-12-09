#!/usr/bin/env node
// Run one command with the variables from .env and .env.local added to its
// environment, so a token never has to be exported, typed or pasted.
// Prints only the names it loaded, never a value.
//   node scripts/with-env.mjs tofu -chdir=infra plan
//   node scripts/with-env.mjs npx wrangler deploy
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseEnv(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** .env first, then .env.local over it, then the real environment over both. */
export function loadEnv(root, base = process.env) {
  const files = ['.env', '.env.local'].map((f) => path.join(root, f)).filter((f) => existsSync(f));
  const loaded = Object.assign({}, ...files.map((f) => parseEnv(readFileSync(f, 'utf8'))));
  return { env: { ...loaded, ...base }, names: Object.keys(loaded), files: files.map((f) => path.basename(f)) };
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command) { console.error('usage: node scripts/with-env.mjs <command> [args...]'); process.exit(2); }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { env, names, files } = loadEnv(root);
  // The infra/ variables read the same account id.
  if (env.CLOUDFLARE_ACCOUNT_ID && !env.TF_VAR_account_id) env.TF_VAR_account_id = env.CLOUDFLARE_ACCOUNT_ID;
  console.error(`with-env: ${names.length} names from ${files.join(', ') || 'no env file'}${names.length ? ` (${names.join(', ')})` : ''}`);
  const result = spawnSync(command, args, { cwd: process.cwd(), env, stdio: 'inherit' });
  if (result.error) { console.error(`with-env: cannot run ${command}: ${result.error.message}`); process.exit(127); }
  process.exit(result.status ?? 1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
