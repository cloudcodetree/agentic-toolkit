// hooks.json wires every hook, through the launcher, with ${CLAUDE_PLUGIN_ROOT}.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLUGIN } from './harness.mjs';

const wiring = JSON.parse(readFileSync(join(PLUGIN, 'hooks/hooks.json'), 'utf8'));
const entries = [];
for (const [event, groups] of Object.entries(wiring.hooks)) {
  for (const group of groups) {
    for (const item of group.hooks) entries.push({ event, matcher: group.matcher, ...item });
  }
}
const nameOf = (entry) => entry.command.trim().split(' ').pop();
const hooks = readdirSync(join(PLUGIN, 'hooks')).filter((name) => name.endsWith('.py')).map((name) => name.slice(0, -3));

test('hooks.json has the top-level hooks key and only command hooks', () => {
  assert.deepEqual(Object.keys(wiring), ['hooks']);
  for (const entry of entries) {
    assert.equal(entry.type, 'command');
    assert.ok(Number.isInteger(entry.timeout) && entry.timeout > 0, `${entry.command} has a timeout in seconds`);
  }
});

test('every wired command runs the launcher from the plugin root', () => {
  for (const entry of entries) {
    assert.match(entry.command, /^bash "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/run\.sh" [a-z-]+$/);
    assert.ok(existsSync(join(PLUGIN, 'hooks', `${nameOf(entry)}.py`)), `${nameOf(entry)}.py exists`);
  }
});

test('every hook is wired once, on its event, even when it is off by default', () => {
  assert.deepEqual(entries.map(nameOf).sort(), [...hooks].sort());
  const byName = Object.fromEntries(entries.map((entry) => [nameOf(entry), entry]));
  assert.equal(byName['session-context'].event, 'SessionStart');
  assert.equal(byName['quality-gate'].event, 'Stop');
  assert.equal(byName['audit-log'].event, 'PostToolUse');
  assert.equal(byName['memory-nudge'].event, 'PostToolUse');
  for (const name of ['secrets-guard', 'git-guard', 'path-guard', 'token-guard']) {
    assert.equal(byName[name].event, 'PreToolUse', name);
  }
});

test('the write guards cover every writing tool and Bash', () => {
  const byName = Object.fromEntries(entries.map((entry) => [nameOf(entry), entry]));
  for (const name of ['secrets-guard', 'path-guard']) {
    assert.deepEqual(byName[name].matcher.split('|').sort(), ['Bash', 'Edit', 'MultiEdit', 'NotebookEdit', 'Write']);
  }
  assert.equal(byName['git-guard'].matcher, 'Bash');
  assert.deepEqual(byName['token-guard'].matcher.split('|').sort(), ['Agent', 'Bash', 'Read', 'Task', 'Workflow']);
});

test('the quality gate is given longer than its own longest test run', () => {
  const gate = entries.find((entry) => nameOf(entry) === 'quality-gate');
  const source = readFileSync(join(PLUGIN, 'hooks/quality-gate.py'), 'utf8');
  const longest = Number(/^MAX_SECONDS = (\d+)/m.exec(source)[1]);
  assert.ok(gate.timeout > longest);
});

test('the README documents every setting the hooks read', () => {
  const readme = readFileSync(join(PLUGIN, 'README.md'), 'utf8');
  const lib = readFileSync(join(PLUGIN, 'hooks/lib/guardlib.py'), 'utf8');
  const block = lib.slice(lib.indexOf('DEFAULTS = {'), lib.indexOf('# Keys whose value'));
  const keys = [];
  let section = '';
  for (const line of block.split('\n')) {
    const top = /^ {4}"([a-z_]+)": (.*)$/.exec(line);
    const inner = /^ {8}"([a-z_]+)":/.exec(line);
    if (top) {
      section = top[2].startsWith('{') && !top[2].includes('}') ? `${top[1]}.` : '';
      if (!section) {
        const inline = [...top[2].matchAll(/"([a-z_]+)":/g)].map((match) => `${top[1]}.${match[1]}`);
        keys.push(...(inline.length ? inline : [top[1]]));
      }
    } else if (inner && section) {
      keys.push(section + inner[1]);
    }
  }
  assert.ok(keys.length > 20, `found ${keys.length} settings`);
  for (const key of keys) assert.ok(readme.includes(`\`${key}\``), `README documents ${key}`);
});
