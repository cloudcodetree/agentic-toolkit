import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { destName, fill } from '../bin/lib/init.mjs';
import { makeSite, run, tempDir } from './helpers.mjs';

test('dot- names become dot files at every depth', () => {
  assert.equal(destName('dot-claude/settings.json'), '.claude/settings.json');
  assert.equal(destName('infra/dot-gitignore'), 'infra/.gitignore');
  assert.equal(destName('app/page.tsx'), 'app/page.tsx');
});

test('placeholders are escaped inside JSON', () => {
  assert.equal(fill('{"n":"{{SITE_NAME}}"}', { SITE_NAME: 'A "quoted" name' }, true), '{"n":"A \\"quoted\\" name"}');
  assert.equal(fill('# {{SITE_NAME}} {{UNKNOWN}}', { SITE_NAME: 'Mine' }, false), '# Mine {{UNKNOWN}}');
});

test('copies the whole site with names filled in and dot folders renamed', () => {
  const { root, cleanup } = makeSite();
  try {
    for (const f of ['.claude/settings.json', '.claude/content-personal-website.json', '.gitignore', '.node-version', 'CLAUDE.md', 'app/blog/[id]/page.tsx', 'scripts/build.mjs', 'content/posts/index.json']) {
      assert.ok(existsSync(path.join(root, f)), f);
    }
    assert.ok(!existsSync(path.join(root, 'dot-claude')));
    const config = JSON.parse(readFileSync(path.join(root, 'site.config.json'), 'utf8'));
    assert.equal(config.name, 'Test Site');
    assert.equal(config.origin, 'https://site.test');
    assert.equal(config.author, 'Pat Example');
    assert.equal(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).name, 'test-site');
    assert.doesNotMatch(readFileSync(path.join(root, 'content/about.md'), 'utf8'), /\{\{/);
    assert.ok(!existsSync(path.join(root, 'wrangler.jsonc')), 'hosting is opt-in');
  } finally { cleanup(); }
});

test('leaves out the sections that were not chosen, and their smoke cases', () => {
  const { root, cleanup } = makeSite(['--sections', 'blog,resume']);
  try {
    assert.ok(!existsSync(path.join(root, 'app/tutorials')));
    assert.ok(!existsSync(path.join(root, 'content/projects')));
    assert.ok(existsSync(path.join(root, 'app/resume/page.tsx')));
    assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'site.config.json'), 'utf8')).sections, ['blog', 'resume']);
    const cases = JSON.parse(readFileSync(path.join(root, 'tests/smoke.json'), 'utf8')).cases.map((c) => c.path);
    assert.ok(!cases.some((p) => p.startsWith('/tutorials/') || p.startsWith('/projects/')));
    assert.ok(cases.includes('/blog/'));
  } finally { cleanup(); }
});

test('adds the edge hosting layer on request, and later into an existing site', () => {
  const { root, cleanup } = makeSite(['--hosting', 'edge']);
  try {
    const wrangler = readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8');
    assert.match(wrangler, /"name": "test-site"/);
    assert.match(wrangler, /"pattern": "site\.test\/\*"/);
    assert.ok(existsSync(path.join(root, '.github/workflows/deploy.yml')));
    assert.ok(existsSync(path.join(root, 'infra/.gitignore')));
    assert.ok(existsSync(path.join(root, '.env.example')));
  } finally { cleanup(); }

  const second = makeSite();
  try {
    const r = run('site-init', [second.root, '--only', 'hosting-edge'], second.root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(path.join(second.root, 'infra/main.tf'), 'utf8'), /default\s+= "site\.test"/);
  } finally { second.cleanup(); }
});

test('never overwrites: a changed file keeps its content and gets a .new beside it', () => {
  const { root, cleanup } = makeSite();
  try {
    writeFileSync(path.join(root, 'CLAUDE.md'), 'mine\n');
    const r = run('site-init', [root, '--name', 'Test Site', '--origin', 'https://site.test', '--author', 'Pat Example'], root);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), 'mine\n');
    assert.ok(existsSync(path.join(root, 'CLAUDE.md.new')));
    assert.match(r.stdout, /kept 1 existing files/);
    assert.match(r.stdout, /unchanged: \d+ files/);
    writeFileSync(path.join(root, 'CLAUDE.md.new'), 'my half-done merge\n');
    const again = run('site-init', [root, '--name', 'Test Site', '--origin', 'https://site.test', '--author', 'Pat Example'], root);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(path.join(root, 'CLAUDE.md.new'), 'utf8'), 'my half-done merge\n', 'a .new file is never overwritten');
    assert.match(again.stdout, /already has a \.new, both kept:\n {2}CLAUDE\.md/);
  } finally { cleanup(); }
});

test('a dry run writes nothing', () => {
  const dir = tempDir();
  try {
    const r = run('site-init', [path.join(dir, 'x'), '--name', 'X', '--dry-run'], dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /would write \d+ files/);
    assert.ok(!existsSync(path.join(dir, 'x')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('refuses bad input with usage', () => {
  const dir = tempDir();
  try {
    assert.equal(run('site-init', [], dir).status, 2);
    assert.match(run('site-init', [path.join(dir, 'x')], dir).stderr, /--name is required/);
    assert.match(run('site-init', [path.join(dir, 'x'), '--name', 'X', '--sections', 'blog,shop'], dir).stderr, /unknown section: shop/);
    assert.match(run('site-init', [path.join(dir, 'x'), '--name', 'X', '--origin', 'ftp://x'], dir).stderr, /--origin must look like/);
    assert.ok(!existsSync(path.join(dir, 'x')), 'nothing written on bad input');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
