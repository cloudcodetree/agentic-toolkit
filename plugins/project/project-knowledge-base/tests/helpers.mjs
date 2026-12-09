// Shared test helpers: throwaway project folders, a clean fixture wiki, and runners for the plugin's scripts.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(PLUGIN, 'bin');
export const SET_UP = path.join(PLUGIN, 'skills', 'set-up-knowledge-base', 'scripts', 'set-up.mjs');
export const MIGRATE = path.join(PLUGIN, 'skills', 'migrate-docs-to-knowledge-base', 'scripts', 'migrate.mjs');
export const TODAY = '2026-06-15';

export function tempDir(prefix = 'kb-test-') {
  return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
}

export function writeTree(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

export const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

export function run(script, args = [], { cwd, env = {} } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, KB_TODAY: TODAY, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const kbCheck = (cwd, args = [], env) => run(path.join(BIN, 'kb-check'), args, { cwd, env });
export const kbIndex = (cwd, args = [], env) => run(path.join(BIN, 'kb-index'), args, { cwd, env });

export function front(fields) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      if (!value.length) lines.push(`${key}: []`);
      else lines.push(`${key}:`, ...value.map((v) => `  - ${v}`));
    } else lines.push(`${key}: ${value}`);
  }
  return `${lines.join('\n')}\n---\n`;
}

const base = { owner: 'maintainer', status: 'current', last_verified: '2026-06-01' };
const docsUrl = ['https:', '', 'docs.example.org', 'guide'].join('/');

// A wiki that passes kb-check once kb-index has written its index.
export function cleanWiki() {
  return {
    'HOME.md': `${front({ kind: 'hub', ...base })}
# Example knowledge base

The hub.

## Status

| Area | State | Next step | Updated |
|---|---|---|---|
| Build | Passes on CI | None | 2026-06-01 |

## Open actions

- [ ] Write the export spoke (maintainer, added 2026-06-01)
- [x] Done things are removed, but a ticked box is not open

## Spokes

| Spoke | What lives there |
|---|---|
| [Build](build.md) | How the build works |
| [Search engines](research/search.md) | Which search engine to use |
| [Decision log](decisions.md) | Choices |
| [Lessons](lessons.md) | Hard-won rules |
| [Unverified claims](unverified.md) | No source yet |
| [Index](index.md) | Generated |
`,
    'build.md': `${front({ kind: 'topic', ...base, sources: [] })}
# Build

Back to the [hub](HOME.md).

The build runs one command. See [the search note](research/search.md#findings) and [the log](decisions.md#2026-05-02-use-one-build-command).

## How it works

\`[not a link](missing.md)\` sits in inline code.

\`\`\`
[also not a link](missing.md)
\`\`\`
`,
    'research/search.md': `${front({ kind: 'research', ...base, confidence: 'medium', sources: [docsUrl] })}
# Search engines

Back to the [hub](../HOME.md).

## Summary

- A summary item needs no citation.

## Findings

- The engine indexes in under a second. [1]
- Measured on the sample data set: ([guide](${docsUrl}))

From [the guide](${docsUrl}):

- A lead-in covers this item.
- And this one.

## Inferences

- Our own reasoning needs no citation.

## Sources

1. ${docsUrl}: the vendor guide, read 2026-06-01.
`,
    'decisions.md': `${front({ kind: 'decisions', ...base })}
# Decision log

Back to the [hub](HOME.md).

## 2026-05-02: Use one build command

- **Decision:** one command.
- **Why:** fewer steps.

## 2026-04-01: Keep a wiki

- **Decision:** keep a wiki.
- **Why:** knowledge was lost.
`,
    'lessons.md': `${front({ kind: 'lessons', ...base })}
# Lessons

Back to the [hub](HOME.md).

## 2026-05-20: Check the lock file

- **What happened:** a stale lock file broke the build.
- **Lesson:** delete stale locks before a build.
- **Changed:** [Build](build.md)
`,
    'unverified.md': `${front({ kind: 'unverified', ...base })}
# Unverified claims

Back to the [hub](HOME.md).

- The engine may support fuzzy search. Seen in: a forum post. 2026-05-01
`,
  };
}

// A project folder holding the clean wiki at docs/wiki with its index written.
export function cleanProject(extra = {}) {
  const root = tempDir();
  fs.mkdirSync(path.join(root, '.git'));
  writeTree(path.join(root, 'docs', 'wiki'), { ...cleanWiki(), ...extra });
  const made = kbIndex(root);
  if (made.status !== 0) throw new Error(`fixture index failed: ${made.stderr}`);
  return root;
}

export const findings = (result) => result.stdout.split('\n').filter((line) => /^(error|warning) \| /.test(line));
