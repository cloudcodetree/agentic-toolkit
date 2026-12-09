// ai-setup-settings: dry run by default, adds only, dedupes old and new rule spellings,
// reports conflicts instead of moving rules, never flips a plugin someone switched off.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { read, readJson, run, tree } from './helpers.mjs';

const settings = (root, ...args) => run('bin/ai-setup-settings', [root, ...args]);

test('a dry run prints the change list and writes nothing', () => {
  const root = tree({ 'package.json': { name: 'x', scripts: { test: 'vitest' } } });
  const r = settings(root, '--plugins', 'quality-guardrails');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^\.claude\/settings\.json: new file/m);
  assert.match(r.stdout, /\+ permissions\.allow\s+Bash\(npm test \*\)/);
  assert.match(r.stdout, /\+ enabledPlugins\s+quality-guardrails@agentic-toolkit/);
  assert.match(r.stdout, /Nothing written/);
  assert.equal(fs.existsSync(path.join(root, '.claude')), false);
});

test('--write creates the policy for a node project and enables the plugins', () => {
  const root = tree({ 'package.json': { name: 'x', scripts: { test: 'vitest', lint: 'eslint .' } }, '.git/HEAD': 'ref: refs/heads/main\n' });
  const r = settings(root, '--plugins', 'quality-guardrails,quality-code-review', '--write');
  assert.equal(r.code, 0, r.stderr);
  const s = readJson(root, '.claude/settings.json');
  for (const rule of ['Bash(npm test *)', 'Bash(npm run lint *)', 'Bash(git diff --stat)']) assert.ok(s.permissions.allow.includes(rule), rule);
  for (const rule of ['Bash(git push *)', 'Bash(npm install *)', 'Bash(node *)']) assert.ok(s.permissions.ask.includes(rule), rule);
  for (const rule of ['Bash(curl * | sh)', 'Read(.env)', 'Read(.env.*)']) assert.ok(s.permissions.deny.includes(rule), rule);
  assert.ok(!s.permissions.deny.includes('Bash(rm -rf /*)'), 'rm -rf rules are opt-in');
  assert.deepEqual(s.enabledPlugins, { 'quality-guardrails@agentic-toolkit': true, 'quality-code-review@agentic-toolkit': true });
  assert.equal(s.hooks, undefined, 'no hooks are seeded');
  assert.match(read(root, '.gitignore'), /^\.claude\/settings\.local\.json$/m);
  assert.match(read(root, '.gitignore'), /^CLAUDE\.local\.md$/m);
});

test('a second run changes nothing', () => {
  const root = tree({ 'pyproject.toml': '[project]\nname = "p"\n', '.gitignore': 'dist/\n' });
  settings(root, '--plugins', 'quality-guardrails', '--write');
  const before = read(root, '.claude/settings.json') + read(root, '.gitignore');
  const r = settings(root, '--plugins', 'quality-guardrails', '--write');
  assert.match(r.stdout, /Nothing to change\./);
  assert.equal(read(root, '.claude/settings.json') + read(root, '.gitignore'), before);
});

test('existing entries stay first and untouched; the old :* spelling counts as present', () => {
  const root = tree({
    'go.mod': 'module x\n',
    '.claude/settings.json': { model: 'sonnet', permissions: { allow: ['Bash(make *)', 'Bash(go test:*)'], deny: ['Bash(chmod 777:*)'] } },
  });
  const r = settings(root, '--write');
  assert.equal(r.code, 0, r.stderr);
  const s = readJson(root, '.claude/settings.json');
  assert.equal(s.model, 'sonnet');
  assert.deepEqual(s.permissions.allow.slice(0, 2), ['Bash(make *)', 'Bash(go test:*)']);
  assert.ok(!s.permissions.allow.includes('Bash(go test *)'), 'no duplicate in the new spelling');
  assert.equal(s.permissions.deny.filter((rule) => rule.startsWith('Bash(chmod 777')).length, 1);
});

test('a rule the project put in another list is reported, not moved', () => {
  const root = tree({ '.claude/settings.json': { permissions: { allow: ['Bash(git push *)'] } } });
  const r = settings(root, '--write');
  assert.match(r.stdout, /! Bash\(git push \*\) is in permissions\.allow\. The policy puts it in ask\. Left as it is\./);
  const s = readJson(root, '.claude/settings.json');
  assert.ok(!(s.permissions.ask ?? []).includes('Bash(git push *)'));
});

test('a plugin switched off on purpose stays off', () => {
  const root = tree({ '.claude/settings.json': { enabledPlugins: { 'quality-guardrails@agentic-toolkit': false } } });
  const r = settings(root, '--no-policy', '--plugins', 'quality-guardrails', '--write');
  assert.match(r.stdout, /switched off in this file\. Left off\./);
  assert.equal(readJson(root, '.claude/settings.json').enabledPlugins['quality-guardrails@agentic-toolkit'], false);
});

test('--deny-rm adds the destructive rm rules and --marketplace-repo records the marketplace', () => {
  const root = tree();
  settings(root, '--deny-rm', '--plugins', 'quality-guardrails', '--marketplace', 'shelf', '--marketplace-repo', 'example-org/shelf', '--write');
  const s = readJson(root, '.claude/settings.json');
  assert.ok(s.permissions.deny.includes('Bash(rm -rf /*)'));
  assert.ok(s.permissions.deny.includes('Bash(rm -rf ~*)'));
  assert.deepEqual(s.enabledPlugins, { 'quality-guardrails@shelf': true });
  assert.deepEqual(s.extraKnownMarketplaces, { shelf: { source: { source: 'github', repo: 'example-org/shelf' } } });
});

test('--no-policy touches only plugin switches', () => {
  const root = tree();
  settings(root, '--no-policy', '--plugins', 'engineering-feature-delivery', '--write');
  assert.deepEqual(readJson(root, '.claude/settings.json'), { enabledPlugins: { 'engineering-feature-delivery@agentic-toolkit': true } });
});

test('--stacks overrides detection and rejects an unknown stack', () => {
  const root = tree();
  settings(root, '--stacks', 'rust', '--write');
  assert.ok(readJson(root, '.claude/settings.json').permissions.allow.includes('Bash(cargo test *)'));
  const bad = settings(root, '--stacks', 'cobol');
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /unknown stack: cobol/);
});

test('a broken settings file stops the run and is left as it was', () => {
  const root = tree({ '.claude/settings.json': '{ "permissions": ' });
  const r = settings(root, '--write');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /not valid JSON/);
  assert.equal(read(root, '.claude/settings.json'), '{ "permissions": ');
});

test('no .gitignore is created outside a git repository', () => {
  const root = tree();
  settings(root, '--write');
  assert.equal(fs.existsSync(path.join(root, '.gitignore')), false);
});

test('--json reports the same plan in a form a script can read', () => {
  const root = tree({ 'Cargo.toml': '[package]\nname = "c"\n' });
  const r = settings(root, '--json');
  const out = JSON.parse(r.stdout);
  assert.equal(out.created, true);
  assert.equal(out.written, false);
  assert.ok(out.changes.some((c) => c.field === 'permissions.allow' && c.value === 'Bash(cargo test *)'));
});

// Security review: rules that run with no prompt must not run commands, write files or read .env.
const policyFor = (files, ...args) => {
  const root = tree(files);
  settings(root, ...args, '--write');
  return readJson(root, '.claude/settings.json').permissions;
};

test('allow has no rg, no cat and no wildcard git diff', () => {
  const { allow } = policyFor({ 'package.json': { name: 'x' } });
  for (const rule of ['Bash(rg *)', 'Bash(cat *)', 'Bash(git diff *)']) assert.ok(!allow.includes(rule), rule);
  assert.ok(!allow.some((rule) => /^Bash\(rg\b/.test(rule)), 'no rg rule at all');
  assert.ok(!allow.some((rule) => /^Bash\(git diff .*\*\)$/.test(rule)), 'git diff stays narrow');
  assert.ok(allow.includes('Bash(git diff --stat)'), 'a narrow git diff form stays');
});

test('deny blocks rg --pre, git --output and --ext-diff (and their short prefixes), and .env reads through shell readers', () => {
  const { deny } = policyFor({});
  const want = [
    'Bash(rg --pre*)', 'Bash(rg * --pre*)',
    'Bash(git diff --ou*)', 'Bash(git diff * --ou*)',
    'Bash(git log --ou*)', 'Bash(git log * --ou*)',
    'Bash(git show --ou*)', 'Bash(git show * --ou*)',
    'Bash(git diff --ext*)', 'Bash(git diff * --ext*)',
    'Bash(cat .env*)', 'Bash(cat * .env*)',
  ];
  for (const rule of want) assert.ok(deny.includes(rule), rule);
});

test('allowed shell readers that could read .env are denied for .env paths', () => {
  const { allow, deny } = policyFor({});
  for (const cmd of ['head', 'tail', 'grep']) {
    if (allow.includes(`Bash(${cmd} *)`)) {
      assert.ok(deny.includes(`Bash(${cmd} .env*)`) && deny.includes(`Bash(${cmd} * .env*)`), `${cmd} on .env`);
    }
  }
});

test('go projects deny the flags that run another program', () => {
  const { deny } = policyFor({ 'go.mod': 'module x\n' });
  for (const rule of ['Bash(go * -exec*)', 'Bash(go * -toolexec*)', 'Bash(go * -vettool*)']) assert.ok(deny.includes(rule), rule);
});

// Security review: never write through a symlink, dangling or not.
const link = (root, rel, target) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.symlinkSync(target, path.join(root, rel));
};

test('--write refuses a dangling .claude/settings.json symlink', () => {
  const root = tree({ 'package.json': { name: 'x' } });
  const target = path.join(tree({}), 'planted.json');
  link(root, '.claude/settings.json', target);
  const r = settings(root, '--plugins', 'quality-guardrails', '--write');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /symlink/);
  assert.equal(fs.existsSync(target), false);
});

test('--write refuses a settings.json symlink to a real file and leaves it alone', () => {
  const root = tree({ 'package.json': { name: 'x' } });
  const outside = tree({ 'real.json': '{}\n' });
  link(root, '.claude/settings.json', path.join(outside, 'real.json'));
  const r = settings(root, '--plugins', 'quality-guardrails', '--write');
  assert.notEqual(r.code, 0);
  assert.equal(fs.readFileSync(path.join(outside, 'real.json'), 'utf8'), '{}\n');
});

test('--write refuses a dangling .gitignore symlink and writes nothing at all', () => {
  const root = tree({ 'package.json': { name: 'x' }, '.git/HEAD': 'ref: refs/heads/main\n' });
  const target = path.join(tree({}), '.bashrc');
  link(root, '.gitignore', target);
  const r = settings(root, '--plugins', 'quality-guardrails', '--write');
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /symlink/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(root, '.claude', 'settings.json')), false, 'no partial write');
});

test('--write refuses a .gitignore symlink to a real file and leaves it alone', () => {
  const root = tree({ 'package.json': { name: 'x' }, '.git/HEAD': 'ref: refs/heads/main\n' });
  const outside = tree({ 'ignore.txt': 'node_modules\n' });
  link(root, '.gitignore', path.join(outside, 'ignore.txt'));
  const r = settings(root, '--plugins', 'quality-guardrails', '--write');
  assert.notEqual(r.code, 0);
  assert.equal(fs.readFileSync(path.join(outside, 'ignore.txt'), 'utf8'), 'node_modules\n');
});
