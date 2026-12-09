// inventory.mjs: lists hand-made pieces, names candidate plugin pieces, finds what depends on .claude/,
// and never prints a value from env, .mcp.json or a local settings file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { REPO, run, tree } from './helpers.mjs';

const SCRIPT = 'skills/migrate-claude-folder/scripts/inventory.mjs';
const SECRET_VALUE = ['not', 'a', 'real', 'value', '7f3a'].join('-');

function project() {
  const root = tree({
    '.claude/agents/code-reviewer.md': '---\nname: code-reviewer\ndescription: Review a diff.\ntools: Read\n---\nbody\n',
    '.claude/agents/billing-expert.md': '---\nname: billing-expert\ndescription: Knows our invoice rules.\n---\nbody\n',
    '.claude/skills/publish-post/SKILL.md': '---\nname: publish-post\ndescription: Publish a draft.\n---\n',
    '.claude/commands/release/notes.md': '---\ndescription: Draft release notes.\n---\n',
    '.claude/rules/api.md': '---\npaths:\n  - "src/api/**"\n---\nUse the error envelope.\n',
    '.claude/hooks/block-secrets.sh': '#!/bin/sh\n',
    '.claude/hooks/guardrails.sh': '#!/bin/sh\n',
    '.claude/hooks/format-node.sh': '#!/bin/sh\n',
    '.claude/hooks/old-thing.sh': '#!/bin/sh\n',
    '.claude/settings.json': {
      permissions: { allow: ['Bash(npm test *)'], deny: ['Read(.env)'] },
      env: { SERVICE_TOKEN: SECRET_VALUE },
      hooks: {
        PreToolUse: [
          { matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/block-secrets.sh"' }] },
          { matcher: 'Bash', hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/guardrails.sh"' }] },
        ],
        PostToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'bash .claude/hooks/format-node.sh' }] }],
        Stop: [{ hooks: [{ type: 'command', command: 'npm test' }] }],
      },
    },
    '.claude/settings.local.json': { env: { LOCAL_KEY: SECRET_VALUE } },
    '.claude/notes.txt': 'x',
    '.mcp.json': { mcpServers: { tracker: { command: 'tracker-mcp', env: { TOKEN: SECRET_VALUE } } } },
    'CLAUDE.md': '# p\n',
    '.githooks/pre-commit': '#!/bin/sh\nsh .claude/hooks/guardrails.sh\n',
    '.github/workflows/ci.yml': 'steps:\n  - run: bash .claude/hooks/block-secrets.sh < event.json\n',
    'docs/setup.md': 'Edit `.claude/rules/api.md` to change the API rules.\nUser settings live in ~/.claude/settings.json.\n',
    'tests/hooks.test.mjs': "const hook = '.claude/hooks/guardrails.sh';\n",
    '.git/config': '[core]\n\thooksPath = .githooks\n',
    '.git/hooks/pre-push': '#!/bin/sh\nexec .claude/hooks/guardrails.sh\n',
    '.git/hooks/pre-commit.sample': 'sample .claude/hooks/x\n',
  });
  fs.mkdirSync(path.join(root, '.agents/skills'), { recursive: true });
  fs.symlinkSync('../../.claude/skills/publish-post', path.join(root, '.agents/skills/publish-post'));
  return root;
}

function catalog() {
  return tree({
    '.claude-plugin/marketplace.json': { name: 'shelf', plugins: [
      { name: 'quality-code-review', source: './plugins/review' },
      { name: 'quality-guardrails', source: './plugins/guard' },
      { name: 'content-personal-website', source: './plugins/site' },
    ] },
    'plugins/review/agents/code-reviewer.md': '---\nname: code-reviewer\n---\n',
    'plugins/guard/hooks/hooks.json': '{"hooks":{}}',
    'plugins/site/skills/publish-post/SKILL.md': '---\nname: publish-post\n---\n',
  });
}

const inventory = (root, ...args) => {
  const r = run(SCRIPT, [root, '--json', ...args]);
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const item = (inv, kind, name) => inv.items.find((i) => i.kind === kind && i.name === name);

test('every kind of piece is listed', () => {
  const inv = inventory(project(), '--catalog', 'none');
  assert.deepEqual([...new Set(inv.items.map((i) => i.kind))].sort(), ['agent', 'command', 'hook', 'rule', 'skill']);
  assert.equal(item(inv, 'command', 'release:notes').detail, 'Draft release notes.');
  assert.equal(item(inv, 'rule', 'api').detail, 'paths: src/api/**');
  assert.match(item(inv, 'rule', 'api').note, /Rules stay in \.claude\/rules\//);
  assert.ok(item(inv, 'hook', 'old-thing.sh'), 'an unregistered hook script is listed');
  assert.deepEqual(inv.other, ['.claude/notes.txt']);
});

test('agents and skills are matched by name against the catalog plugins', () => {
  const inv = inventory(project(), '--catalog', catalog());
  assert.deepEqual(item(inv, 'agent', 'code-reviewer').match, ['quality-code-review:code-reviewer']);
  assert.deepEqual(item(inv, 'skill', 'publish-post').match, ['content-personal-website:publish-post']);
  assert.deepEqual(item(inv, 'agent', 'billing-expert').match, []);
});

test('a role with a different name is matched by synonym and marked as similar', () => {
  const root = tree({
    '.claude/agents/security-auditor.md': '---\nname: security-auditor\ndescription: Audit.\n---\n',
    '.claude/agents/marketing-strategist.md': '---\nname: marketing-strategist\ndescription: Positioning.\n---\n',
  });
  const shelf = tree({
    '.claude-plugin/marketplace.json': { name: 'shelf', plugins: [
      { name: 'quality-code-review', source: './plugins/review' },
      { name: 'business-startup-team', source: './plugins/team' },
      { name: 'engineering-data-pipelines', source: './plugins/data' },
    ] },
    'plugins/review/agents/security-reviewer.md': '---\nname: security-reviewer\n---\n',
    'plugins/team/agents/growth-marketer.md': '---\nname: growth-marketer\n---\n',
    'plugins/data/agents/geospatial-analyst.md': '---\nname: geospatial-analyst\n---\n',
  });
  const inv = inventory(root, '--catalog', shelf);
  assert.deepEqual(item(inv, 'agent', 'security-auditor').match, ['quality-code-review:security-reviewer (similar role)']);
  assert.deepEqual(item(inv, 'agent', 'marketing-strategist').match, ['business-startup-team:growth-marketer (similar role)']);
});

test('a piece named after a person is matched by the role its description opens with', () => {
  const root = tree({
    '.claude/agents/sam.md': '---\nname: sam\ndescription: Security Engineer. A sharp reviewer from a story.\n---\n',
    '.claude/agents/README.md': '# The team\n',
    '.claude/skills/pricing-model/SKILL.md': '---\nname: pricing-model\ndescription: Price it.\n---\n',
  });
  const shelf = tree({
    '.claude-plugin/marketplace.json': { name: 'shelf', plugins: [
      { name: 'quality-code-review', source: './plugins/review' },
      { name: 'business-startup-team', source: './plugins/team' },
    ] },
    'plugins/review/agents/security-reviewer.md': '---\nname: security-reviewer\n---\n',
    'plugins/team/skills/build-pricing-model/SKILL.md': '---\nname: build-pricing-model\n---\n',
  });
  fs.symlinkSync(path.join(root, 'missing.md'), path.join(root, '.claude/agents/gone.md'));
  const inv = inventory(root, '--catalog', shelf);
  assert.deepEqual(item(inv, 'agent', 'sam').match, ['quality-code-review:security-reviewer (role from description)']);
  assert.deepEqual(item(inv, 'skill', 'pricing-model').match, ['business-startup-team:build-pricing-model (similar name)']);
  assert.equal(item(inv, 'agent', 'README'), undefined, 'a README is not a piece');
  assert.match(item(inv, 'agent', 'gone').note, /^broken symlink to .*nothing to migrate/);
});

test('hooks are matched to guardrails pieces with the setting that reproduces them', () => {
  const inv = inventory(project(), '--catalog', catalog());
  const hooks = inv.items.filter((i) => i.kind === 'hook');
  const secrets = hooks.find((h) => h.detail.includes('block-secrets'));
  assert.deepEqual(secrets.match, ['quality-guardrails:secrets-guard']);
  const guard = hooks.find((h) => h.detail.includes('guardrails.sh'));
  assert.deepEqual(guard.match, ['quality-guardrails:git-guard, path-guard']);
  const format = hooks.find((h) => h.detail.includes('format-node'));
  assert.deepEqual(format.match, ['quality-guardrails:format-on-edit']);
  assert.match(format.note, /format_on_edit\.enabled: true/);
  const stop = hooks.find((h) => h.name === 'Stop');
  assert.equal(stop.detail, 'npm test');
  assert.deepEqual(stop.match, ['quality-guardrails:quality-gate']);
});

test('a match to a plugin the catalog lacks says so', () => {
  const small = tree({ '.claude-plugin/marketplace.json': { name: 'shelf', plugins: [] } });
  const inv = inventory(project(), '--catalog', small);
  const secrets = inv.items.find((i) => i.kind === 'hook' && i.detail.includes('block-secrets'));
  assert.deepEqual(secrets.match, ['quality-guardrails:secrets-guard (not in the catalog)']);
});

test('everything outside .claude/ that depends on it is found, with its kind', () => {
  const inv = inventory(project(), '--catalog', 'none');
  const kinds = (file) => inv.dependents.filter((d) => d.file === file).map((d) => d.kind);
  assert.deepEqual(kinds('.githooks/pre-commit'), ['git hook']);
  assert.deepEqual(kinds('.git/hooks/pre-push'), ['git hook']);
  assert.deepEqual(kinds('.github/workflows/ci.yml'), ['CI']);
  assert.deepEqual(kinds('tests/hooks.test.mjs'), ['test']);
  assert.deepEqual(kinds('docs/setup.md'), ['doc'], 'the user-level ~/.claude path is not a dependent');
  assert.ok(inv.dependents.some((d) => d.kind === 'symlink' && d.file === '.agents/skills/publish-post'));
  assert.ok(inv.dependents.some((d) => d.kind === 'git config' && d.ref === 'core.hooksPath = .githooks'));
  assert.ok(!inv.dependents.some((d) => d.file.endsWith('.sample')));
});

test('values from env, .mcp.json and local settings never appear', () => {
  const root = project();
  const json = run(SCRIPT, [root, '--json', '--catalog', 'none']);
  const md = run(SCRIPT, [root, '--catalog', 'none']);
  for (const out of [json.stdout, md.stdout]) assert.ok(!out.includes(SECRET_VALUE), 'a value leaked');
  const inv = JSON.parse(json.stdout);
  assert.deepEqual(inv.settings['settings.json'].env, ['SERVICE_TOKEN']);
  assert.deepEqual(inv.memory['.mcp.json servers'], ['tracker']);
});

test('hook commands and urls from a local settings file show only the program and origin', () => {
  const root = tree({
    '.claude/settings.json': { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'npm test --silent' }] }] } },
    '.claude/settings.local.json': {
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [
          { type: 'command', command: 'TOKEN=abc123inline ./scripts/notify.sh --key=argsecret' },
          { type: 'command', command: 'env API_KEY=envsecret /usr/local/bin/ping-home "argsecret2"' },
          { type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/audit.sh" --pw argsecret3' },
          { type: 'http', url: 'https://user:pw@hooks.example.com:8443/path?token=querysecret' },
        ] }],
      },
    },
  });
  const json = run(SCRIPT, [root, '--json', '--catalog', 'none']);
  const md = run(SCRIPT, [root, '--catalog', 'none']);
  for (const out of [json.stdout, md.stdout]) {
    for (const secret of ['abc123inline', 'argsecret', 'envsecret', 'argsecret2', 'argsecret3', 'querysecret', 'user:pw']) assert.ok(!out.includes(secret), `leaked ${secret}`);
    for (const shown of ['notify.sh', 'ping-home', 'audit.sh', 'https://hooks.example.com:8443']) assert.ok(out.includes(shown), `missing ${shown}`);
  }
  assert.ok(md.stdout.includes('npm test --silent'), 'shared settings keep the full command');
});

test('the markdown report has the pieces, settings, memory and dependents sections', () => {
  const r = run(SCRIPT, [project(), '--catalog', catalog()]);
  assert.equal(r.code, 0, r.stderr);
  for (const heading of ['## Pieces', '## Settings', '## Memory files', '## Depends on .claude/']) assert.ok(r.stdout.includes(heading), heading);
  assert.match(r.stdout, /\| agent \| code-reviewer \| \.claude\/agents\/code-reviewer\.md \| Review a diff\. \| quality-code-review:code-reviewer \|/);
  assert.match(r.stdout, /env names \(values not shown\): SERVICE_TOKEN/);
});

test('this repository works as the catalog', () => {
  const inv = inventory(project(), '--catalog', REPO);
  assert.deepEqual(item(inv, 'agent', 'code-reviewer').match, ['quality-code-review:code-reviewer']);
});

test('a project with no .claude/ folder exits 3', () => {
  const r = run(SCRIPT, [tree({ 'README.md': '# x' })]);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /no \.claude\/ folder/);
});
