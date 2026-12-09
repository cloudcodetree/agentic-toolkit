// The publish-post skill tells Claude to quote arguments and put `--` before the draft path; site-publish honours `--`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from '../bin/lib/common.mjs';
import { PLUGIN, makeSite, run } from './helpers.mjs';

test('the publish-post skill quotes arguments, puts -- before the draft path and refuses unsafe paths', () => {
  const text = readFileSync(path.join(PLUGIN, 'skills/publish-post/SKILL.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(text, /Quote every argument/);
  assert.match(text, /site-publish --dry-run -- "<draft\.md>"/);
  assert.match(text, /site-publish \[--tags "a,b"\].* -- "<draft\.md>"/);
  assert.match(text, /Refuse a draft path that starts with `-` or holds a shell metacharacter/);
  assert.match(text, /publishCommand.*`--` before the draft path/);
});

test('parseArgs treats everything after -- as positional', () => {
  assert.deepEqual(parseArgs(['--dry-run', '--', '--odd.md', 'b.md'], ['dry-run']), { _: ['--odd.md', 'b.md'], 'dry-run': true });
  assert.deepEqual(parseArgs(['--tags', 'a', '--', 'x.md']), { _: ['x.md'], tags: 'a' });
});

test('site-publish takes the draft path after --', () => {
  const { root, cleanup } = makeSite();
  try {
    mkdirSync(path.join(root, 'drafts'));
    writeFileSync(path.join(root, 'drafts/new.md'), '---\ntags: [Web]\ndate: 2026-02-10\n---\n# Dashed args post\n\nIt says something useful about the web.\n');
    const r = run('site-publish', ['--dry-run', '--', 'drafts/new.md'], root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /dashed-args-post/);
  } finally { cleanup(); }
});
