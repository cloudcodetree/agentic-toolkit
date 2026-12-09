import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '../skills/run-lesson-pipeline/scripts/check-artifact.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'run-lesson-pipeline', 'scripts', 'check-artifact.mjs');

const research = {
  lessonId: 'l1', title: 'T',
  sources: [{ id: 's1', url: 'https://example.com', kind: 'docs' }],
  facts: [{ id: 'f1', claim: 'x', sourceIds: ['s1'] }],
};
const canonical = (over = {}) => ({
  lessonId: 'l1', title: 'T', objectives: ['o'],
  sections: [{ heading: 'h', body: 'b', sourceIds: ['s1'], codeExampleIds: ['e1'] }],
  codeExamples: [{ id: 'e1', language: 'js', code: 'run()', sourceIds: ['s1'] }],
  ...over,
});

test('accepts a valid research artifact', () => assert.deepEqual(check('research', research), []));

test('rejects a fact that cites an unknown source', () => {
  const bad = { ...research, facts: [{ id: 'f1', claim: 'x', sourceIds: ['s9'] }] };
  assert.match(check('research', bad).join('\n'), /unknown source id "s9"/);
});

test('accepts a grounded canonical lesson', () => {
  assert.deepEqual(check('canonical', canonical(), { research, requireCitations: true }), []);
});

test('rejects a canonical lesson that cites a source missing from research', () => {
  const bad = canonical({ sections: [{ heading: 'h', body: 'b', sourceIds: ['s7'] }] });
  assert.match(check('canonical', bad, { research }).join('\n'), /not in the research sources/);
});

test('requires citations only when asked', () => {
  const bare = canonical({ sections: [{ heading: 'h', body: 'b' }], codeExamples: [] });
  assert.deepEqual(check('canonical', bare, { research }), []);
  assert.match(check('canonical', bare, { research, requireCitations: true }).join('\n'), /no sourceIds/);
});

test('rejects placeholder code', () => {
  const bad = canonical({ codeExamples: [{ id: 'e1', language: 'js', code: '// TODO fill in', sourceIds: ['s1'] }] });
  assert.match(check('canonical', bad, { research }).join('\n'), /placeholder/);
});

test('syllabus catches unknown prerequisites and duplicate lessons', () => {
  const lesson = (id, pre = []) => ({ lessonId: id, title: id, objectives: ['o'], prerequisites: pre });
  const ok = { course: 'c', modules: [{ id: 'm1', title: 'M', lessons: [lesson('a'), lesson('b', ['a'])] }] };
  assert.deepEqual(check('syllabus', ok), []);
  const bad = { course: 'c', modules: [{ id: 'm1', title: 'M', lessons: [lesson('a'), lesson('a', ['zz'])] }] };
  const text = check('syllabus', bad).join('\n');
  assert.match(text, /duplicate lessonId/);
  assert.match(text, /unknown prerequisite "zz"/);
});

test('format limits: blog excerpt and talk bullets', () => {
  assert.match(check('blog', { title: 't', excerpt: 'x'.repeat(201), tags: ['a'], body: 'b' }).join('\n'), /limit 200/);
  const slide = { title: 's', bullets: ['1', '2', '3', '4', '5', '6'] };
  assert.match(check('talk', { title: 't', slides: [slide] }).join('\n'), /limit 5/);
});

test('command line prints ok or problems with the right exit code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'artifact-'));
  try {
    const good = join(dir, 'research.json');
    const bad = join(dir, 'bad.json');
    writeFileSync(good, JSON.stringify(research));
    writeFileSync(bad, '{}');
    const pass = spawnSync('node', [SCRIPT, 'research', good], { encoding: 'utf8' });
    assert.equal(pass.status, 0);
    assert.equal(pass.stdout.trim(), 'ok');
    const fail = spawnSync('node', [SCRIPT, 'research', bad], { encoding: 'utf8' });
    assert.equal(fail.status, 1);
    assert.match(fail.stdout, /missing or empty "lessonId"/);
  } finally { rmSync(dir, { recursive: true }); }
});
