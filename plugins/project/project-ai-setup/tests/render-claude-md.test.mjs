// render-claude-md: fills the template with detected commands, never overwrites, and its output
// passes the CLAUDE.md check apart from the sections left for the project to fill.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { read, run, tree } from './helpers.mjs';

const SCRIPT = 'skills/set-up-claude-code/scripts/render-claude-md.mjs';
const render = (root, ...args) => run(SCRIPT, [root, ...args]);

test('a node project gets its exact commands and the guard line when guardrails is enabled', () => {
  const root = tree({
    'package.json': { name: 'shop', description: 'Order intake service.', scripts: { test: 'vitest', build: 'tsc -b' }, devDependencies: { vitest: '1' } },
  });
  const r = render(root, '--plugins', 'quality-guardrails');
  assert.equal(r.code, 0, r.stderr);
  const text = r.stdout;
  assert.match(text, /^# /);
  assert.match(text, /^Order intake service\.$/m);
  assert.match(text, /^- Test: `npm test`$/m);
  assert.match(text, /^- One test: `npx vitest run <file>`$/m);
  assert.match(text, /^- Build: `npm run build`$/m);
  assert.match(text, /<!-- Not found: lint, format\./);
  assert.match(text, /When a hook blocks a call, say what was blocked and stop\./);
  for (const heading of ['Commands', 'Layout', 'Invariants', 'Gotchas', 'Done means']) assert.match(text, new RegExp(`^## ${heading}$`, 'm'));
  assert.ok(!/\{\{/.test(text), 'no placeholder is left');
});

test('without guardrails there is no guard line', () => {
  const r = render(tree({ 'go.mod': 'module x\n' }));
  assert.doesNotMatch(r.stdout, /When a hook blocks/);
  assert.match(r.stdout, /^- Test: `go test \.\/\.\.\.`$/m);
});

test('several stacks get one block each, with the folder to run from', () => {
  const r = render(tree({ 'package.json': { name: 'w', scripts: { test: 'jest' } }, 'api/pyproject.toml': '[project]\nname = "api"\ndependencies = ["pytest"]\n' }));
  assert.match(r.stdout, /^### Node \/ TypeScript$/m);
  assert.match(r.stdout, /^### Python \(run from `api\/`\)$/m);
  assert.match(r.stdout, /^- Test: `pytest`$/m);
});

test('an AGENTS.md is imported, not copied', () => {
  const r = render(tree({ 'AGENTS.md': '# Shared rules\n', 'Cargo.toml': '[package]\nname = "c"\n' }));
  assert.match(r.stdout, /^@AGENTS\.md\n\n# /);
});

test('--write creates CLAUDE.md, and the result has no major finding', () => {
  const root = tree({ 'package.json': { name: 'x', scripts: { test: 'node --test' } } });
  const w = render(root, '--write');
  assert.equal(w.code, 0, w.stderr);
  assert.match(w.stdout, /wrote CLAUDE\.md/);
  const c = run('bin/ai-setup-check-md', ['CLAUDE.md'], { cwd: root });
  assert.equal(c.code, 0, c.stdout);
  assert.ok(!c.stdout.includes('major'), c.stdout);
});

test('an existing CLAUDE.md is never overwritten', () => {
  const root = tree({ 'CLAUDE.md': '# mine\n', 'go.mod': 'module x\n' });
  const r = render(root, '--write');
  assert.equal(r.code, 3);
  assert.match(r.stderr, /exists\. Not overwritten/);
  assert.equal(read(root, 'CLAUDE.md'), '# mine\n');
  const beside = render(root, '--write', '--out', 'CLAUDE.proposed.md');
  assert.equal(beside.code, 0, beside.stderr);
  assert.match(read(root, 'CLAUDE.proposed.md'), /^- Test: `go test/m);
});

test('a .claude/CLAUDE.md also counts as existing', () => {
  const root = tree({ '.claude/CLAUDE.md': '# mine\n' });
  assert.equal(render(root, '--write').code, 3);
});

// Security review: a repo can ship a symlink where a file should go. Never write through it.
test('--write refuses a dangling CLAUDE.md symlink and creates nothing at its target', () => {
  const root = tree({ 'go.mod': 'module x\n' });
  const outside = tree({});
  const target = path.join(outside, '.zshenv');
  fs.symlinkSync(target, path.join(root, 'CLAUDE.md'));
  const r = render(root, '--write');
  assert.notEqual(r.code, 0);
  assert.equal(fs.existsSync(target), false, 'the symlink target was created');
  assert.match(r.stderr, /symlink/);
  assert.equal(r.stderr.trim().split('\n').length, 1);
});

test('--write refuses a CLAUDE.md symlink to a real file and leaves that file alone', () => {
  const root = tree({ 'go.mod': 'module x\n' });
  const outside = tree({ 'notes.md': 'keep\n' });
  fs.symlinkSync(path.join(outside, 'notes.md'), path.join(root, 'CLAUDE.md'));
  const r = render(root, '--write');
  assert.notEqual(r.code, 0);
  assert.equal(fs.readFileSync(path.join(outside, 'notes.md'), 'utf8'), 'keep\n');
});

test('--write --out refuses a dangling symlink', () => {
  const root = tree({ 'go.mod': 'module x\n' });
  const outside = tree({});
  const target = path.join(outside, 'x');
  fs.symlinkSync(target, path.join(root, 'OTHER.md'));
  const r = render(root, '--write', '--out', 'OTHER.md');
  assert.notEqual(r.code, 0);
  assert.equal(fs.existsSync(target), false);
});
