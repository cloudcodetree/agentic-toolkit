import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { removal } from '../bin/lib/unpublish.mjs';
import { addLesson, stub } from '../bin/lib/tutorial.mjs';
import { nearMisses, parseEnvText, report } from '../bin/lib/env.mjs';
import { makeSite, node, run } from './helpers.mjs';

// --- unpublish ----------------------------------------------------------------

test('a removal drops the entry and records one tombstone', () => {
  const list = [{ id: 'a', title: 'A', date: '2026-01-01' }, { id: 'b' }];
  const { next, stones } = removal(list, [], 'a', 'outdated', new Date('2026-05-01T00:00:00Z'));
  assert.deepEqual(next.map((p) => p.id), ['b']);
  assert.deepEqual(stones, [{ id: 'a', title: 'A', date: '2026-01-01', reason: 'outdated', removedAt: '2026-05-01' }]);
  assert.equal(removal(next, stones, 'a', 'again').stones.length, 1);
});

test('unpublish needs a reason, removes the post everywhere and blocks a quiet return', () => {
  const { root, cleanup } = makeSite();
  try {
    assert.equal(run('site-unpublish', ['hello-world'], root).status, 2);
    assert.equal(run('site-unpublish', ['../etc', '--reason', 'x'], root).status, 2);
    const dry = run('site-unpublish', ['hello-world', '--reason', 'starter', '--dry-run'], root);
    assert.match(dry.stdout, /would remove: index 2 -> 1/);
    assert.ok(existsSync(path.join(root, 'content/posts/hello-world.md')));

    const r = run('site-unpublish', ['hello-world', '--reason', 'starter content'], root);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!existsSync(path.join(root, 'content/posts/hello-world.md')));
    assert.doesNotMatch(readFileSync(path.join(root, 'public/feed.xml'), 'utf8'), /hello-world/);
    assert.equal(JSON.parse(readFileSync(path.join(root, 'content/posts/removed.json'), 'utf8'))[0].reason, 'starter content');

    // Restoring the entry by hand without the body or a --restore is caught by the content check.
    const indexFile = path.join(root, 'content/posts/index.json');
    const index = JSON.parse(readFileSync(indexFile, 'utf8'));
    writeFileSync(indexFile, JSON.stringify([...index, { id: 'hello-world', title: 'H', excerpt: 'E', date: '2026-01-01', tags: ['Notes'] }]));
    writeFileSync(path.join(root, 'content/posts/hello-world.md'), 'Back.\n');
    const check = node(path.join(root, 'scripts/check-content.mjs'), [], root);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /in removed\.json but still in the index/);
  } finally { cleanup(); }
});

// --- tutorial -----------------------------------------------------------------

test('a lesson is added as the next draft part of its series', () => {
  const manifest = { releasedSeries: ['S'], tutorials: [{ slug: 'a', series: 'S', part: 1 }, { slug: 'b', series: 'S', part: 3 }, { slug: 'c', series: 'T', part: 1 }] };
  const { entry, manifest: next } = addLesson(manifest, { slug: 'd', series: 'S', title: 'D', type: 'verified', excerpt: 'x', tags: [], date: '2026-01-01', readTime: 5 });
  assert.equal(entry.part, 4);
  assert.equal(entry.draft, true);
  assert.equal(next.tutorials.length, 4);
  assert.throws(() => addLesson(next, { slug: 'd', series: 'S' }), /already in the manifest/);
});

test('the stub matches the lesson type', () => {
  assert.match(stub({ title: 'X', type: 'verified' }), /git tag/);
  assert.match(stub({ title: 'X', type: 'anchored' }), /official notebook/);
  assert.match(stub({ title: 'X', type: 'anchored' }), /illustrative/);
});

test('site-tutorial scaffolds a draft that builds but stays private until released', () => {
  const { root, cleanup } = makeSite();
  try {
    const r = run('site-tutorial', ['third-lesson', '--series', 'Getting Started', '--title', 'Third lesson', '--type', 'anchored', '--date', '2026-02-01'], root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /part 3: Third lesson \(anchored, draft\)/);
    assert.ok(existsSync(path.join(root, 'content/tutorials/third-lesson.mdx')));
    assert.equal(node(path.join(root, 'scripts/check-content.mjs'), [], root).status, 0);
    assert.equal(run('site-tutorial', ['third-lesson', '--series', 'S', '--title', 'T'], root).status, 1);
    assert.equal(run('site-tutorial', ['Bad Slug', '--series', 'S', '--title', 'T'], root).status, 2);

    // Released with TODO markers still in it: the content check refuses.
    const file = path.join(root, 'content/tutorials/manifest.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    manifest.tutorials.find((t) => t.slug === 'third-lesson').draft = false;
    writeFileSync(file, JSON.stringify(manifest));
    const check = node(path.join(root, 'scripts/check-content.mjs'), [], root);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /public lesson still contains TODO/);
  } finally { cleanup(); }
});

// --- env ----------------------------------------------------------------------

const fakeSecret = ['abc', 'DEF', '123', 'xyz'].join('-');

test('env files parse with quotes and export prefixes', () => {
  assert.deepEqual(parseEnvText(`export A="one"\nB='two'\n# C=no\nD = three \nbad line`), { A: 'one', B: 'two', D: 'three' });
});

test('the report says present or missing and the length, never the value', () => {
  const { lines, missing } = report(['TOKEN', 'OTHER'], [{ label: '.env', values: { TOKEN: fakeSecret } }]);
  assert.equal(missing, 1);
  assert.match(lines[0], /^ok\s+TOKEN\s+15 chars, from \.env$/);
  assert.ok(!lines.join('\n').includes(fakeSecret));
});

test('a near-miss name is flagged as a likely typo', () => {
  assert.deepEqual(nearMisses(['API_TOKEN'], ['API_TOKN', 'UNRELATED']), ['API_TOKN looks like a typo of API_TOKEN']);
});

test('site-env reads names from .env.example and exits 1 when one is missing', () => {
  const { root, cleanup } = makeSite();
  try {
    writeFileSync(path.join(root, '.env.example'), 'TOKEN=\nACCOUNT=\n');
    writeFileSync(path.join(root, '.env'), `TOKEN=${fakeSecret}\nACCOUNTT=1\n`);
    const r = run('site-env', [], root);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /missing\s+ACCOUNT/);
    assert.match(r.stdout, /ACCOUNTT looks like a typo of ACCOUNT/);
    assert.ok(!r.stdout.includes(fakeSecret) && !r.stderr.includes(fakeSecret));
  } finally { cleanup(); }
});
