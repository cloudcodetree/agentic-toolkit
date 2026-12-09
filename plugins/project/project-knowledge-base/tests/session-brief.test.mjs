import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { PLUGIN, cleanProject, front, read, tempDir, writeTree } from './helpers.mjs';

const SCRIPT = path.join(PLUGIN, 'hooks', 'session-brief.sh');
const hasPython = spawnSync('python3', ['--version']).status === 0;
const skip = hasPython ? false : 'python3 is not on this machine';
const event = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup' });

function brief(root, env = {}) {
  const result = spawnSync('bash', [SCRIPT], {
    input: event,
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, KB_TODAY: '2026-06-15', ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const settings = (root, value) => writeTree(root, { '.claude/project-knowledge-base.json': JSON.stringify(value) });

test('hooks.json runs the launcher at session start', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks;
  assert.deepEqual(Object.keys(hooks), ['SessionStart']);
  const command = hooks.SessionStart[0].hooks[0].command;
  assert.equal(command, 'bash "${CLAUDE_PLUGIN_ROOT}/hooks/session-brief.sh"');
  assert.ok(fs.existsSync(SCRIPT));
});

test('with no settings file the hook prints nothing', () => {
  const got = brief(cleanProject());
  assert.equal(got.status, 0);
  assert.equal(got.stdout, '');
  assert.equal(got.stderr, '');
});

test('it is off by default even with a settings file', { skip }, () => {
  const root = cleanProject();
  settings(root, { wiki_dir: 'docs/wiki' });
  const got = brief(root);
  assert.equal(got.status, 0);
  assert.equal(got.stdout, '');
});

test('when on, it prints the open actions and the stale pages in one block', { skip }, () => {
  const root = cleanProject();
  settings(root, { session_brief: true });
  const got = brief(root, { KB_TODAY: '2026-07-15' });
  assert.equal(got.status, 0, got.stderr);
  assert.equal(got.stdout, [
    '[knowledge-base] docs/wiki/HOME.md: 1 open action, 1 stale page',
    'Open actions:',
    '- Write the export spoke (maintainer, added 2026-06-01)',
    'Stale (re-check, then update last_verified):',
    '- research/search.md: last verified 2026-06-01, 44 days ago (limit 30)',
    '',
  ].join('\n'));
});

test('long lists are capped at five lines each', { skip }, () => {
  const root = cleanProject();
  settings(root, { session_brief: true, stale_after_days: 10 });
  const hub = read(root, 'docs/wiki/HOME.md').replace('## Open actions\n', `## Open actions\n\n${Array.from({ length: 7 }, (_, i) => `- [ ] action ${i + 1}`).join('\n')}\n`);
  writeTree(root, { 'docs/wiki/HOME.md': hub });
  for (let i = 1; i <= 5; i += 1) {
    writeTree(root, { [`docs/wiki/page-${i}.md`]: `${front({ kind: 'topic', owner: 'maintainer', status: 'current', last_verified: '2026-01-01', sources: [] })}\n# Page ${i}\n` });
  }
  const out = brief(root).stdout;
  // Stale at a 10-day limit: the hub, build, unverified and the five new pages. The research note keeps its 30 days.
  assert.match(out, /^\[knowledge-base\] docs\/wiki\/HOME\.md: 8 open actions, 8 stale pages$/m);
  assert.match(out, /^- and 3 more: see the hub$/m);
  assert.match(out, /^- and 3 more: run kb-check$/m);
  assert.doesNotMatch(out, /research\/search\.md/);
  assert.equal(out.trim().split('\n').length, 15);
});

test('a historical page, a log and an ignored folder are never listed as stale', { skip }, () => {
  const root = cleanProject({
    'old.md': `${front({ kind: 'history', owner: 'maintainer', status: 'historical', last_verified: '2020-01-01', sources: [] })}\n# Old\n`,
    'raw/dump.md': `${front({ kind: 'topic', owner: 'maintainer', status: 'current', last_verified: '2020-01-01', sources: [] })}\n# Raw\n`,
  });
  settings(root, { session_brief: true, ignore: ['raw/**'] });
  const hub = read(root, 'docs/wiki/HOME.md').replace(/- \[ \] Write the export spoke.*\n/, '');
  writeTree(root, { 'docs/wiki/HOME.md': hub });
  assert.equal(brief(root).stdout, '[knowledge-base] docs/wiki/HOME.md: no open actions, nothing stale.\n');
});

test('a missing hub is one line', { skip }, () => {
  const root = tempDir();
  settings(root, { session_brief: true, wiki_dir: 'handbook' });
  const got = brief(root);
  assert.equal(got.status, 0);
  assert.equal(got.stdout, '[knowledge-base] no hub at handbook/HOME.md. Set up the knowledge base, or fix wiki_dir and hub in .claude/project-knowledge-base.json.\n');
});

test('a broken settings file fails open with one line on stderr', { skip }, () => {
  const root = cleanProject();
  writeTree(root, { '.claude/project-knowledge-base.json': '{ "session_brief": tru' });
  const got = brief(root);
  assert.equal(got.status, 0);
  assert.equal(got.stdout, '');
  assert.match(got.stderr, /^knowledge-base: \.claude\/project-knowledge-base\.json could not be read/);
});

test('with no python3 the launcher says so and lets the session start', () => {
  const root = cleanProject();
  settings(root, { session_brief: true });
  const empty = tempDir('kb-path-');
  const result = spawnSync('/bin/bash', [SCRIPT], { input: event, encoding: 'utf8', env: { PATH: empty, CLAUDE_PROJECT_DIR: root } });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'knowledge-base: python3 was not found, so the session brief was skipped.\n');
});
