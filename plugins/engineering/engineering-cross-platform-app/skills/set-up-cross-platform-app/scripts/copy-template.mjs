#!/usr/bin/env node
// Copies the plugin's monorepo template into a project. A path segment `dot-x` becomes `.x`.
// A file that exists is never overwritten: it is listed, and with --beside the template's version
// is written next to it as <file>.template for a person to merge.
//   node copy-template.mjs <destination> [--dry-run] [--beside]
// One line per file: `write <path>`, `exists <path>` or `beside <path>.template`. No network, no install.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEMPLATE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'templates', 'monorepo');

/** The project path for a template path: each `dot-` segment loses its prefix and gains a dot. */
export const targetName = (rel) => rel.split(/[\\/]/).map((part) => (part.startsWith('dot-') ? `.${part.slice(4)}` : part)).join('/');

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (name !== '.DS_Store') out.push(full);
  }
  return out;
}

/** The plan and, unless `dryRun`, its result: [{ action, path }]. */
export function copyTemplate(destination, { dryRun = false, beside = false, template = TEMPLATE } = {}) {
  const plan = [];
  for (const source of files(template)) {
    const path = targetName(relative(template, source));
    const target = join(destination, path);
    if (!existsSync(target)) {
      plan.push({ action: 'write', path });
      if (!dryRun) {
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(source, target);
      }
    } else if (beside) {
      plan.push({ action: 'beside', path: `${path}.template` });
      if (!dryRun) copyFileSync(source, `${target}.template`);
    } else plan.push({ action: 'exists', path });
  }
  return plan;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const destination = args.find((arg) => !arg.startsWith('--'));
  if (!destination) {
    console.error('usage: node copy-template.mjs <destination> [--dry-run] [--beside]');
    process.exit(2);
  }
  const plan = copyTemplate(resolve(destination), { dryRun: args.includes('--dry-run'), beside: args.includes('--beside') });
  for (const { action, path } of plan) console.log(`${action.padEnd(6)} ${path}`);
  const count = (action) => plan.filter((p) => p.action === action).length;
  console.log(`[copy-template] ${count('write')} written, ${count('exists')} left as they were, ${count('beside')} written beside${args.includes('--dry-run') ? ' (dry run: nothing changed)' : ''}`);
}
