#!/usr/bin/env node
// Copies the plugin's templates into a project once. A path segment that starts with `dot-`
// becomes a dot folder or file (dot-claude -> .claude). A file that exists is never overwritten:
// it is listed as kept, or with --beside the template is written next to it as <name>.new.
// No network, no install.
//   node copy-templates.mjs [--to <project>] [--dry-run] [--beside] [--no-ci]
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), '../../../templates');

/** A template path as it lands in the project. */
export const targetPath = rel => rel.split('/').map(part => (part.startsWith('dot-') ? `.${part.slice(4)}` : part)).join('/');

function walk(dir, base = dir) {
  return readdirSync(dir).sort().flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full, base) : [relative(base, full).split('\\').join('/')];
  });
}

/** What copying would do: [{ from, to, action }], action being create, keep or beside. */
export function plan(project, { beside = false, ci = true, templates = TEMPLATES } = {}) {
  return walk(templates)
    .filter(rel => ci || !rel.startsWith('dot-github/'))
    .map(rel => {
      const to = targetPath(rel);
      const exists = existsSync(join(project, to));
      return { from: rel, to: exists && beside ? `${to}.new` : to, action: exists ? (beside ? 'beside' : 'keep') : 'create' };
    });
}

export function apply(project, steps, templates = TEMPLATES) {
  for (const step of steps.filter(s => s.action !== 'keep')) {
    const dest = join(project, step.to);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(templates, step.from), dest);
  }
}

function main(argv) {
  const at = argv.indexOf('--to');
  const project = resolve(at >= 0 ? argv[at + 1] : process.cwd());
  const steps = plan(project, { beside: argv.includes('--beside'), ci: !argv.includes('--no-ci') });
  const dry = argv.includes('--dry-run');
  if (!dry) apply(project, steps);
  for (const step of steps) {
    const said = { create: dry ? 'would create' : 'created', keep: 'kept (exists)', beside: dry ? 'would write beside' : 'wrote beside' }[step.action];
    console.log(`${said.padEnd(19)} ${step.to}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
