import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { acceptCopies, checkPublic } from '../src/public.mjs';

const TERM = ['zz', 'codename'].join('');

function git(dir, ...args) {
  const r = spawnSync('git', ['-C', dir, '-c', 'user.name=Tester', '-c', 'user.email=tester@example.com', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}

// A throwaway checkout with a private data folder: a terms list and one source snapshot.
function fixture({ terms = `# private\n${TERM}\nJane Q. Owner\n`, source = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'public-')));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'tools/harvest/.data/\n');
  fs.writeFileSync(path.join(repo, 'README.md'), '# Kit\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const data = path.join(repo, 'tools/harvest/.data');
  fs.mkdirSync(path.join(data, 'sources/fam/agents'), { recursive: true });
  if (terms !== null) fs.writeFileSync(path.join(data, 'banned-terms.txt'), terms);
  if (source) fs.writeFileSync(path.join(data, 'sources/fam/agents/a.md'), 'The lighthouse keeper rows out at dawn to count the gulls on the north rock.\n');
  const put = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), body);
  };
  return { repo, data, put };
}

test('a private term on an added line is refused by file and line, never echoed', () => {
  const fx = fixture();
  fx.put('docs/a.md', `fine\nthe ${TERM.toUpperCase()} import\n`);
  fx.put('plugins/x/.claude-plugin/plugin.json', JSON.stringify({ name: 'x', description: 'Built for Jane Q. Owner', author: { name: 'Jane Q. Owner' } }, null, 2));
  fx.put('.claude-plugin/marketplace.json', '{\n  "owner": {\n    "name": "Jane Q. Owner"\n  }\n}\n');
  fx.put('LICENSE', 'MIT License\n\nCopyright (c) 2026 Jane Q. Owner\n');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(r.status, 1);
  assert.deepEqual(r.lines.filter((l) => l.endsWith('private term')).sort(), ['docs/a.md:2: private term', 'plugins/x/.claude-plugin/plugin.json:3: private term']);
  assert.doesNotMatch(r.lines.join('\n'), new RegExp(`${TERM}|Jane`, 'i'));
});

test('a range is read for added lines and for commit messages', () => {
  const fx = fixture();
  const base = git(fx.repo, 'rev-parse', 'HEAD');
  fx.put('a.txt', 'clean\n');
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', `port the ${TERM} parser`);
  fx.put('b.txt', `${TERM}\n`);
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', 'clean message');
  const r = checkPublic(fx.repo, `${base}..HEAD`, { env: {} });
  assert.equal(r.status, 1);
  assert.ok(r.lines.some((l) => /^commit [0-9a-f]{12} message: private term$/.test(l)), r.lines.join('\n'));
  assert.ok(r.lines.includes('b.txt:1: private term'), r.lines.join('\n'));
  assert.equal(r.lines.filter((l) => l.endsWith('private term')).length, 2);
});

test('prose copied from a private source is refused until accepted, and new copies are caught again', () => {
  const fx = fixture();
  fx.put('plugins/x/agents/keeper.md', 'Example: the lighthouse keeper rows out at dawn to count the gulls.\n');
  git(fx.repo, 'add', '-A');
  const first = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(first.status, 1);
  assert.ok(first.lines.some((l) => l.startsWith('plugins/x/agents/keeper.md: shares "') && l.endsWith('with private source fam')), first.lines.join('\n'));

  git(fx.repo, 'commit', '-q', '-m', 'keeper');
  assert.ok(acceptCopies(fx.repo, fx.data) > 0);
  assert.equal(checkPublic(fx.repo, '--tree', { env: {} }).status, 0);

  fx.put('plugins/x/agents/keeper.md', 'Example: the lighthouse keeper rows out at dawn to count the gulls on the north rock.\n');
  git(fx.repo, 'add', '-A');
  const again = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(again.status, 1);
  assert.match(again.lines.join('\n'), /on the north rock/);
});

test('code is not read for copied prose, and short shared phrases pass', () => {
  const fx = fixture();
  fx.put('plugins/x/bin/keeper.mjs', '// the lighthouse keeper rows out at dawn to count the gulls\n');
  fx.put('plugins/x/README.md', 'A lighthouse keeper rows out at dawn.\n');
  git(fx.repo, 'add', '-A');
  assert.equal(checkPublic(fx.repo, '--staged', { env: {} }).status, 0);
});

test('with no terms list the check says so and passes, unless the list is required', () => {
  const fx = fixture({ terms: null, source: false });
  fx.put('a.txt', `${TERM}\n`);
  git(fx.repo, 'add', '-A');
  const skipped = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(skipped.status, 0);
  assert.match(skipped.lines.join('\n'), /private terms: skipped/);
  assert.equal(checkPublic(fx.repo, '--staged', { env: { HARVEST_REQUIRE_TERMS: '1' } }).status, 2);
  const fromEnv = checkPublic(fx.repo, '--staged', { env: { HARVEST_REQUIRE_TERMS: '1', HARVEST_PRIVATE_TERMS: TERM } });
  assert.equal(fromEnv.status, 1);
});

test('when the list is required, terms come only from the environment, never from a data folder in the checkout', () => {
  const fx = fixture({ terms: null, source: false });
  fs.rmSync(fx.data, { recursive: true });
  fx.put('docs/x/banned-terms.txt', 'zzdummyword\n');
  fs.symlinkSync('../../docs/x', fx.data);
  fx.put('a.txt', `${TERM}\n`);
  git(fx.repo, 'add', '-A');
  const required = { HARVEST_REQUIRE_TERMS: '1', HARVEST_PRIVATE_TERMS: TERM };
  const r = checkPublic(fx.repo, '--staged', { env: required });
  assert.equal(r.status, 1, r.lines.join('\n'));
  assert.ok(r.lines.includes('a.txt:1: private term'));
  assert.equal(checkPublic(fx.repo, '--staged', { env: { HARVEST_REQUIRE_TERMS: '1' } }).status, 2);
});

const termLines = (r) => r.lines.filter((l) => l.includes('private term')).sort();

test('each term is matched as plain text unless it starts with re:', () => {
  const fx = fixture({ terms: 'zz.corp\ntext:c++\nre:zz[0-9]+tag\n', source: false });
  fx.put('a.txt', 'zzXcorp is fine\na c++ helper\nthe ZZ.CORP office\nzz42tag\nzztag\n');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.deepEqual(termLines(r), ['a.txt:2: private term', 'a.txt:3: private term', 'a.txt:4: private term']);
});

test('an unprefixed term with regex syntax stops the check and names only its line', () => {
  const fx = fixture({ terms: `# private\n${TERM}\nzzsecretword\\b\n`, source: false });
  fx.put('a.txt', 'clean\n');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(r.status, 2);
  assert.deepEqual(r.lines, ['private terms: line 3 has regex syntax. Prefix it with re: or text:']);
  for (const ambiguous of ['zz[ab]', 'zz(a)', 'a|b', 'zz.*corp', 'zz\\.corp', 'zz+']) {
    const one = checkPublic(fx.repo, '--staged', { env: { HARVEST_REQUIRE_TERMS: '1', HARVEST_PRIVATE_TERMS: ambiguous } });
    assert.equal(one.status, 2, ambiguous);
  }
});

test('a term that is not a valid regular expression stops the check without echoing it', () => {
  const fx = fixture({ terms: `${TERM}\nre:zz(secretword\n`, source: false });
  fx.put('a.txt', 'clean\n');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(r.status, 2);
  assert.deepEqual(r.lines, ['private terms: line 2 is not a valid regular expression']);
});

test('a path that holds a term is never printed, even where terms overlap', () => {
  const fx = fixture({ terms: 'zzalpha\nalphabeta\n', source: false });
  fx.put('docs/zzalphabeta.md', 'zzalpha\n');
  fx.put('zzalpha/notes.md', '');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(r.status, 1);
  assert.deepEqual(termLines(r), [
    '[path 1]: private term in file path',
    '[path 1]:1: private term',
    '[path 2]: private term in file path',
  ]);
  assert.doesNotMatch(r.lines.join('\n'), /alpha|beta/);
});

test('a term that spans a folder boundary leaks no part of the path', () => {
  const fx = fixture({ terms: 'zzouter/zzinner\n', source: false });
  fx.put('zzouter/zzinner.md', '');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.deepEqual(termLines(r), ['[path 1]: private term in file path']);
  assert.doesNotMatch(r.lines.join('\n'), /zzouter|zzinner/);
});

test('each term is its own pattern, so named groups in two terms neither clash nor leak', () => {
  const fx = fixture({ terms: 're:(?<n>zzsecret)a\nre:(?<n>zzsecret)b\nre:\\k<n>zzlit\n', source: false });
  fx.put('a.txt', 'zzsecreta\nzzsecretb\nk<n>zzlit\nzzlit\n');
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.equal(r.status, 1, r.lines.join('\n'));
  assert.deepEqual(termLines(r), ['a.txt:1: private term', 'a.txt:2: private term', 'a.txt:3: private term']);
  assert.doesNotMatch(r.lines.join('\n'), /zzsecret|zzlit/);
});

test('a range reads every commit, side branches and merge resolutions included', () => {
  const fx = fixture({ source: false });
  const base = git(fx.repo, 'rev-parse', 'HEAD');
  git(fx.repo, 'switch', '-q', '-c', 'side');
  fx.put('side.txt', `${TERM}\n`);
  fx.put(`${TERM}.md`, 'notes\n');
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', 'add');
  fs.rmSync(path.join(fx.repo, 'side.txt'));
  fs.rmSync(path.join(fx.repo, `${TERM}.md`));
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', 'remove');
  git(fx.repo, 'switch', '-q', 'main');
  fx.put('main.txt', 'clean\n');
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', 'main work');
  git(fx.repo, 'merge', '-q', '--no-ff', '--no-commit', 'side');
  fx.put('resolved.txt', `${TERM} in the resolution\n`);
  git(fx.repo, 'add', '-A');
  git(fx.repo, 'commit', '-q', '-m', 'merge side');
  const r = checkPublic(fx.repo, `${base}..HEAD`, { env: {} });
  assert.equal(r.status, 1);
  assert.deepEqual(termLines(r), ['[path 1]: private term in file path', 'resolved.txt:1: private term', 'side.txt:1: private term']);
});

test('an added line that starts with "++ " is read as content, not as a file header', () => {
  const fx = fixture({ source: false });
  fx.put('a.txt', `ok\n++ ${TERM} here\n${TERM} again\n`);
  git(fx.repo, 'add', '-A');
  const r = checkPublic(fx.repo, '--staged', { env: {} });
  assert.deepEqual(termLines(r), ['a.txt:2: private term', 'a.txt:3: private term']);
});

test('a private term in a file path is refused, and no part of the path is printed', () => {
  const fx = fixture({ source: false });
  const base = git(fx.repo, 'rev-parse', 'HEAD');
  fx.put(`docs/${TERM}-notes.md`, '');
  git(fx.repo, 'add', '-A');
  const staged = checkPublic(fx.repo, '--staged', { env: {} });
  assert.deepEqual(termLines(staged), ['[path 1]: private term in file path']);
  git(fx.repo, 'commit', '-q', '-m', 'notes');
  assert.deepEqual(termLines(checkPublic(fx.repo, `${base}..HEAD`, { env: {} })), ['[path 1]: private term in file path']);
  assert.deepEqual(termLines(checkPublic(fx.repo, '--tree', { env: {} })), ['[path 1]: private term in file path']);
  assert.doesNotMatch(staged.lines.join('\n'), new RegExp(TERM, 'i'));
});

// Checkout settings that change how git prints a diff must not hide an added line.
function hiddenBy(setup) {
  const fx = fixture({ source: false });
  setup(fx);
  fx.put('a.txt', `${TERM}\n`);
  git(fx.repo, 'add', '-A');
  return termLines(checkPublic(fx.repo, '--staged', { env: {} }));
}

test('color.diff=always does not hide added lines', () => {
  assert.deepEqual(hiddenBy((fx) => { git(fx.repo, 'config', 'color.ui', 'always'); git(fx.repo, 'config', 'color.diff', 'always'); }), ['a.txt:1: private term']);
});

test('a -diff attribute does not hide added lines', () => {
  assert.deepEqual(hiddenBy((fx) => fx.put('.gitattributes', '*.txt -diff\n')), ['a.txt:1: private term']);
});

test('a textconv driver does not hide added lines', () => {
  assert.deepEqual(hiddenBy((fx) => {
    fx.put('.gitattributes', '*.txt diff=hide\n');
    git(fx.repo, 'config', 'diff.hide.textconv', 'true');
  }), ['a.txt:1: private term']);
});

test('an external diff driver does not hide added lines', () => {
  assert.deepEqual(hiddenBy((fx) => git(fx.repo, 'config', 'diff.external', 'true')), ['a.txt:1: private term']);
});

test('a worktree uses the main checkout\'s private data', () => {
  const fx = fixture();
  const wt = path.join(path.dirname(fx.repo), 'wt');
  git(fx.repo, 'worktree', 'add', '-q', '-b', 'side', wt);
  fs.writeFileSync(path.join(wt, 'a.txt'), `${TERM}\n`);
  git(wt, 'add', '-A');
  const r = checkPublic(wt, '--staged', { env: {} });
  assert.equal(r.status, 1);
  assert.ok(r.lines.includes('a.txt:1: private term'));
});
