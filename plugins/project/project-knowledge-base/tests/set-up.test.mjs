import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { SET_UP, TODAY, kbCheck, read, run, tempDir, writeTree } from './helpers.mjs';

const setUp = (cwd, args = []) => run(SET_UP, args, { cwd });
const files = (root) => {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  walk(root);
  return out.sort();
};

test('the preview lists every file and writes nothing', () => {
  const root = tempDir();
  const got = setUp(root);
  assert.equal(got.status, 0, got.stderr);
  assert.match(got.stdout, /^Dry run\. Nothing was written\./);
  for (const file of ['docs/wiki/HOME.md', 'docs/wiki/decisions.md', 'docs/wiki/lessons.md', 'docs/wiki/unverified.md', '.claude/project-knowledge-base.json', 'CLAUDE.md']) {
    assert.match(got.stdout, new RegExp(`^create ${file.replace(/\./g, '\\.')}$`, 'm'));
  }
  assert.deepEqual(files(root), []);
});

test('--write in an empty folder makes a wiki that kb-check passes', () => {
  const root = tempDir();
  const got = setUp(root, ['--write', '--project', 'Sample app']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(files(root), [
    '.claude/project-knowledge-base.json',
    'CLAUDE.md',
    'docs/wiki/HOME.md',
    'docs/wiki/decisions.md',
    'docs/wiki/index.md',
    'docs/wiki/lessons.md',
    'docs/wiki/unverified.md',
  ]);
  for (const file of files(root)) assert.doesNotMatch(read(root, file), /\{\{\w+\}\}/, `${file} has an unfilled placeholder`);
  assert.match(read(root, 'docs/wiki/HOME.md'), /^# Sample app knowledge base$/m);
  assert.match(read(root, 'docs/wiki/HOME.md'), new RegExp(`last_verified: ${TODAY}`));
  assert.match(read(root, 'docs/wiki/decisions.md'), new RegExp(`^## ${TODAY}: Keep project knowledge`, 'm'));
  assert.match(read(root, 'CLAUDE.md'), /^# Sample app\n\n## Knowledge base\n/);
  assert.equal(JSON.parse(read(root, '.claude/project-knowledge-base.json')).session_brief, false);
  const check = kbCheck(root);
  assert.equal(check.status, 0, check.stdout);
  assert.match(check.stdout, /0 errors, 0 warnings\. Clean/);
});

test('an existing file is never overwritten, and CLAUDE.md is appended to only when asked', () => {
  const root = tempDir();
  writeTree(root, {
    'docs/wiki/HOME.md': 'our own hub\n',
    'CLAUDE.md': '# Rules\n\n- Run the tests.',
    'package.json': JSON.stringify({ name: '@team/widget' }),
  });
  const got = setUp(root, ['--write']);
  assert.match(got.stdout, /^skip {3}docs\/wiki\/HOME\.md \(exists, left as it is\)$/m);
  assert.match(got.stdout, /^ask {4}CLAUDE\.md: add the "## Knowledge base" section \(rerun with --append-claude-md after the owner agrees\)$/m);
  assert.equal(read(root, 'docs/wiki/HOME.md'), 'our own hub\n');
  assert.equal(read(root, 'CLAUDE.md'), '# Rules\n\n- Run the tests.');
  assert.match(read(root, 'docs/wiki/lessons.md'), /^# Lessons$/m);

  const appended = setUp(root, ['--write', '--append-claude-md']);
  assert.match(appended.stdout, /^append CLAUDE\.md/m);
  const claude = read(root, 'CLAUDE.md');
  assert.match(claude, /^# Rules\n\n- Run the tests\.\n\n## Knowledge base\n\nThe project wiki is `docs\/wiki\/`/);
  setUp(root, ['--write', '--append-claude-md']);
  assert.equal(read(root, 'CLAUDE.md'), claude, 'a second run must not append twice');
});

test('--wiki picks another folder, and a settings file that disagrees stops the run', () => {
  const root = tempDir();
  assert.equal(setUp(root, ['--write', '--wiki', 'handbook']).status, 0);
  assert.equal(JSON.parse(read(root, '.claude/project-knowledge-base.json')).wiki_dir, 'handbook');
  assert.ok(fs.existsSync(path.join(root, 'handbook', 'HOME.md')));
  assert.match(read(root, 'CLAUDE.md'), /The project wiki is `handbook\/`/);
  assert.equal(kbCheck(root).status, 0);
  const clash = setUp(root, ['--wiki', 'docs/wiki']);
  assert.equal(clash.status, 2);
  assert.match(clash.stderr, /sets wiki_dir to "handbook", not "docs\/wiki"/);
});

test('settings set the hub and index names', () => {
  const root = tempDir();
  writeTree(root, { '.claude/project-knowledge-base.json': JSON.stringify({ hub: 'README.md', index: 'pages.md', default_owner: 'platform team' }) });
  assert.equal(setUp(root, ['--write']).status, 0);
  assert.ok(fs.existsSync(path.join(root, 'docs/wiki/README.md')));
  assert.ok(fs.existsSync(path.join(root, 'docs/wiki/pages.md')));
  assert.match(read(root, 'docs/wiki/lessons.md'), /Back to the \[hub\]\(README\.md\)\./);
  assert.match(read(root, 'docs/wiki/README.md'), /^owner: platform team$/m);
  assert.equal(kbCheck(root).status, 0, kbCheck(root).stdout);
});

// Security review: never write through a symlink, dangling or not.
const outsideFile = (name) => path.join(tempDir('kb-outside-'), name);

test('--write refuses a dangling CLAUDE.md symlink, creates nothing at its target and writes nothing else', () => {
  const root = tempDir();
  const target = outsideFile('.zshenv');
  fs.symlinkSync(target, path.join(root, 'CLAUDE.md'));
  const got = setUp(root, ['--write']);
  assert.equal(got.status, 2);
  assert.match(got.stderr, /symlink/);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(root, 'docs')), false, 'no partial write');
});

test('--write refuses a dangling wiki page symlink', () => {
  const root = tempDir();
  const target = outsideFile('planted.md');
  fs.mkdirSync(path.join(root, 'docs/wiki'), { recursive: true });
  fs.symlinkSync(target, path.join(root, 'docs/wiki/lessons.md'));
  const got = setUp(root, ['--write']);
  assert.equal(got.status, 2);
  assert.equal(fs.existsSync(target), false);
  assert.equal(fs.existsSync(path.join(root, 'docs/wiki/HOME.md')), false, 'no partial write');
});

test('--write refuses a dangling index symlink', () => {
  const root = tempDir();
  const target = outsideFile('planted.md');
  fs.mkdirSync(path.join(root, 'docs/wiki'), { recursive: true });
  fs.symlinkSync(target, path.join(root, 'docs/wiki/index.md'));
  const got = setUp(root, ['--write']);
  assert.equal(got.status, 2);
  assert.equal(fs.existsSync(target), false);
});

test('--append-claude-md refuses a CLAUDE.md symlink to a real file and leaves it alone', () => {
  const root = tempDir();
  const real = outsideFile('real.md');
  fs.writeFileSync(real, '# other\n');
  fs.symlinkSync(real, path.join(root, 'CLAUDE.md'));
  const got = setUp(root, ['--write', '--append-claude-md']);
  assert.equal(got.status, 2);
  assert.equal(fs.readFileSync(real, 'utf8'), '# other\n');
});
