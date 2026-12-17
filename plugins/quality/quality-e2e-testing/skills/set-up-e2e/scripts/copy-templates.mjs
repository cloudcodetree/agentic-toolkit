#!/usr/bin/env node
// Copies the plugin's templates into a project once. A path segment that starts with `dot-`
// becomes a dot folder or file (dot-claude -> .claude). A file that exists is never overwritten:
// it is listed as kept, or with --beside the template is written next to it as <name>.new. A
// <name>.new that exists is kept too.
// A destination that is a symlink, or sits under a symlinked folder, is refused and the exit
// code is 1. No network, no install.
//   node copy-templates.mjs [--to <project>] [--dry-run] [--beside] [--no-ci]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFile, lexists, linkOnPath } from '../../../bin/lib/safe-write.mjs';

export const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), '../../../templates');

/** A template path as it lands in the project. */
export const targetPath = rel => rel.split('/').map(part => (part.startsWith('dot-') ? `.${part.slice(4)}` : part)).join('/');

function walk(dir, base = dir) {
  return readdirSync(dir).sort().flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full, base) : [relative(base, full).split('\\').join('/')];
  });
}

/** What copying would do: [{ from, to, action }], action being create, keep, beside or refuse.
 *  A symlink counts as there even when it points at nothing, and is refused, never followed. */
export function plan(project, { beside = false, ci = true, templates = TEMPLATES } = {}) {
  return walk(templates)
    .filter(rel => ci || !rel.startsWith('dot-github/'))
    .map(rel => {
      const to = targetPath(rel);
      if (linkOnPath(join(project, to), project)) return { from: rel, to, action: 'refuse' };
      if (!lexists(join(project, to))) return { from: rel, to, action: 'create' };
      if (!beside) return { from: rel, to, action: 'keep' };
      const next = `${to}.new`;
      if (linkOnPath(join(project, next), project)) return { from: rel, to: next, action: 'refuse' };
      return { from: rel, to: next, action: lexists(join(project, next)) ? 'keep' : 'beside' };
    });
}

/** Writes the create and beside steps as new files ('wx'): one that appeared since the plan fails. */
export function apply(project, steps, templates = TEMPLATES) {
  for (const step of steps) {
    if (step.action === 'create' || step.action === 'beside') createFile(join(project, step.to), readFileSync(join(templates, step.from)), { root: project });
  }
}

function main(argv) {
  const at = argv.indexOf('--to');
  const project = resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const steps = plan(project, { beside: argv.includes('--beside'), ci: !argv.includes('--no-ci') });
  const dry = argv.includes('--dry-run');
  if (!dry) apply(project, steps);
  for (const step of steps) {
    const said = { create: dry ? 'would create' : 'created', keep: 'kept (exists)', beside: dry ? 'would write beside' : 'wrote beside', refuse: 'refused (symlink)' }[step.action];
    console.log(`${said.padEnd(19)} ${step.to}`);
  }
  if (steps.some(step => step.action === 'refuse')) {
    console.log('Some destinations are symlinks or sit under one. Nothing was written through them. Remove them and run again.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
