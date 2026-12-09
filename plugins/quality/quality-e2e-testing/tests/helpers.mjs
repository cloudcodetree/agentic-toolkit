// Shared by the tests: temporary folders, the plugin's paths, and a way to run a bin script.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = join(PLUGIN, 'bin');

export const tempDir = (prefix = 'e2e-test-') => mkdtempSync(join(tmpdir(), prefix));

/** Writes `files` ({ relative path: text or object }) under `root`. */
export function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return root;
}

/** Runs bin/<name> in `cwd` with extra environment; returns { status, stdout, stderr }. */
export function runBin(name, args, { cwd, env = {}, timeout = 120_000 } = {}) {
  const run = spawnSync(process.execPath, [join(BIN, name), ...args], {
    cwd, encoding: 'utf8', timeout, env: { ...process.env, CI: '', GITHUB_ACTIONS: '', E2E_ONLY: '', E2E_ALL: '', ...env },
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** An executable stand-in for the claude command line. It reads judge-input.md in its folder and
 *  answers `doubt` for any sentence matching `doubtPattern`, `pass` for the rest. */
export function fakeClaude(dir, doubtPattern = 'CANARY|overlaps') {
  const path = join(dir, 'fake-claude.mjs');
  writeFileSync(path, [
    '#!/usr/bin/env node',
    "import { readFileSync, appendFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(join(dir, 'fake-claude.log'))}, JSON.stringify(process.argv.slice(2, -1)) + '\\n');`,
    "const text = readFileSync('judge-input.md', 'utf8');",
    "const blocks = text.split(/^## /m).filter(Boolean).map(b => ({ id: b.split('\\n')[0].trim(), says: /Should show: (.*)/.exec(b)[1] }));",
    `const doubt = new RegExp(${JSON.stringify(doubtPattern)});`,
    "const verdicts = blocks.map(b => ({ id: b.id, verdict: doubt.test(b.says) ? 'doubt' : 'pass', why: 'read by the fake judge', rule: '' }));",
    "console.log(JSON.stringify({ structured_output: { verdicts }, usage: { input_tokens: 10, output_tokens: 5 } }));",
  ].join('\n'));
  chmodSync(path, 0o755);
  return path;
}
