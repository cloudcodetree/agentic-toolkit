import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, statSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { run, tempDir, gitInit, gitCommit } from './helpers.mjs';

const CHECK = ['node', 'scripts/check-posts.mjs'];

function setup(settings) {
  const dir = tempDir('cpw-trust-');
  mkdirSync(path.join(dir, 'home'));
  mkdirSync(path.join(dir, 'site', '.claude'), { recursive: true });
  writeFileSync(path.join(dir, 'site', '.claude', 'content-personal-website.json'), JSON.stringify(settings));
  return dir;
}

const record = (dir) => path.join(dir, 'home', '.claude', 'content-personal-website.trust.json');
const trust = (dir, args = []) => run('site-trust', args, path.join(dir, 'site'), { HOME: path.join(dir, 'home') });

test('site-trust lists validateCommand and writes nothing without --yes', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    const res = trust(dir);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /validateCommand: not trusted: \["node","scripts\/check-posts\.mjs"\]/);
    assert.match(res.stdout, /site-trust --yes/);
    assert.ok(!existsSync(record(dir)));
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust --yes records the hash for the real project path, private to the user', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    assert.equal(trust(dir, ['--yes']).status, 0);
    const data = JSON.parse(readFileSync(record(dir), 'utf8'));
    assert.match(data[realpathSync(path.join(dir, 'site'))].validateCommand, /^[0-9a-f]{64}$/);
    assert.equal(statSync(record(dir)).mode & 0o777, 0o600);
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(dir, 'site', '.claude', 'content-personal-website.json'), JSON.stringify({ validateCommand: ['node', 'x.mjs'] }));
    assert.match(trust(dir).stdout, /changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust lists the project file a command names with its hash; a changed file shows as changed', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    mkdirSync(path.join(dir, 'site', 'scripts'));
    writeFileSync(path.join(dir, 'site', 'scripts', 'check-posts.mjs'), 'one');
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /file "scripts\/check-posts\.mjs" sha256 [0-9a-f]{64}/);
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(dir, 'site', 'scripts', 'check-posts.mjs'), 'two');
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust refuses a command with a character outside printable ASCII and prints it escaped', () => {
  for (const [bad, shown] of [['scripts/check-pösts.mjs', '\\u00f6'], ['scripts/check​.mjs', '\\u200b'], ['a\u007fb', '\\u007f'], ['a\nb', '\\n']]) {
    const dir = setup({ validateCommand: ['node', bad] });
    try {
      const res = trust(dir, ['--yes']);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /validateCommand: refused: .*outside printable ASCII/);
      assert.ok(res.stdout.includes(shown), `${JSON.stringify(bad)} printed as ${shown}`);
      assert.match(res.stdout, /^[\x20-\x7e\n]*$/, 'the output is printable ASCII');
      assert.ok(!existsSync(record(dir)));
    } finally { rmSync(dir, { recursive: true }); }
  }
});

test('site-trust refuses to write the trust record through a symlink', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    mkdirSync(path.join(dir, 'home', '.claude'));
    writeFileSync(path.join(dir, 'target.json'), '{}');
    symlinkSync(path.join(dir, 'target.json'), record(dir));
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /symlink/);
    assert.equal(readFileSync(path.join(dir, 'target.json'), 'utf8'), '{}');
  } finally { rmSync(dir, { recursive: true }); }
});

// A check script that loads a module it does not name, inside a git repo with everything committed.
function gitSetup(settings) {
  const dir = setup(settings);
  const site = path.join(dir, 'site');
  mkdirSync(path.join(site, 'scripts'));
  mkdirSync(path.join(site, 'content', 'posts'), { recursive: true });
  writeFileSync(path.join(site, 'scripts', 'check-posts.mjs'), "import './lib.mjs';");
  writeFileSync(path.join(site, 'scripts', 'lib.mjs'), 'export const v = 1;');
  writeFileSync(path.join(site, 'content', 'posts', 'index.json'), '[]');
  gitInit(site, path.join(dir, 'home'));
  gitCommit(site, path.join(dir, 'home'), 'init');
  return dir;
}

test('site-trust in a git work tree: a pulled change to a file the command loads but does not name shows as changed', () => {
  const dir = gitSetup({ validateCommand: CHECK });
  try {
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /git work tree: every tracked file is bound \(3 now\), except data files under "content\/posts" \(1 now\)/);
    assert.match(res.stdout, /A data file ends in \.md \.mdx \.png \.jpg \.jpeg \.webp \.gif \.svg\. A symlink is never one/);
    assert.match(res.stdout, /The post index "content\/posts\/index\.json" is left out too/);
    assert.match(res.stdout, /run site-trust again after each pull/);
    writeFileSync(path.join(dir, 'site', 'scripts', 'lib.mjs'), 'export const v = 2;');
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust in a git work tree: changes in the posts folder, as set in the settings, leave the command trusted', () => {
  const dir = gitSetup({ validateCommand: CHECK, postsDir: './blog/' });
  try {
    mkdirSync(path.join(dir, 'site', 'blog'));
    writeFileSync(path.join(dir, 'site', 'blog', 'a.md'), 'A');
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    assert.match(trust(dir, ['--yes']).stdout, /except data files under "blog" \(1 now\)/);
    writeFileSync(path.join(dir, 'site', 'blog', 'a.md'), 'A, edited');
    writeFileSync(path.join(dir, 'site', 'blog', 'b.md'), 'B');
    writeFileSync(path.join(dir, 'site', 'blog', 'b.png'), 'B');
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(dir, 'site', 'content', 'posts', 'index.json'), '[1]');
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust refuses to trust anything when postsDir is the project root or leads outside it', () => {
  const cases = [
    ['.', /postsDir "\." is the project root/],
    ['./', /postsDir "\.\/" is the project root/],
    ['../elsewhere', /postsDir "\.\.\/elsewhere" is outside the project/],
    ['/tmp', /postsDir "\/tmp" is outside the project/],
    ['self', /postsDir "self" is the project root/],
    ['up/posts', /postsDir "up\/posts" is outside the project/],
    ['scripts/check-posts.mjs', /postsDir "scripts\/check-posts\.mjs" is not a folder/],
    ['self/scripts/lib.mjs', /postsDir "self\/scripts\/lib\.mjs" is not a folder/],
  ];
  for (const [postsDir, reason] of cases) {
    const dir = gitSetup({ validateCommand: CHECK, postsDir });
    try {
      symlinkSync('.', path.join(dir, 'site', 'self'));
      symlinkSync('..', path.join(dir, 'site', 'up'));
      const res = trust(dir, ['--yes']);
      assert.equal(res.status, 2, `${postsDir}: ${res.stdout}`);
      assert.match(res.stderr, reason);
      assert.match(res.stderr, /refused/);
      assert.equal(res.stderr.trim().split('\n').length, 1, 'one line');
      assert.ok(!existsSync(record(dir)));
    } finally { rmSync(dir, { recursive: true }); }
  }
});

test('site-trust in a git work tree: only data files in the posts folder are left out; code and symlinks there stay bound', () => {
  const dir = gitSetup({ validateCommand: CHECK });
  const posts = path.join(dir, 'site', 'content', 'posts');
  try {
    writeFileSync(path.join(posts, 'a.md'), 'A');
    writeFileSync(path.join(posts, 'b.PNG'), 'b');
    writeFileSync(path.join(posts, 'helper.mjs'), 'export const v = 1;');
    writeFileSync(path.join(posts, 'package.json'), '{"type":"module"}');
    symlinkSync('a.md', path.join(posts, 'x.png'));
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /every tracked file is bound \(6 now\), except data files under "content\/posts" \(3 now\)/);
    writeFileSync(path.join(posts, 'a.md'), 'A, edited');
    writeFileSync(path.join(posts, 'b.PNG'), 'b, edited');
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(posts, 'package.json'), '{"type":"commonjs"}');
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/, 'an edited package.json untrusts');
    writeFileSync(path.join(posts, 'package.json'), '{"type":"module"}');
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    rmSync(path.join(posts, 'x.png'));
    symlinkSync('helper.mjs', path.join(posts, 'x.png'));
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/, 'a relinked x.png untrusts');
    rmSync(path.join(posts, 'x.png'));
    symlinkSync('a.md', path.join(posts, 'x.png'));
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(posts, 'helper.mjs'), 'export const v = 2;');
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/, 'an edited .mjs untrusts');
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust in a git work tree: a publish that rewrites the post index and adds a post keeps trust', () => {
  const dir = gitSetup({ validateCommand: CHECK });
  const posts = path.join(dir, 'site', 'content', 'posts');
  try {
    assert.equal(trust(dir, ['--yes']).status, 0);
    writeFileSync(path.join(posts, 'index.json'), '[{"id":"first","title":"First"}]');
    writeFileSync(path.join(posts, 'first.md'), '# First');
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(posts, 'other.json'), '[]');
    gitCommit(path.join(dir, 'site'), path.join(dir, 'home'));
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/, 'only the one index file is left out');
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust refuses an index file named like executable config, or one that is not .json', () => {
  for (const indexFile of ['package.json', 'Package-Lock.json', 'tsconfig.base.json', 'jsconfig.json', 'deno.json', 'babel.config.json',
    '.eslintrc.json', 'composer.json', 'vercel.json', 'firebase.json', 'wrangler.json', 'index.js', 'index.jsonc']) {
    const dir = gitSetup({ validateCommand: CHECK, indexFile });
    try {
      const res = trust(dir, ['--yes']);
      assert.equal(res.status, 2, `${indexFile}: ${res.stdout}`);
      assert.match(res.stderr, /^refused: indexFile ".*" (names executable config|is not a \.json file)/, indexFile);
      assert.equal(res.stderr.trim().split('\n').length, 1, 'one line');
      assert.ok(!existsSync(record(dir)));
    } finally { rmSync(dir, { recursive: true }); }
  }
});

test('site-trust refuses an index file that is a symlink or leads outside the project', () => {
  for (const [indexFile, make, reason] of [
    ['index.json', (posts) => { rmSync(path.join(posts, 'index.json')); symlinkSync('real.json', path.join(posts, 'index.json')); }, /is a symlink or not a regular file/],
    ['index.json', (posts) => { rmSync(path.join(posts, 'index.json')); mkdirSync(path.join(posts, 'index.json')); }, /is a symlink or not a regular file/],
    ['../../scripts/x.json', () => {}, /is not a file in the posts folder/],
    ['sub/x.json', (posts) => symlinkSync('../../../scripts', path.join(posts, 'sub')), /leads outside the project/],
  ]) {
    const dir = gitSetup({ validateCommand: CHECK, indexFile });
    const posts = path.join(dir, 'site', 'content', 'posts');
    try {
      writeFileSync(path.join(posts, 'real.json'), '[]');
      make(posts);
      const res = trust(dir, ['--yes']);
      assert.equal(res.status, 2, res.stdout);
      assert.match(res.stderr, reason);
      assert.ok(!existsSync(record(dir)));
    } finally { rmSync(dir, { recursive: true }); }
  }
});

test('site-trust: pointing indexFile at another file drops trust, even with the settings file untracked', () => {
  const dir = gitSetup({ validateCommand: CHECK });
  const site = path.join(dir, 'site');
  try {
    const untrack = spawnSync('git', ['rm', '-q', '--cached', '.claude/content-personal-website.json'], { cwd: site, env: { ...process.env, HOME: path.join(dir, 'home') } });
    assert.equal(untrack.status, 0, String(untrack.stderr));
    writeFileSync(path.join(site, '.git', 'info', 'exclude'), '/.claude/\n', { flag: 'a' });
    writeFileSync(path.join(site, 'content', 'posts', 'other.json'), '[]');
    gitCommit(site, path.join(dir, 'home'));
    assert.equal(trust(dir, ['--yes']).status, 0);
    assert.match(trust(dir).stdout, /validateCommand: trusted/);
    writeFileSync(path.join(site, '.claude', 'content-personal-website.json'), JSON.stringify({ validateCommand: CHECK, indexFile: 'other.json' }));
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust never runs a clean filter set in the repo git config', () => {
  const dir = gitSetup({ validateCommand: CHECK });
  const site = path.join(dir, 'site');
  const marker = path.join(dir, 'filter-ran');
  try {
    writeFileSync(path.join(site, '.gitattributes'), '* filter=mark\n');
    gitCommit(site, path.join(dir, 'home'));
    const config = spawnSync('git', ['config', 'filter.mark.clean', `touch "${marker}"; cat`], { cwd: site, env: { ...process.env, HOME: path.join(dir, 'home') } });
    assert.equal(config.status, 0);
    writeFileSync(path.join(site, 'scripts', 'lib.mjs'), 'export const v = 2;');
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 0, res.stderr);
    assert.ok(!existsSync(marker), 'the filter did not run');
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust outside a git work tree says only the named files are bound', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    assert.match(trust(dir).stdout, /not a git work tree: only the files each command names are bound, not files they load/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust trusts nothing when git fails in a git work tree', () => {
  const dir = setup({ validateCommand: CHECK });
  try {
    writeFileSync(path.join(dir, 'site', '.git'), 'not a git link');
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /cannot read the git state/);
    assert.ok(!existsSync(record(dir)));
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust binds an absolute argument through a project symlink to where the symlink leads', () => {
  const dir = setup({});
  try {
    writeFileSync(path.join(dir, 'a.mjs'), 'a');
    writeFileSync(path.join(dir, 'b.mjs'), 'b');
    const link = path.join(realpathSync(path.join(dir, 'site')), 'check.mjs');
    symlinkSync(path.join(dir, 'a.mjs'), link);
    writeFileSync(path.join(dir, 'site', '.claude', 'content-personal-website.json'), JSON.stringify({ validateCommand: ['node', link] }));
    assert.match(trust(dir, ['--yes']).stdout, /outside the project, bound by path only: ".*\/a\.mjs"/);
    rmSync(link);
    symlinkSync(path.join(dir, 'b.mjs'), link);
    assert.match(trust(dir).stdout, /validateCommand: changed since trusted/);
  } finally { rmSync(dir, { recursive: true }); }
});

test('site-trust reports an invalid command and trusts nothing', () => {
  const dir = setup({ validateCommand: 'exit 1' });
  try {
    const res = trust(dir, ['--yes']);
    assert.equal(res.status, 0);
    assert.match(res.stdout, /invalid, the hook ignores it/);
    assert.ok(!existsSync(record(dir)));
  } finally { rmSync(dir, { recursive: true }); }
});
