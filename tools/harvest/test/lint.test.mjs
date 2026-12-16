import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lintPlugin } from '../src/lint.mjs';
import { loadTerms } from '../src/public.mjs';

const AGENT = `---
name: reviewer
description: Use to review a change before it merges and return a verdict.
tools: Read, Grep, Glob, Bash
model: sonnet
---

You review changes.

## Scope

- Owns: the diff.

## Process

1. Read the diff.

## Output

One line per finding.

## Rules

- Never edit code.
`;

const SKILL = `---
name: write-spec
description: Write a spec. Use when a feature needs one.
---

# Write a spec

## When to use

- A new feature.

## Inputs

- The idea.

## Steps

1. Write it.

## Output

The spec.

## Checks

- It has acceptance criteria.
`;

// A repo with one plugin that follows every convention. Each test breaks one thing.
function fixture() {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-')));
  const put = (rel, text) => {
    const full = path.join(repo, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  put('.claude-plugin/marketplace.json', JSON.stringify({ name: 'kit', owner: { name: 'Owner' }, plugins: [] }));
  put('plugins/demo/demo-kit/.claude-plugin/plugin.json', JSON.stringify({ name: 'demo-kit', version: '0.1.0', description: 'Demo.', author: { name: 'Jane Private' } }));
  put('plugins/demo/demo-kit/README.md', '# demo-kit\n\n```\nclaude plugin install demo-kit@kit\n```\n');
  put('plugins/demo/demo-kit/agents/reviewer.md', AGENT);
  put('plugins/demo/demo-kit/skills/write-spec/SKILL.md', SKILL);
  put('plugins/demo/demo-kit/commands/review.md', '---\ndescription: Review the diff.\n---\n\n1. Run the reviewer.\n');
  put('plugins/demo/demo-kit/workflows/audit.js', "export const meta = { name: 'audit' }\n");
  return { repo, put, lint: (options) => lintPlugin(repo, 'demo/demo-kit', options) };
}

test('a plugin that follows the conventions is clean', () => {
  assert.deepEqual(fixture().lint(), []);
});

test('a plugin must sit in a domain folder and carry the domain in its name', () => {
  const fx = fixture();
  fs.renameSync(path.join(fx.repo, 'plugins/demo/demo-kit'), path.join(fx.repo, 'plugins/demo/kit'));
  assert.equal(lintPlugin(fx.repo, 'demo/kit')[0], 'kit/.: must sit at plugins/<domain>/<domain>-<function>, found plugins/demo/kit');
  fs.renameSync(path.join(fx.repo, 'plugins/demo/kit'), path.join(fx.repo, 'plugins/demo/demo-claude-kit'));
  assert.match(lintPlugin(fx.repo, 'demo/demo-claude-kit')[0], /must not contain "claude"/);
});

test('manifest and README problems are reported', () => {
  const fx = fixture();
  fx.put('plugins/demo/demo-kit/.claude-plugin/plugin.json', JSON.stringify({ name: 'other', description: 'Demo.' }));
  fx.put('plugins/demo/demo-kit/README.md', '# old-name\n');
  assert.deepEqual(fx.lint(), [
    'demo-kit/.claude-plugin/plugin.json: missing "version"',
    'demo-kit/.claude-plugin/plugin.json: missing "author"',
    'demo-kit/.claude-plugin/plugin.json: name does not match the folder',
    'demo-kit/README.md: first line must be "# demo-kit"',
    'demo-kit/README.md: missing the install line "claude plugin install demo-kit@kit"',
  ]);
});

test('an agent must have ordered frontmatter, a trigger description, a model and the four sections', () => {
  const fx = fixture();
  fx.put('plugins/demo/demo-kit/agents/reviewer.md', AGENT
    .replace('tools: Read, Grep, Glob, Bash\nmodel: sonnet', 'model: fable\ntools: Read')
    .replace('description: Use to review', 'description: Reviews')
    .replace('## Rules', '## Notes'));
  assert.deepEqual(fx.lint(), [
    'demo-kit/agents/reviewer.md: frontmatter must start with name, description, tools, model in that order',
    'demo-kit/agents/reviewer.md: description must start with "Use when" or "Use to"',
    'demo-kit/agents/reviewer.md: model must be haiku, sonnet or opus',
    'demo-kit/agents/reviewer.md: missing section "## Rules"',
  ]);
});

test('names must match their files, and agents and commands must be flat', () => {
  const fx = fixture();
  fx.put('plugins/demo/demo-kit/agents/team/lead.md', AGENT);
  fx.put('plugins/demo/demo-kit/commands/team/go.md', '---\ndescription: Go.\n---\n\nGo.\n');
  fx.put('plugins/demo/demo-kit/skills/other-name/SKILL.md', SKILL);
  assert.deepEqual(fx.lint(), [
    'demo-kit/agents/team/lead.md: agents/ must be flat',
    'demo-kit/agents/team/lead.md: name does not match the file name',
    'demo-kit/commands/team/go.md: commands/ must be flat',
    'demo-kit/skills/other-name/SKILL.md: name does not match the folder name',
  ]);
});

test('length limits, section order, missing frontmatter and workflow shape are checked', () => {
  const fx = fixture();
  fx.put('plugins/demo/demo-kit/agents/reviewer.md', AGENT + '\n'.repeat(70) + '- one more rule\n');
  fx.put('plugins/demo/demo-kit/skills/write-spec/SKILL.md', SKILL.replace('## Inputs\n\n- The idea.\n\n', '') + '\n## Inputs\n\n- The idea.\n');
  fx.put('plugins/demo/demo-kit/commands/review.md', 'No frontmatter.\n');
  fx.put('plugins/demo/demo-kit/workflows/audit.js', "const x = 1\nexport const meta = { name: 'audit' }\n");
  assert.deepEqual(fx.lint(), [
    'demo-kit/agents/reviewer.md: body is 88 lines, limit 70',
    'demo-kit/commands/review.md: needs frontmatter with a description',
    'demo-kit/skills/write-spec/SKILL.md: section "## Steps" is out of order',
    'demo-kit/workflows/audit.js: must begin with "export const meta"',
  ]);
});

test('a plugin with hooks needs wiring and tests', () => {
  const fx = fixture();
  fx.put('plugins/demo/demo-kit/hooks/guard.sh', '#!/bin/sh\n');
  assert.equal(fx.lint().length, 2);
  fx.put('plugins/demo/demo-kit/hooks/hooks.json', JSON.stringify({ hooks: {} }));
  fx.put('plugins/demo/demo-kit/tests/guard.test.mjs', '// tests\n');
  assert.deepEqual(fx.lint(), []);
});

test('private terms and emojis are reported by file and line, the term is never printed, and the author field is exempt', () => {
  const fx = fixture();
  fx.put('tools/harvest/.data/banned-terms.txt', '# private names\nacme\njane private\n');
  fx.put('plugins/demo/demo-kit/commands/review.md', '---\ndescription: Review the diff.\n---\n\n1. Ask Acme.\n2. Done \u{1F389}\n');
  const problems = fx.lint({ banned: loadTerms(fx.repo, {}) });
  assert.deepEqual(problems, [
    'demo-kit/commands/review.md:5: private term',
    'demo-kit/commands/review.md:6: emoji',
  ]);
  assert.doesNotMatch(problems.join('\n'), /acme|jane/i);
});

test('validate stops on an ambiguous or broken term and names only its line', () => {
  const validate = fileURLToPath(new URL('../bin/validate.mjs', import.meta.url));
  for (const [terms, message] of [
    ['zzfine\nzzsecret.*corp\n', 'private terms: line 2 has regex syntax. Prefix it with re: or text:'],
    ['re:zz(secret\n', 'private terms: line 1 is not a valid regular expression'],
  ]) {
    const run = spawnSync(process.execPath, [validate, '--lint-only'], {
      encoding: 'utf8', env: { ...process.env, HARVEST_REQUIRE_TERMS: '1', HARVEST_PRIVATE_TERMS: terms },
    });
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.equal(run.stderr.trim(), message);
    assert.doesNotMatch(run.stdout + run.stderr, /secret/);
  }
});
