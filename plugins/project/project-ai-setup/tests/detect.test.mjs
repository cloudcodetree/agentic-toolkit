// ai-setup-detect: stacks, commands, permission rules, plugin and MCP fit, existing setup.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPO, run, tree } from './helpers.mjs';

const detect = (root, ...args) => {
  const r = run('bin/ai-setup-detect', [root, '--catalog', 'none', ...args]);
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const names = (items) => items.map((p) => p.name);

test('an empty folder is not a code project and gets no stack', () => {
  const facts = detect(tree());
  assert.deepEqual(facts.stacks, []);
  assert.equal(facts.code, false);
  assert.deepEqual(names(facts.plugins.recommended), []);
  assert.deepEqual(names(facts.plugins.consider), ['quality-guardrails']);
  assert.equal(facts.migrate, false);
});

test('a fresh npm project: the npm init test script is not a test command', () => {
  const facts = detect(tree({ 'package.json': { name: 'x', scripts: { test: 'echo "Error: no test specified" && exit 1' } } }));
  const [node] = facts.stacks;
  assert.equal(node.id, 'node');
  assert.equal(node.manager, 'npm');
  assert.equal(node.commands.install, 'npm install');
  assert.equal(node.commands.test, undefined);
  assert.ok(node.permissions.allow.includes('Bash(npm test *)'));
  assert.deepEqual(names(facts.plugins.recommended), ['quality-guardrails', 'quality-code-review', 'engineering-feature-delivery']);
});

test('the lockfile picks the package manager and scripts become exact commands', () => {
  const facts = detect(tree({
    'package.json': {
      name: 'web', description: 'A shop front.',
      scripts: { test: 'vitest', build: 'tsc -b', lint: 'eslint .', typecheck: 'tsc --noEmit', dev: 'vite', deploy: 'sh deploy.sh' },
      devDependencies: { vitest: '1', typescript: '5', prettier: '3' },
    },
    'pnpm-lock.yaml': '',
    'tsconfig.json': '{}',
  }));
  const [node] = facts.stacks;
  assert.equal(node.manager, 'pnpm');
  assert.equal(facts.purpose, 'A shop front.');
  assert.deepEqual(node.commands, {
    install: 'pnpm install --frozen-lockfile', build: 'pnpm run build', test: 'pnpm test',
    oneTest: 'pnpm exec vitest run <file>', lint: 'pnpm run lint', format: 'pnpm exec prettier --write <file>',
    typecheck: 'pnpm run typecheck', run: 'pnpm run dev',
  });
  assert.ok(node.permissions.allow.includes('Bash(pnpm run build *)'));
  assert.ok(node.permissions.allow.includes('Bash(pnpm exec vitest *)'));
  assert.ok(!node.permissions.allow.some((rule) => rule.includes('deploy')), 'an unknown script such as deploy keeps prompting');
  assert.ok(node.permissions.ask.includes('Bash(pnpm add *)'));
});

test('python with uv prefixes commands and finds ruff, mypy and pytest', () => {
  const facts = detect(tree({
    'pyproject.toml': '[project]\nname = "svc"\ndescription = "A worker."\ndependencies = ["httpx>=0.27"]\n[dependency-groups]\ndev = ["pytest>=8", "mypy"]\n[tool.ruff]\nline-length = 100\n',
    'uv.lock': '',
  }));
  const [py] = facts.stacks;
  assert.equal(py.manager, 'uv');
  assert.equal(facts.purpose, 'A worker.');
  assert.equal(py.commands.test, 'uv run pytest');
  assert.equal(py.commands.oneTest, 'uv run pytest <file>::<test name>');
  assert.equal(py.commands.lint, 'uv run ruff check .');
  assert.equal(py.commands.typecheck, 'uv run mypy .');
  assert.ok(py.permissions.allow.includes('Bash(uv run pytest *)'));
  assert.ok(py.permissions.ask.includes('Bash(python *)'));
});

test('a pip project with a dev extra installs it', () => {
  const facts = detect(tree({ 'pyproject.toml': '[project]\nname = "p"\n[project.optional-dependencies]\ndev = ["pytest"]\n' }));
  assert.equal(facts.stacks[0].commands.install, 'pip install -e ".[dev]"');
  assert.equal(facts.stacks[0].commands.test, 'pytest');
});

test('a bare requirements.txt project uses pip and finds no test command without pytest', () => {
  const facts = detect(tree({ 'requirements.txt': 'requests==2.32\n' }));
  const [py] = facts.stacks;
  assert.equal(py.manager, 'pip');
  assert.equal(py.commands.install, 'pip install -r requirements.txt');
  assert.equal(py.commands.test, undefined);
});

test('go and rust use their fixed commands; golangci config adds its linter', () => {
  const facts = detect(tree({ 'go.mod': 'module example.com/x\n', '.golangci.yml': '', 'engine/Cargo.toml': '[package]\nname = "engine"\n' }));
  const go = facts.stacks.find((s) => s.id === 'go');
  const rust = facts.stacks.find((s) => s.id === 'rust');
  assert.equal(go.commands.test, 'go test ./...');
  assert.equal(go.commands.lint, 'golangci-lint run');
  assert.equal(rust.dir, 'engine');
  assert.equal(rust.commands.typecheck, 'cargo check');
  assert.deepEqual(facts.lsp.map((l) => l.plugin).sort(), ['gopls-lsp', 'rust-analyzer-lsp']);
});

test('workspace members of a root stack are not reported twice; another stack in a subfolder is', () => {
  const facts = detect(tree({
    'package.json': { name: 'mono', workspaces: ['packages/*'] },
    'packages/a/package.json': { name: 'a' },
    'api/pyproject.toml': '[project]\nname = "api"\n',
  }));
  assert.deepEqual(facts.stacks.map((s) => `${s.id}:${s.dir}`), ['node:.', 'python:api']);
});

test('a static site is a website; a bare front-end framework is only a hint', () => {
  const site = detect(tree({ 'package.json': { name: 's', dependencies: { astro: '4' } }, 'src/content/blog/a.md': '# a' }));
  const blog = site.plugins.recommended.find((p) => p.name === 'content-personal-website');
  assert.deepEqual(blog.evidence, ['dependency astro', 'folder src/content/blog']);
  assert.ok(names(site.mcp).includes('Browser automation server'));
  const app = detect(tree({ 'package.json': { name: 'a', dependencies: { next: '15' } } }));
  assert.ok(!names(app.plugins.recommended).includes('content-personal-website'));
  assert.ok(names(app.plugins.consider).includes('content-personal-website'));
});

test('android, audio and data signals each pick their plugin', () => {
  const facts = detect(tree({
    'package.json': { name: 'm', dependencies: { 'react-native': '0.80' } },
    'CMakeLists.txt': 'find_package(JUCE CONFIG REQUIRED)\n',
    'pyproject.toml': '[project]\nname = "d"\ndependencies = ["scrapy", "psycopg[binary]>=3"]\n',
  }));
  const rec = names(facts.plugins.recommended);
  for (const name of ['engineering-android-device', 'engineering-realtime-audio', 'engineering-data-pipelines']) assert.ok(rec.includes(name), name);
  assert.ok(names(facts.mcp).includes('Postgres server'));
});

test('a hand-made .claude folder is counted and suggests a migration', () => {
  const facts = detect(tree({
    '.claude/agents/reviewer.md': '---\nname: reviewer\n---\n',
    '.claude/skills/ship/SKILL.md': '---\nname: ship\n---\n',
    '.claude/rules/api.md': 'rule',
    '.claude/hooks/guard.sh': '#!/bin/sh\n',
    '.claude/settings.json': { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'sh .claude/hooks/guard.sh' }] }] }, enabledPlugins: { 'x@y': false } },
    'AGENTS.md': '# agents',
  }));
  assert.deepEqual(facts.existing.handMade, { agents: 1, skills: 1, commands: 0, hooks: 1, rules: 1, workflows: 0 });
  assert.equal(facts.existing.agentsMd, true);
  assert.deepEqual(facts.existing.enabledPlugins, [{ id: 'x@y', on: false }]);
  assert.equal(facts.migrate, true);
});

test('rules alone do not call for a migration: they stay in the project', () => {
  const facts = detect(tree({ '.claude/rules/api.md': 'rule' }));
  assert.equal(facts.migrate, false);
});

test('with a catalog, only plugins it lists are recommended and unknown ones are listed unrated', () => {
  const catalog = tree({
    '.claude-plugin/marketplace.json': { name: 'shelf', plugins: [{ name: 'quality-guardrails', source: './a' }, { name: 'brand-new-plugin', source: './b', description: 'New.' }] },
  });
  const facts = detect(tree({ 'go.mod': 'module x\n' }), '--catalog', catalog);
  assert.equal(facts.marketplace, 'shelf');
  assert.deepEqual(names(facts.plugins.recommended), ['quality-guardrails']);
  assert.deepEqual(facts.plugins.unrated, [{ name: 'brand-new-plugin', description: 'New.' }]);
});

test('this repository as a catalog lists every plugin the data rates', () => {
  const facts = detect(tree({ 'go.mod': 'module x\n' }), '--catalog', REPO);
  assert.equal(facts.marketplace, 'agentic-toolkit');
  assert.ok(names(facts.plugins.recommended).includes('quality-guardrails'));
});

test('a missing catalog folder is an error, not a silent pass', () => {
  const r = run('bin/ai-setup-detect', [tree(), '--catalog', tree()]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /no \.claude-plugin\/marketplace\.json/);
});
