// The hooks' state files never write through a symlink: a repository cannot point one at a file outside it.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bash, hook, project, put, tempDir, trust } from './harness.mjs';

const STATE = '.claude/quality-guardrails-state';
const after = (event) => ({ hook_event_name: 'PostToolUse', tool_response: {}, ...event });
const stop = { hook_event_name: 'Stop', stop_hook_active: false };

// A file outside the project with known content, and a path beside it that does not exist yet.
function outside() {
  const dir = tempDir();
  return { file: put(dir, 'victim.txt', 'keep\n'), missing: join(dir, 'made-by-hook.txt'), dir };
}

function audited(link) {
  const dir = project({ settings: { audit_log: { enabled: true } } });
  mkdirSync(join(dir, STATE), { recursive: true });
  put(dir, `${STATE}/.gitignore`, '*\n');
  symlinkSync(link, join(dir, STATE, 'audit.jsonl'));
  return dir;
}

test('audit-log does not append through a symlinked log file', () => {
  const away = outside();
  const dir = audited(away.file);
  const got = hook('audit-log', after(bash('ls')), { dir });
  assert.equal(got.decision, 'allow');
  assert.equal(readFileSync(away.file, 'utf8'), 'keep\n');
  assert.match(got.stderr, /audit-log: the audit line was not written/);
});

test('audit-log does not create the target of a dangling symlink', () => {
  const away = outside();
  const dir = audited(away.missing);
  hook('audit-log', after(bash('ls')), { dir });
  assert.equal(existsSync(away.missing), false);
});

test('no state is written into a symlinked state folder or .claude folder', () => {
  for (const linked of [STATE, '.claude']) {
    const away = outside();
    const dir = project();
    if (linked === '.claude') {
      put(away.dir, 'quality-guardrails.json', JSON.stringify({ audit_log: { enabled: true } }));
      symlinkSync(away.dir, join(dir, '.claude'), 'dir');
    } else {
      mkdirSync(join(dir, '.claude'));
      put(dir, '.claude/quality-guardrails.json', JSON.stringify({ audit_log: { enabled: true } }));
      symlinkSync(away.dir, join(dir, STATE), 'dir');
    }
    const got = hook('audit-log', after(bash('ls')), { dir });
    assert.equal(got.decision, 'allow');
    assert.equal(existsSync(join(away.dir, 'audit.jsonl')), false, `${linked}: no log outside the project`);
    assert.equal(existsSync(join(away.dir, '.gitignore')), false, `${linked}: no .gitignore outside the project`);
    if (linked === STATE) assert.equal(existsSync(join(away.dir, 'quality-guardrails-state')), false);
    assert.match(got.stderr, /a symlink or not a folder/);
  }
});

test('the state folder .gitignore is never written through a dangling symlink', () => {
  const away = outside();
  const dir = project({ settings: { audit_log: { enabled: true } } });
  mkdirSync(join(dir, STATE), { recursive: true });
  symlinkSync(away.missing, join(dir, STATE, '.gitignore'));
  hook('audit-log', after(bash('ls')), { dir });
  assert.equal(existsSync(away.missing), false);
  assert.ok(existsSync(join(dir, STATE, 'audit.jsonl')), 'the log itself is still written');
});

test('quality-gate replaces a symlinked state file instead of writing through it', () => {
  const away = outside();
  const dir = project({ repo: true, settings: { quality_gate: { enabled: true, command: 'exit 0' } } });
  trust(dir);
  mkdirSync(join(dir, STATE), { recursive: true });
  put(dir, `${STATE}/.gitignore`, '*\n');
  symlinkSync(away.file, join(dir, STATE, 'quality-gate.json'));
  const got = hook('quality-gate', stop, { dir });
  assert.equal(got.decision, 'allow', got.stderr);
  assert.equal(readFileSync(away.file, 'utf8'), 'keep\n');
  assert.equal(lstatSync(join(dir, STATE, 'quality-gate.json')).isSymbolicLink(), false);
  assert.match(readFileSync(join(dir, STATE, 'quality-gate.json'), 'utf8'), /"passed"/);
});
