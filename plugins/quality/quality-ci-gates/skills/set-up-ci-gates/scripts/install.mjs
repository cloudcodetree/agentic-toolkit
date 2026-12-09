#!/usr/bin/env node
// install.mjs [--hooks] [--config] [--ci] [--vendor] [--apply] [--refresh] [--hooks-path] [--target <dir>]
//
// Copies the plugin's templates into a project. Without --apply it prints the plan and changes
// nothing. With --apply it creates what is missing and never overwrites: a file that exists and
// differs gets the new version beside it as <file>.quality-ci-gates.new. Parts (default: --hooks
// --config):
//   --hooks    .githooks/ (pre-commit, commit-msg, pre-push, post-commit, post-merge, find-gates)
//   --config   .claude/quality-ci-gates.json
//   --ci       .github/workflows/ci-gates.yml, .github/workflows/claude-mention.yml, .github/dependabot.yml
//   --vendor   the gate scripts into tools/ci-gates/, the copy CI runs. With --refresh, a vendored
//              file that differs is replaced: that folder is a copy of the plugin, nothing more.
// A symlink at the file, at its .new, or at any folder above it, live or dangling, is refused and
// never written through. New files are made with exclusive create.
// --hooks-path sets `git config core.hooksPath .githooks`, and only when it is unset or already that.
// No network, no install. Exit 0 done or planned, 1 something was refused, 2 bad usage.
import { spawnSync } from 'node:child_process';
import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const T = path.join(PLUGIN, 'templates');
const PARTS = {
  hooks: ['pre-commit', 'commit-msg', 'pre-push', 'post-commit', 'post-merge', 'find-gates'].map((f) => [`dot-githooks/${f}`, `.githooks/${f}`]),
  config: [['dot-claude/quality-ci-gates.json', '.claude/quality-ci-gates.json']],
  ci: [['dot-github/workflows/ci-gates.yml', '.github/workflows/ci-gates.yml'], ['dot-github/workflows/claude-mention.yml', '.github/workflows/claude-mention.yml'],
    ['dot-github/dependabot.yml', '.github/dependabot.yml']],
};

function vendorFiles() {
  const bin = path.join(PLUGIN, 'bin');
  const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(path.join(dir, n)).isDirectory() ? walk(path.join(dir, n)) : [path.join(dir, n)]));
  return walk(bin).map((abs) => [abs, path.join('tools/ci-gates', path.relative(bin, abs))]);
}

const args = process.argv.slice(2);
const has = (f) => args.includes(`--${f}`);
const at = args.indexOf('--target');
const target = path.resolve(at >= 0 ? args[at + 1] : process.cwd());
const top = spawnSync('git', ['-C', target, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
if (top.status !== 0) { console.log(`[set-up] ${target} is not in a git checkout`); process.exit(2); }
const root = top.stdout.trim();
const chosen = ['hooks', 'config', 'ci', 'vendor'].filter(has);
const parts = chosen.length ? chosen : ['hooks', 'config'];
const apply = has('apply');
let refused = 0;

const lstat = (p) => { try { return lstatSync(p); } catch { return null; } };

/** The first symlink on the way from the checkout down to `rel`, the file included, else ''. A
 *  cloned repository can hold a link, live or dangling, into the home folder: never write through one. */
function linkOnPath(rel) {
  let at = root;
  for (const part of rel.split('/')) {
    at = path.join(at, part);
    const st = lstat(at);
    if (!st) return '';
    if (st.isSymbolicLink()) return path.relative(root, at);
  }
  return '';
}

/** Writes `from` to `rel` with exclusive create, so a link put there in the meantime is never followed. */
function writeNew(from, rel, mode) {
  const to = path.join(root, rel);
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, readFileSync(from), { flag: 'wx', mode });
  chmodSync(to, mode);
}

const refuse = (rel, link) => { console.log(`refused ${rel}: ${link} is a symlink: left alone`); refused = 1; };

for (const part of parts) {
  const files = part === 'vendor' ? vendorFiles() : PARTS[part].map(([from, to]) => [path.join(T, from), to]);
  for (const [from, rel] of files) {
    const to = path.join(root, rel);
    const mode = statSync(from).mode;
    const link = linkOnPath(rel);
    if (link) { refuse(rel, link); continue; }
    const st = lstat(to);
    if (!st) {
      console.log(`create  ${rel}`);
      if (apply) writeNew(from, rel, mode);
    } else if (!st.isFile()) {
      console.log(`refused ${rel}: not a plain file: left alone`); refused = 1;
    } else if (readFileSync(to).equals(readFileSync(from))) {
      console.log(`same    ${rel}`);
    } else if (part === 'vendor' && has('refresh')) {
      console.log(`replace ${rel}`);
      if (apply) { rmSync(to); writeNew(from, rel, mode); }
    } else {
      const beside = `${rel}.quality-ci-gates.new`;
      const besideLink = linkOnPath(beside);
      if (besideLink) { console.log(`differs ${rel}: kept`); refuse(beside, besideLink); continue; }
      const old = lstat(path.join(root, beside));
      if (old && !old.isFile()) { console.log(`differs ${rel}: kept`); console.log(`refused ${beside}: not a plain file: left alone`); refused = 1; continue; }
      console.log(`differs ${rel}: kept; the new version ${apply ? 'is' : 'would be'} beside it as ${beside}`);
      if (apply) { if (old) rmSync(path.join(root, beside)); writeNew(from, beside, mode); }
    }
  }
}

if (has('hooks-path')) {
  const now = spawnSync('git', ['-C', root, 'config', '--get', 'core.hooksPath'], { encoding: 'utf8' }).stdout.trim();
  if (now && now !== '.githooks') {
    console.log(`refused core.hooksPath is ${now}: left alone; point it at .githooks yourself if that is right`);
    refused = 1;
  } else if (now === '.githooks') {
    console.log('same    core.hooksPath .githooks');
  } else {
    console.log('set     core.hooksPath .githooks');
    if (apply) spawnSync('git', ['-C', root, 'config', 'core.hooksPath', '.githooks']);
  }
}
if (!apply) console.log('plan only: nothing changed. Run again with --apply.');
process.exit(refused);
