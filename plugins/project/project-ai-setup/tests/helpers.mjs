// Shared test helpers: throwaway project trees and a runner for the plugin's scripts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = path.resolve(PLUGIN, '../../..');

const made = [];
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

// files: { 'rel/path': 'text' | object (written as JSON) | null (empty folder) }
export function tree(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-setup-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    if (body === null) { fs.mkdirSync(full, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  }
  return root;
}

// Runs a script with HOME pointed at an empty folder, so no real marketplace record is found.
export function run(script, args = [], { cwd } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-setup-home-'));
  made.push(home);
  const env = { ...process.env, HOME: home };
  delete env.CLAUDE_PLUGIN_ROOT;
  const result = spawnSync(process.execPath, [path.join(PLUGIN, script), ...args], { cwd, env, encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
export const readJson = (root, rel) => JSON.parse(read(root, rel));
