#!/usr/bin/env node
// Copies the plugin's monorepo template into a project. A path segment `dot-x` becomes `.x`.
// A file that exists is never overwritten: it is listed, and with --beside the template's version
// is written next to it as <file>.template for a person to merge; a <file>.template that exists is
// kept too. Each copy keeps the template file's mode. A destination that is a symlink,
// or sits under a symlinked folder, is never written through: it is listed as refused, exit code 1.
//   node copy-template.mjs <destination> [--dry-run] [--beside]
// One line per file: `write <path>`, `exists <path>`, `beside <path>.template` or `refuse <path>`.
// No network, no install.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFile, lexists, linkOnPath, realDir, trustedPlace } from '../../../bin/lib/safe-write.mjs';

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
  const sources = files(template);
  // The destination and every folder above it: no link but the system's own (see realDir). The
  // destination itself is then checked again, with each folder below it, at every write.
  let dest, root;
  try {
    const real = realDir(destination);
    ({ dir: dest, root } = trustedPlace(dirname(real), real));
  } catch {
    return sources.map((source) => ({ action: 'refuse', path: targetName(relative(template, source)) }));
  }
  const plan = [];
  for (const source of sources) {
    const path = targetName(relative(template, source));
    const target = join(dest, path);
    // The template's own mode, so an executable script stays executable.
    const mode = statSync(source).mode & 0o777;
    if (linkOnPath(target, root)) plan.push({ action: 'refuse', path });
    else if (!lexists(target)) {
      plan.push({ action: 'write', path });
      if (!dryRun) createFile(target, readFileSync(source), { root, mode });
    } else if (!beside) plan.push({ action: 'exists', path });
    else if (linkOnPath(`${target}.template`, root)) plan.push({ action: 'refuse', path: `${path}.template` });
    else if (lexists(`${target}.template`)) plan.push({ action: 'exists', path: `${path}.template` });
    else {
      plan.push({ action: 'beside', path: `${path}.template` });
      if (!dryRun) createFile(`${target}.template`, readFileSync(source), { root, mode });
    }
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
  if (count('refuse')) {
    console.log(`[copy-template] ${count('refuse')} refused: a symlink is at the path or on the way to it. Remove the link and run again.`);
    process.exitCode = 1;
  }
}
