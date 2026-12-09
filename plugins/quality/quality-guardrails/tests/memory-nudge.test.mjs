import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edit, hook, multiEdit, project, write } from './harness.mjs';

const memory = '/home/dev/.claude/projects/-home-dev-app/memory';
const dir = project();

// A nudge is not a block: the tool has already run. Exit code 2 on PostToolUse shows the text to the model.
const nudged = (event, options = { dir }) => hook('memory-nudge', { hook_event_name: 'PostToolUse', ...event }, options);

test('memory-nudge reminds after a memory note is written', () => {
  for (const event of [
    write(`${memory}/feedback_testing.md`, 'always run the linter'),
    edit(`${memory}/project_notes.md`, 'new'),
    multiEdit(`${memory}/topics/build.md`, 'new'),
  ]) {
    const got = nudged(event);
    assert.equal(got.status, 2);
    assert.match(got.stderr, /a reminder, not an error/);
    assert.match(got.stderr, /belongs in the repository/);
    assert.match(got.stderr, /CLAUDE\.md or a file under \.claude\/rules\//);
    assert.equal(got.stdout, '');
  }
});

test('memory-nudge stays silent for everything else', () => {
  for (const event of [
    write(`${memory}/MEMORY.md`, '- index line'),
    write('/home/dev/app/docs/memory/design.md', 'notes'),
    write('/home/dev/app/src/memory/cache.ts', 'code'),
    write(`${memory}/data.json`, '{}'),
    { tool_name: 'Read', tool_input: { file_path: `${memory}/feedback_testing.md` } },
    { tool_name: 'Bash', tool_input: { command: `cat ${memory}/feedback_testing.md` } },
  ]) {
    const got = nudged(event);
    assert.equal(got.status, 0);
    assert.equal(got.stderr, '');
  }
});

test('memory-nudge can be turned off', () => {
  const off = project({ settings: { memory_nudge: { enabled: false } } });
  const got = nudged(write(`${memory}/feedback_testing.md`, 'x'), { dir: off });
  assert.equal(got.status, 0);
  assert.equal(got.stderr, '');
});
