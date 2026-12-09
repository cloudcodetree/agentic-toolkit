import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bash, hook, project, write } from './harness.mjs';

const after = (event) => ({ hook_event_name: 'PostToolUse', tool_response: {}, ...event });
const logOf = (dir) => join(dir, '.claude/quality-guardrails-state/audit.jsonl');
const lines = (dir) => readFileSync(logOf(dir), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

test('audit-log writes nothing unless the project turns it on', () => {
  for (const dir of [project(), project({ settings: {} }), project({ settings: { audit_log: { enabled: false } } })]) {
    const got = hook('audit-log', after(bash('ls -la')), { dir });
    assert.equal(got.decision, 'allow');
    assert.equal(existsSync(join(dir, '.claude/quality-guardrails-state')), false);
  }
});

test('audit-log appends one line per tool call to a folder that ignores itself', () => {
  const dir = project({ settings: { audit_log: { enabled: true } } });
  assert.equal(hook('audit-log', after(bash('npm test')), { dir }).decision, 'allow');
  assert.equal(hook('audit-log', after(write(join(dir, 'src/a.js'))), { dir }).decision, 'allow');
  assert.equal(hook('audit-log', after({ tool_name: 'WebFetch', tool_input: { url: 'https://docs.internal.corp/a' } }), { dir }).decision, 'allow');
  assert.equal(hook('audit-log', after({ tool_name: 'TodoWrite', tool_input: { todos: [] } }), { dir }).decision, 'allow');

  const rows = lines(dir);
  assert.deepEqual(rows.map((row) => row.tool), ['Bash', 'Write', 'WebFetch', 'TodoWrite']);
  assert.deepEqual(rows.map((row) => row.target), ['npm test', join(dir, 'src/a.js'), 'https://docs.internal.corp/a', '']);
  assert.equal(rows[0].session, 'session-1');
  assert.match(rows[0].ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(readFileSync(join(dir, '.claude/quality-guardrails-state/.gitignore'), 'utf8'), '*\n');
});

test('audit-log cuts long targets and never stores a secret-shaped string', () => {
  const dir = project({ settings: { audit_log: { enabled: true } } });
  const token = ['ghp', 'a8Kd02LmQx7Zp4Rt9Vb3Nc6Hy1Wf5Sg0Ju2E'].join('_');
  hook('audit-log', after(bash(`curl -H "Authorization: Bearer ${token}" https://api.internal.corp`)), { dir });
  hook('audit-log', after(bash(`echo ${'y'.repeat(2000)}`)), { dir });
  const [first, second] = lines(dir);
  assert.ok(!first.target.includes(token));
  assert.match(first.target, /\[secret\]/);
  assert.ok(second.target.length < 520);
  assert.match(second.target, /\[cut\]$/);
});
