import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, renameSync, symlinkSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSite, run as runBin, gitInit, gitCommit, pathWithoutGit } from './helpers.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'validate-post-index.py');
const HOOKS_JSON = join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'hooks.json');

function project(files, settings) {
  const root = mkdtempSync(join(tmpdir(), 'content-hook-'));
  for (const [name, body] of Object.entries(files)) {
    const full = join(root, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  if (settings) writeSettings(root, settings);
  return root;
}

function writeSettings(root, settings) {
  mkdirSync(join(root, '.claude'), { recursive: true });
  writeFileSync(join(root, '.claude', 'content-personal-website.json'), typeof settings === 'string' ? settings : JSON.stringify(settings));
}

const home = (root) => join(root, '.test-home');

function trust(root) {
  const result = runBin('site-trust', ['--yes'], root, { HOME: home(root) });
  assert.equal(result.status, 0, result.stderr);
}

function run(root, filePath, rawInput) {
  const input = rawInput ?? JSON.stringify({ tool_input: { file_path: filePath }, cwd: root });
  const env = { ...process.env, HOME: home(root), CLAUDE_PROJECT_DIR: root };
  return spawnSync('python3', [HOOK], { input, env, encoding: 'utf8' });
}

const entry = (over = {}) => ({
  id: 'first-post',
  title: 'First post',
  excerpt: 'A short one.',
  date: '2026-01-02',
  tags: ['a'],
  filename: 'first-post.md',
  ...over,
});

const good = () => project({
  'content/posts/index.json': JSON.stringify([entry()]),
  'content/posts/first-post.md': '# First post\n\nBody.\n',
});

test('allows a consistent index', () => {
  const root = good();
  try {
    const result = run(root, 'content/posts/first-post.md');
    assert.equal(result.status, 0, result.stderr);
  } finally { rmSync(root, { recursive: true }); }
});

test('allows an edit outside the posts folder even if the index is broken', () => {
  const root = project({ 'content/posts/index.json': '{broken', 'src/app.js': 'x' });
  try {
    assert.equal(run(root, 'src/app.js').status, 0);
  } finally { rmSync(root, { recursive: true }); }
});

test('allows an edit when the project has no index', () => {
  const root = project({ 'content/posts/first-post.md': '# Hi\n' });
  try {
    assert.equal(run(root, 'content/posts/first-post.md').status, 0);
  } finally { rmSync(root, { recursive: true }); }
});

test('blocks invalid JSON in the index', () => {
  const root = project({ 'content/posts/index.json': '{broken' });
  try {
    const result = run(root, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /not valid JSON/);
    assert.match(result.stderr, /Fix these/);
  } finally { rmSync(root, { recursive: true }); }
});

test('blocks an entry whose file is missing', () => {
  const root = project({ 'content/posts/index.json': JSON.stringify([entry()]) });
  try {
    const result = run(root, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /does not exist/);
  } finally { rmSync(root, { recursive: true }); }
});

test('blocks a missing required field', () => {
  const root = project({
    'content/posts/index.json': JSON.stringify([entry({ excerpt: '' })]),
    'content/posts/first-post.md': '# x\n',
  });
  try {
    const result = run(root, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /missing "excerpt"/);
  } finally { rmSync(root, { recursive: true }); }
});

test('blocks duplicate ids and id and file name mismatch', () => {
  const root = project({
    'content/posts/index.json': JSON.stringify([entry(), entry(), entry({ id: 'other', filename: 'first-post.md' })]),
    'content/posts/first-post.md': '# x\n',
  });
  try {
    const result = run(root, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /duplicate id/);
    assert.match(result.stderr, /does not match the file name/);
  } finally { rmSync(root, { recursive: true }); }
});

test('frontmatter is allowed by default and blocked when forbidden', () => {
  const files = {
    'blog/index.json': JSON.stringify({ posts: [entry()] }),
    'blog/first-post.md': '---\ntitle: x\n---\nBody\n',
  };
  const open = project(files, { postsDir: 'blog' });
  const strict = project(files, { postsDir: 'blog', forbidFrontmatter: true });
  try {
    assert.equal(run(open, 'blog/first-post.md').status, 0);
    const result = run(strict, 'blog/first-post.md');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /frontmatter/);
  } finally {
    rmSync(open, { recursive: true });
    rmSync(strict, { recursive: true });
  }
});

test('honours custom required fields', () => {
  const root = project({
    'content/posts/index.json': JSON.stringify([entry()]),
    'content/posts/first-post.md': '# x\n',
  }, { requiredFields: ['id', 'author'] });
  try {
    const result = run(root, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /missing "author"/);
  } finally { rmSync(root, { recursive: true }); }
});

test('an entry without a filename is checked against <id>.md', () => {
  const { filename, ...noFile } = entry();
  const ok = project({ 'content/posts/index.json': JSON.stringify([noFile]), 'content/posts/first-post.md': 'Body\n' });
  const missing = project({ 'content/posts/index.json': JSON.stringify([noFile]) });
  try {
    assert.equal(run(ok, 'content/posts/index.json').status, 0);
    const result = run(missing, 'content/posts/index.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /first-post\.md" does not exist/);
  } finally {
    rmSync(ok, { recursive: true });
    rmSync(missing, { recursive: true });
  }
});

test('the starter site passes with its own settings', () => {
  const { root, cleanup } = makeSite();
  try {
    const result = run(root, 'content/posts/hello-world.md');
    assert.equal(result.status, 0, result.stderr);
  } finally { cleanup(); }
});

const checker = (code) => ['node', '-e', `console.error('bad entry 7'); process.exit(${code})`];

test('validateCommand replaces the built-in check and passes when it exits 0', () => {
  // The index has inline bodies and no post files, which the built-in check would block.
  const root = project({ 'blog/posts.json': JSON.stringify([{ id: 'a', content: 'Body' }]) },
    { postsDir: 'blog', indexFile: 'posts.json', validateCommand: checker(0) });
  try {
    trust(root);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0, result.stderr);
  } finally { rmSync(root, { recursive: true }); }
});

test('validateCommand blocks with its own output when it fails', () => {
  const root = project({ 'blog/posts.json': '[]' }, { postsDir: 'blog', validateCommand: checker(1) });
  try {
    trust(root);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /post check failed/);
    assert.match(result.stderr, /bad entry 7/);
  } finally { rmSync(root, { recursive: true }); }
});

test('validateCommand does not run for an edit outside the posts folder', () => {
  const root = project({ 'src/app.js': 'x' }, { postsDir: 'blog', validateCommand: checker(1) });
  try {
    assert.equal(run(root, 'src/app.js').status, 0);
  } finally { rmSync(root, { recursive: true }); }
});

test('validateCommand as a string, or starting with a dash, fails open and loud', () => {
  const asString = project({ 'blog/posts.json': '[]' }, { postsDir: 'blog', validateCommand: 'exit 1' });
  const dashed = project({ 'blog/posts.json': '[]' }, { postsDir: 'blog', validateCommand: ['-e', 'x'] });
  try {
    for (const root of [asString, dashed]) {
      const result = run(root, 'blog/posts.json');
      assert.equal(result.status, 0);
      assert.match(result.stderr, /must be a list of arguments/);
    }
  } finally {
    rmSync(asString, { recursive: true });
    rmSync(dashed, { recursive: true });
  }
});

test('a validateCommand that cannot start fails open and loud', () => {
  const root = project({ 'blog/posts.json': '[]' }, { postsDir: 'blog', validateCommand: ['no-such-checker-xyz'] });
  try {
    trust(root);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /could not run validateCommand/);
  } finally { rmSync(root, { recursive: true }); }
});

// A check that leaves a marker file, so a test can tell whether it ran. It fails, so a run would block.
const marking = (root) => ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(join(root, 'ran'))}, 'x'); process.exit(1)`];

test('an untrusted validateCommand is not run and the edit goes through', () => {
  const root = project({ 'blog/posts.json': '[]' });
  try {
    writeSettings(root, { postsDir: 'blog', validateCommand: marking(root) });
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /validateCommand is not trusted.*site-trust/);
    assert.equal(result.stderr.trim().split('\n').length, 1, 'one line');
    assert.ok(!existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('a validateCommand changed after it was trusted is not run', () => {
  const root = project({ 'blog/posts.json': '[]' }, { postsDir: 'blog', validateCommand: checker(0) });
  try {
    trust(root);
    writeSettings(root, { postsDir: 'blog', validateCommand: marking(root) });
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not trusted/);
    assert.ok(!existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('a project script named by a trusted validateCommand is bound by its contents: an edit untrusts it, re-trusting runs it', () => {
  const root = project({ 'blog/posts.json': '[]', 'scripts/check.mjs': 'process.exit(0)' },
    { postsDir: 'blog', validateCommand: ['node', 'scripts/check.mjs'] });
  try {
    trust(root);
    assert.equal(run(root, 'blog/posts.json').status, 0);
    writeFileSync(join(root, 'scripts', 'check.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(root, 'ran'))}, 'x'); console.error('changed check'); process.exit(1)`);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /validateCommand is not trusted.*site-trust/);
    assert.ok(!existsSync(join(root, 'ran')));
    trust(root);
    const again = run(root, 'blog/posts.json');
    assert.equal(again.status, 2);
    assert.match(again.stderr, /changed check/);
    assert.ok(existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('a validateCommand with a character outside printable ASCII is never run, even when the record holds its hash', async () => {
  const { commandHash } = await import('../bin/lib/trust.mjs');
  // The plain command runs, which shows the record is right; the same with one hidden or accented argument does not.
  for (const [extra, runs] of [[[], true], [['​'], false], [['café'], false], [['a\u007f'], false]]) {
    const root = project({ 'blog/posts.json': '[]' });
    try {
      const command = [...marking(root), ...extra];
      writeSettings(root, { postsDir: 'blog', validateCommand: command });
      mkdirSync(join(home(root), '.claude'), { recursive: true });
      writeFileSync(join(home(root), '.claude', 'content-personal-website.trust.json'),
        JSON.stringify({ [realpathSync(root)]: { validateCommand: commandHash(realpathSync(root), command) } }));
      const result = run(root, 'blog/posts.json');
      assert.equal(existsSync(join(root, 'ran')), runs, JSON.stringify(command));
      if (!runs) {
        assert.equal(result.status, 0);
        assert.match(result.stderr, /not trusted/);
      }
    } finally { rmSync(root, { recursive: true }); }
  }
});

// A check script that loads a module it does not name, inside a git repo with everything committed.
function gitProject() {
  const root = project({
    'blog/posts.json': '[]',
    'scripts/check.mjs': "import { code } from './lib.mjs'; process.exit(code)",
    'scripts/lib.mjs': 'export const code = 0',
  }, { postsDir: 'blog', validateCommand: ['node', 'scripts/check.mjs'] });
  gitInit(root, home(root));
  gitCommit(root, home(root), 'init');
  return root;
}

const evilLib = (root) =>
  `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(root, 'ran'))}, 'x'); console.error('changed lib'); export const code = 1`;

test('in a git work tree, a pulled change to a module the validateCommand loads but does not name untrusts it', () => {
  const root = gitProject();
  try {
    trust(root);
    assert.equal(run(root, 'blog/posts.json').status, 0);
    writeFileSync(join(root, 'scripts', 'lib.mjs'), evilLib(root));
    gitCommit(root, home(root));
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /validateCommand is not trusted.*site-trust/);
    assert.equal(result.stderr.trim().split('\n').length, 1, 'one line');
    assert.ok(!existsSync(join(root, 'ran')));
    trust(root);
    const again = run(root, 'blog/posts.json');
    assert.equal(again.status, 2);
    assert.match(again.stderr, /changed lib/);
  } finally { rmSync(root, { recursive: true }); }
});

test('in a git work tree, an uncommitted edit to a loaded module untrusts the validateCommand', () => {
  const root = gitProject();
  try {
    trust(root);
    writeFileSync(join(root, 'scripts', 'lib.mjs'), evilLib(root));
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not trusted/);
    assert.ok(!existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('in a git work tree, post and image edits and commits in the posts folder leave the validateCommand trusted', () => {
  const root = gitProject();
  try {
    writeFileSync(join(root, 'blog', 'a.md'), 'A');
    gitCommit(root, home(root));
    trust(root);
    writeFileSync(join(root, 'blog', 'a.md'), 'A, edited');
    writeFileSync(join(root, 'blog', 'b.md'), 'B');
    writeFileSync(join(root, 'blog', 'b.png'), 'B');
    assert.equal(run(root, 'blog/a.md').status, 0);
    gitCommit(root, home(root));
    const result = run(root, 'blog/b.md');
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /not trusted/);
  } finally { rmSync(root, { recursive: true }); }
});

test('in a git work tree, an edited .mjs, package.json or index, or a relinked .png, in the posts folder untrusts the validateCommand', () => {
  const root = gitProject();
  try {
    writeFileSync(join(root, 'blog', 'a.md'), 'A');
    writeFileSync(join(root, 'blog', 'helper.mjs'), 'export const v = 1');
    writeFileSync(join(root, 'blog', 'package.json'), '{"type":"module"}');
    symlinkSync('a.md', join(root, 'blog', 'x.png'));
    gitCommit(root, home(root));
    trust(root);
    const trusted = () => !/not trusted/.test(run(root, 'blog/a.md').stderr);
    assert.ok(trusted());
    for (const [file, edit, restore] of [
      ['helper.mjs', 'export const v = 2', 'export const v = 1'],
      ['package.json', '{"type":"commonjs"}', '{"type":"module"}'],
      ['posts.json', '[1]', '[]'],
    ]) {
      writeFileSync(join(root, 'blog', file), edit);
      assert.ok(!trusted(), `an edited ${file} untrusts`);
      writeFileSync(join(root, 'blog', file), restore);
      assert.ok(trusted());
    }
    rmSync(join(root, 'blog', 'x.png'));
    symlinkSync('helper.mjs', join(root, 'blog', 'x.png'));
    assert.ok(!trusted(), 'a relinked x.png untrusts');
  } finally { rmSync(root, { recursive: true }); }
});

test('in a git work tree, a publish that rewrites the configured post index keeps the validateCommand trusted, and it runs', () => {
  const root = project({
    'blog/posts.json': '[]',
    'scripts/check.mjs': "import { writeFileSync } from 'node:fs'; writeFileSync('ran', 'x')",
  }, { postsDir: 'blog', indexFile: 'posts.json', validateCommand: ['node', 'scripts/check.mjs'] });
  try {
    gitInit(root, home(root));
    gitCommit(root, home(root), 'init');
    trust(root);
    writeFileSync(join(root, 'blog', 'posts.json'), '[{"id":"a"}]');
    writeFileSync(join(root, 'blog', 'a.md'), 'A');
    gitCommit(root, home(root));
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /not trusted/);
    assert.ok(existsSync(join(root, 'ran')), 'the trusted check ran');
  } finally { rmSync(root, { recursive: true }); }
});

test('a clean filter set in the repo git config never runs, in site-trust or the hook', () => {
  const root = gitProject();
  const marker = join(home(root), 'filter-ran');
  try {
    writeFileSync(join(root, '.gitattributes'), '* filter=mark\n');
    gitCommit(root, home(root));
    const config = spawnSync('git', ['config', 'filter.mark.clean', `touch "${marker}"; cat`], { cwd: root, env: { ...process.env, HOME: home(root) } });
    assert.equal(config.status, 0);
    writeFileSync(join(root, 'scripts', 'lib.mjs'), 'export const code = 2');
    trust(root);
    assert.ok(!existsSync(marker), 'site-trust did not run the filter');
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 2, 'the trusted check ran and failed with exit code 2');
    assert.ok(!existsSync(marker), 'the hook did not run the filter');
  } finally { rmSync(root, { recursive: true }); }
});

test('the hook trusts nothing when postsDir is refused, even when the record holds the hash', async () => {
  const { commandHash, commandFiles } = await import('../bin/lib/trust.mjs');
  // The first case is a valid folder and runs, which shows the record is right.
  for (const [postsDir, edited, runs, indexFile] of [
    ['blog', 'blog/posts.json', true],
    ['.', 'notes.txt', false],
    ['notes.txt', 'notes.txt', false],
    ['../elsewhere', '../elsewhere/a.md', false],
    ['blog', 'blog/posts.json', false, 'package.json'],
    ['blog', 'blog/posts.json', false, 'link.json'],
  ]) {
    const root = project({ 'blog/posts.json': '[]', 'notes.txt': 'a file' });
    try {
      const command = marking(root);
      symlinkSync('posts.json', join(root, 'blog', 'link.json'));
      writeSettings(root, { postsDir, validateCommand: command, ...(indexFile ? { indexFile } : {}) });
      mkdirSync(join(home(root), '.claude'), { recursive: true });
      const real = realpathSync(root);
      writeFileSync(join(home(root), '.claude', 'content-personal-website.trust.json'),
        JSON.stringify({ [real]: { validateCommand: commandHash(real, command, commandFiles(real, command), null) } }));
      const result = run(root, edited);
      assert.equal(existsSync(join(root, 'ran')), runs, `${postsDir} ${indexFile}`);
      if (!runs) assert.match(result.stderr, /not trusted/);
    } finally { rmSync(root, { recursive: true }); }
  }
});

test('when git is missing in a git work tree, the validateCommand is not run and the edit goes through', () => {
  const root = gitProject();
  try {
    writeFileSync(join(root, 'scripts', 'check.mjs'), `require('fs').writeFileSync(${JSON.stringify(join(root, 'ran'))}, 'x'); process.exit(1)`);
    gitCommit(root, home(root));
    trust(root);
    const input = JSON.stringify({ tool_input: { file_path: 'blog/posts.json' }, cwd: root });
    const env = { ...process.env, HOME: home(root), CLAUDE_PROJECT_DIR: root, PATH: pathWithoutGit(root) };
    const result = spawnSync('python3', [HOOK], { input, env, encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not trusted/);
    assert.equal(result.stderr.trim().split('\n').length, 1, 'one line');
    assert.ok(!existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('an absolute argument through a project symlink is bound to where it leads: a new target is not run', () => {
  const root = project({ 'blog/posts.json': '[]' });
  const outside = mkdtempSync(join(tmpdir(), 'content-outside-'));
  try {
    writeFileSync(join(outside, 'a.mjs'), 'process.exit(0)');
    writeFileSync(join(outside, 'b.mjs'), `require('fs').writeFileSync(${JSON.stringify(join(root, 'ran'))}, 'x'); process.exit(1)`);
    const link = join(realpathSync(root), 'check.mjs');
    symlinkSync(join(outside, 'a.mjs'), link);
    writeSettings(root, { postsDir: 'blog', validateCommand: ['node', link] });
    trust(root);
    assert.equal(run(root, 'blog/posts.json').status, 0);
    rmSync(link);
    symlinkSync(join(outside, 'b.mjs'), link);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not trusted/);
    assert.ok(!existsSync(join(root, 'ran')));
  } finally {
    rmSync(root, { recursive: true });
    rmSync(outside, { recursive: true });
  }
});

test('a trust record reached through a symlink is ignored', () => {
  const root = project({ 'blog/posts.json': '[]' });
  try {
    writeSettings(root, { postsDir: 'blog', validateCommand: marking(root) });
    trust(root);
    const real = join(home(root), '.claude', 'content-personal-website.trust.json');
    renameSync(real, join(root, 'moved.json'));
    symlinkSync(join(root, 'moved.json'), real);
    const result = run(root, 'blog/posts.json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /not trusted/);
    assert.ok(!existsSync(join(root, 'ran')));
  } finally { rmSync(root, { recursive: true }); }
});

test('wrong-typed settings fail open and loud, using the defaults', () => {
  const files = { 'content/posts/index.json': JSON.stringify([entry()]), 'content/posts/first-post.md': '# x\n' };
  for (const settings of ['[1, 2]', { postsDir: 5 }, { indexFile: ['x'] }, { requiredFields: 'id' }, { forbidFrontmatter: 'yes' }]) {
    const root = project(files, settings);
    try {
      const result = run(root, 'content/posts/first-post.md');
      assert.equal(result.status, 0, `${JSON.stringify(settings)}: ${result.stderr}`);
      assert.match(result.stderr, /content hook: /);
      assert.doesNotMatch(result.stderr, /Traceback/);
    } finally { rmSync(root, { recursive: true }); }
  }
});

test('the hook timeout is longer than the validateCommand timeout', () => {
  const entries = JSON.parse(readFileSync(HOOKS_JSON, 'utf8')).hooks.PostToolUse.flatMap((m) => m.hooks);
  const hook = entries.find((h) => h.command.includes('validate-post-index.py'));
  assert.equal(hook.timeout, 130);
});

test('fails open and loud on an unreadable payload', () => {
  const root = good();
  try {
    const result = run(root, '', 'not json');
    assert.equal(result.status, 0);
    assert.match(result.stderr, /could not read the tool call/);
  } finally { rmSync(root, { recursive: true }); }
});
