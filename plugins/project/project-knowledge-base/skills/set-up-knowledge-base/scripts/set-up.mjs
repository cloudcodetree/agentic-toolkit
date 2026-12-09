#!/usr/bin/env node
// Create the knowledge base in a project from the plugin's templates. Never overwrites a file.
// Usage: set-up.mjs [--wiki <dir>] [--project <name>] [--owner <role>] [--write] [--append-claude-md]
// Without --write it prints what it would do and writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex } from '../../../bin/lib/index.mjs';
import {
  SETTINGS_FILE, createFile, fillTemplate, findProjectRoot, isSymlink, lexists, loadSettings, parseArgs, posix, projectName, readWiki, today, updateFile,
} from '../../../bin/lib/wiki.mjs';

const TEMPLATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../templates');
const SECTION_MARK = /^## Knowledge base\s*$/m;

// A symlink is never written through, even one that points at nothing.
const stateOf = (file) => (isSymlink(file) ? 'refuse' : lexists(file) ? 'skip' : 'create');

export function planSetUp({ cwd = process.cwd(), wiki, project, owner } = {}) {
  const root = findProjectRoot(cwd);
  const { settings, found, problems } = loadSettings(root);
  const wikiRel = posix(wiki ?? settings.wiki_dir).replace(/\/$/, '');
  if (found && wiki && wikiRel !== posix(settings.wiki_dir).replace(/\/$/, '')) {
    throw new Error(`${posix(SETTINGS_FILE)} sets wiki_dir to "${settings.wiki_dir}", not "${wikiRel}". Change the setting first, or drop --wiki.`);
  }
  const values = {
    project: project ?? projectName(root),
    owner: owner ?? settings.default_owner,
    date: today(),
    hub: settings.hub,
    index: settings.index,
    wiki_dir: wikiRel,
  };
  const actions = [];
  const wikiDir = path.join(root, wikiRel);
  for (const name of fs.readdirSync(path.join(TEMPLATES, 'wiki')).sort()) {
    const target = path.join(wikiDir, name === 'HOME.md' ? settings.hub : name);
    const text = fillTemplate(fs.readFileSync(path.join(TEMPLATES, 'wiki', name), 'utf8'), values, `templates/wiki/${name}`);
    actions.push({ action: stateOf(target), file: target, text });
  }
  const settingsFile = path.join(root, SETTINGS_FILE);
  actions.push({
    action: stateOf(settingsFile),
    file: settingsFile,
    text: fillTemplate(fs.readFileSync(path.join(TEMPLATES, 'dot-claude', 'project-knowledge-base.json'), 'utf8'), values, 'templates/dot-claude/project-knowledge-base.json'),
  });
  const section = fillTemplate(fs.readFileSync(path.join(TEMPLATES, 'claude-md-section.md'), 'utf8'), values, 'templates/claude-md-section.md');
  const claudeMd = path.join(root, 'CLAUDE.md');
  if (isSymlink(claudeMd)) actions.push({ action: 'refuse', file: claudeMd, text: section });
  else if (!lexists(claudeMd)) actions.push({ action: 'create', file: claudeMd, text: `# ${values.project}\n\n${section}` });
  else if (SECTION_MARK.test(fs.readFileSync(claudeMd, 'utf8'))) actions.push({ action: 'skip', file: claudeMd, text: section });
  else actions.push({ action: 'append', file: claudeMd, text: section });
  const indexFile = path.join(wikiDir, settings.index);
  if (isSymlink(indexFile)) actions.push({ action: 'refuse', file: indexFile, text: '' });
  return { root, wikiDir, settings, values, actions, problems };
}

export function applySetUp(plan, { appendClaudeMd = false } = {}) {
  const done = [];
  const refused = plan.actions.find((step) => step.action === 'refuse');
  if (refused) throw new Error(`${refused.file} is a symlink. Refusing to write through it. Remove the link and run again.`);
  for (const step of plan.actions) {
    if (step.action === 'create') {
      createFile(step.file, step.text);
      done.push(step);
    } else if (step.action === 'append' && appendClaudeMd) {
      const old = fs.readFileSync(step.file, 'utf8');
      updateFile(step.file, `${old.endsWith('\n') ? '' : '\n'}\n${step.text}`, { append: true });
      done.push(step);
    }
  }
  const indexFile = path.join(plan.wikiDir, plan.settings.index);
  if (!lexists(indexFile)) {
    const wiki = readWiki({ root: plan.root, wikiDir: plan.wikiDir, settings: plan.settings });
    createFile(indexFile, buildIndex(wiki));
    done.push({ action: 'create', file: indexFile });
  }
  return done;
}

const USAGE = 'Usage: set-up.mjs [--wiki <dir>] [--project <name>] [--owner <role>] [--write] [--append-claude-md]';

export function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  let args;
  let plan;
  try {
    args = parseArgs(argv, ['--write', '--append-claude-md', '--help'], ['--wiki', '--project', '--owner']);
    if (args.help) { io.out(`${USAGE}\n`); return 0; }
    plan = planSetUp(args);
  } catch (error) {
    io.err(`set-up: ${error.message}\n`);
    return 2;
  }
  const shown = (file) => posix(path.relative(plan.root, file));
  for (const problem of plan.problems) io.err(`set-up: ${problem}\n`);
  if (!args.write) io.out('Dry run. Nothing was written. Rerun with --write to create the files marked create.\n');
  for (const step of plan.actions) {
    if (step.action === 'append') {
      const will = args['append-claude-md'] ? 'append' : 'ask   ';
      io.out(`${will} ${shown(step.file)}: add the "## Knowledge base" section${args['append-claude-md'] ? '' : ' (rerun with --append-claude-md after the owner agrees)'}\n`);
    } else io.out(`${step.action.padEnd(6)} ${shown(step.file)}${step.action === 'skip' ? ' (exists, left as it is)' : ''}${step.action === 'refuse' ? ' (symlink, not written)' : ''}\n`);
  }
  if (!args.write) return 0;
  let done;
  try { done = applySetUp(plan, { appendClaudeMd: args['append-claude-md'] }); } catch (error) {
    io.err(`set-up: ${error.message}\n`);
    return 2;
  }
  io.out(`Wrote ${done.length} files. Next: fill the hub's Status table, then run kb-check.\n`);
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
