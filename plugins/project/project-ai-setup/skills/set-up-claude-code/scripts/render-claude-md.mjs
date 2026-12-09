#!/usr/bin/env node
// Render a short CLAUDE.md for a project from the plugin's template and what ai-setup-detect finds.
// Prints it. With --write, creates CLAUDE.md (or --out) only when that file does not exist yet.
// Usage: node render-claude-md.mjs [dir] [--plugins a,b] [--out FILE] [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detect } from '../../../bin/lib/detect.mjs';
import { createFile, isSymlink, lexists, list, parseArgs } from '../../../bin/lib/common.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TEMPLATE = path.join(PLUGIN, 'templates', 'CLAUDE.md.template');
const LABELS = [
  ['install', 'Install'], ['build', 'Build'], ['test', 'Test'], ['oneTest', 'One test'],
  ['lint', 'Lint'], ['format', 'Format'], ['typecheck', 'Type-check'], ['run', 'Run'],
];
const EXPECTED = ['test', 'lint', 'format'];
const GUARD_LINE = '- When a hook blocks a call, say what was blocked and stop. Never reach the same step another way.\n';

function commandLines(stack) {
  const lines = LABELS.filter(([key]) => stack.commands[key]).map(([key, label]) => `- ${label}: \`${stack.commands[key]}\``);
  const missing = EXPECTED.filter((key) => !stack.commands[key]);
  if (missing.length) lines.push(`<!-- Not found: ${missing.join(', ')}. Add the exact command, or leave it out. -->`);
  return lines.join('\n');
}

export function renderCommands(stacks) {
  if (!stacks.length) return '<!-- No stack found. Add the exact build, test and lint commands, and how to run one test. -->';
  if (stacks.length === 1 && stacks[0].dir === '.') return commandLines(stacks[0]);
  return stacks.map((s) => `### ${s.label}${s.dir === '.' ? '' : ` (run from \`${s.dir}/\`)`}\n\n${commandLines(s)}`).join('\n\n');
}

export function render(facts, { plugins = [] } = {}) {
  const guarded = plugins.some((p) => p.split('@')[0] === 'quality-guardrails')
    || facts.existing.enabledPlugins.some((p) => p.on && p.id.startsWith('quality-guardrails@'));
  const values = {
    imports: facts.existing.agentsMd ? '@AGENTS.md\n\n' : '',
    name: facts.name,
    purpose: facts.purpose ?? '<!-- One sentence: what this project is and who uses it. -->',
    commands: renderCommands(facts.stacks),
    gotchas: guarded ? GUARD_LINE : '',
  };
  return fs.readFileSync(TEMPLATE, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
}

export async function main(argv) {
  const args = parseArgs(argv, ['write', 'help']);
  if (args.help) { console.log('usage: render-claude-md.mjs [dir] [--plugins a,b] [--out FILE] [--write]'); return 0; }
  const root = path.resolve(args._[0] ?? process.cwd());
  const facts = detect(root, { catalog: 'none' });
  const text = render(facts, { plugins: list(args.plugins) });
  if (!args.write) { process.stdout.write(text); return 0; }
  const target = path.resolve(root, args.out ?? 'CLAUDE.md');
  const name = path.relative(root, target);
  if (isSymlink(target)) {
    console.error(`${name} is a symlink. Refusing to write through it. Remove the link or pass --out.`);
    return 3;
  }
  const taken = lexists(target) || (!args.out && lexists(path.join(root, '.claude', 'CLAUDE.md')));
  if (taken) {
    console.error(`${name} exists. Not overwritten. Review it with the trim-claude-md skill, or pass --out to write beside it.`);
    return 3;
  }
  try { createFile(target, text); } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.error(`${name} exists. Not overwritten. Review it with the trim-claude-md skill, or pass --out to write beside it.`);
    return 3;
  }
  console.log(`wrote ${path.relative(root, target)}`);
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(`render-claude-md: ${error.message}`); process.exitCode = 2; });
}
