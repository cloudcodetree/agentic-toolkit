import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkCrossref, findSecret, parseFrontmatter, runScan, writeMarketplace } from '../src/harvest.mjs';

// One family per project name: the plain way to name sources in the config.
const each = (...names) => Object.fromEntries(names.map((name) => [name, { sources: [name] }]));

// A throwaway root holding source projects, plus a toolkit repo that scans it.
function fixture(config = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harvest-')));
  const root = path.join(tmp, 'projects');
  const repo = path.join(tmp, 'toolkit');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(repo, 'tools', 'harvest', '.data', 'crossref'), { recursive: true });
  const put = (rel, body, mtime) => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
    if (mtime) fs.utimesSync(full, mtime, mtime);
    return full;
  };
  const inRepo = (rel, body) => {
    const full = path.join(repo, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof body === 'string' ? body : JSON.stringify(body));
    return full;
  };
  inRepo('tools/harvest/.data/config.json', { roots: [root], ...config });
  const read = (rel) => fs.readFileSync(path.join(repo, rel), 'utf8');
  const exists = (rel) => fs.existsSync(path.join(repo, rel));
  const written = () => read('tools/harvest/.data/CATALOG.md') + read('tools/harvest/.data/inventory.json') + read('tools/harvest/.data/CROSSREF.md');
  return { root, repo, put, inRepo, read, exists, written };
}

const agent = (name, body = 'Body.') => `---\nname: ${name}\ndescription: ${name} agent\n---\n\n${body}\n`;
const ids = (list) => list.map((s) => s.id).sort();

test('parseFrontmatter reads plain values and block scalars', () => {
  const fm = parseFrontmatter('---\nname: x\ndescription: |\n  First line\n  second line\ntools: Read\n---\nbody');
  assert.equal(fm.name, 'x');
  assert.equal(fm.description, 'First line second line');
  assert.equal(fm.tools, 'Read');
  assert.deepEqual(parseFrontmatter('no frontmatter'), {});
});

test('findSecret flags a real key shape and ignores a pattern definition', () => {
  assert.equal(findSecret('token = ' + 'ghp_' + 'a'.repeat(36)), 'GitHub token');
  assert.equal(findSecret("'AWS access key id|AKIA[0-9A-Z]{16}'"), null);
  assert.equal(findSecret('nothing to see'), null);
});

test('scan snapshots each family once, merging identical copies and picking the newest variant', () => {
  const fx = fixture({ families: { shared: { sources: ['alpha', 'beta'] }, ...each('gamma') } });
  fx.put('alpha/.claude/agents/same.md', agent('same'));
  fx.put('beta/.claude/agents/same.md', agent('same'));
  fx.put('alpha/.claude/agents/drift.md', agent('drift', 'old'), new Date('2026-01-01'));
  fx.put('beta/.claude/agents/drift.md', agent('drift', 'new'), new Date('2026-06-01'));
  fx.put('alpha/.claude/skills/do-it/SKILL.md', '---\nname: do-it\ndescription: does it\n---\n');
  fx.put('alpha/.claude/skills/do-it/scripts/run.sh', '#!/bin/sh\n');
  fx.put('gamma/.claude/commands/team/go.md', 'Go.\n');
  fx.put('gamma/.claude/rules/working.md', '# Working\n');
  fx.put('gamma/node_modules/pkg/.claude/agents/vendored.md', agent('vendored'));

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.map((f) => f.name), ['gamma', 'shared']);
  assert.equal(scanResult.pieces.length, 7);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), [
    'gamma:command/team/go', 'gamma:rule/working',
    'shared:agent/drift', 'shared:agent/same', 'shared:skill/do-it',
  ]);
  assert.match(fx.read('tools/harvest/.data/sources/shared/agents/drift.md'), /new/);
  assert.ok(fx.exists('tools/harvest/.data/sources/shared/skills/do-it/scripts/run.sh'));
  assert.ok(fx.exists('tools/harvest/.data/sources/gamma/commands/team/go.md'));
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /shared:agent\/drift/);
  assert.equal(JSON.parse(fx.read('tools/harvest/.data/inventory.json')).families.length, 2);
});

test('prefer "first" takes the first listed source over a newer copy', () => {
  const fx = fixture({ families: { shared: { sources: ['alpha', 'beta'], prefer: 'first' } } });
  fx.put('alpha/.claude/hooks/guard.sh', 'TOGGLE=0\n', new Date('2026-01-01'));
  fx.put('beta/.claude/hooks/guard.sh', 'TOGGLE=1\n', new Date('2026-06-01'));
  runScan(fx.repo);
  assert.equal(fx.read('tools/harvest/.data/sources/shared/hooks/guard.sh'), 'TOGGLE=0\n');
});

test('the snapshot records how the source project wired its hooks', () => {
  const fx = fixture({ families: each('alpha') });
  fx.put('alpha/.claude/hooks/guard.sh', '#!/bin/sh\n');
  fx.put('alpha/.claude/settings.json', JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'bash .claude/hooks/guard.sh' }] }] },
  }));
  runScan(fx.repo);
  const wiring = JSON.parse(fx.read('tools/harvest/.data/sources/alpha/hooks/wiring.source.json'));
  assert.deepEqual(wiring.wiring, [{ event: 'PreToolUse', matcher: 'Bash', hook: { type: 'command', command: 'bash .claude/hooks/guard.sh' } }]);
});

test('a project the config does not name is never opened', () => {
  const fx = fixture({ families: each('named', 'gone') });
  fx.put('named/.claude/agents/ok.md', agent('ok'));
  fx.put('zzstranger/.claude/agents/zzagent.md', agent('zzagent'));
  fx.put('zzother/.claude/skills/zzskill/SKILL.md', '---\nname: zzskill\n---\n');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.unnamedCount, 2);
  assert.deepEqual(scanResult.missing, ['gone']);
  assert.deepEqual(fs.readdirSync(path.join(fx.repo, 'tools/harvest/.data/sources')), ['named']);
  assert.doesNotMatch(fx.written(), /zzstranger|zzother|zzagent|zzskill/);
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /2 folder\(s\) under the roots are not named in the config/);
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /`gone` is named in the config but was not found/);
});

test('a folder that holds a .no-harvest file is never read, at the project root or below it', () => {
  const fx = fixture({ families: each('named', 'optout') });
  fx.put('named/.claude/agents/ok.md', agent('ok'));
  fx.put('named/vault/.no-harvest', '');
  fx.put('named/vault/.claude/agents/hidden.md', agent('hidden'));
  fx.put('optout/.no-harvest', '');
  fx.put('optout/.claude/agents/secret.md', agent('secret'));

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.optedOutCount, 1);
  assert.deepEqual(fs.readdirSync(path.join(fx.repo, 'tools/harvest/.data/sources')), ['named']);
  assert.doesNotMatch(fx.written(), /optout|hidden|secret/);
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /1 named folder\(s\) hold a `\.no-harvest` file/);
});

test('a .no-harvest file inside a .claude folder keeps the whole folder unread', () => {
  const fx = fixture({ families: each('named') });
  fx.put('named/.claude/.no-harvest', '');
  fx.put('named/.claude/agents/hidden.md', agent('hidden'));
  fx.put('named/.claude/settings.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'zzwired' }] }] } }));
  fx.put('named/.agents/agents/ok.md', agent('ok'));

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.deepEqual(scanResult.wiring, {});
  assert.doesNotMatch(fx.written(), /hidden|zzwired/);
});

test('a .no-harvest file in a folder under .claude keeps that folder unread', () => {
  const fx = fixture({ families: each('named') });
  fx.put('named/.claude/skills/open-skill/SKILL.md', '---\nname: open-skill\n---\n');
  fx.put('named/.claude/skills/privskill/.no-harvest', '');
  fx.put('named/.claude/skills/privskill/SKILL.md', '---\nname: privskill\n---\n');
  fx.put('named/.claude/agents/team/.no-harvest', '');
  fx.put('named/.claude/agents/team/zzteam.md', agent('zzteam'));
  fx.put('named/.claude/hooks/.no-harvest', '');
  fx.put('named/.claude/hooks/zzguard.sh', '#!/bin/sh\n');

  const { families } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:skill/open-skill']);
  assert.doesNotMatch(fx.written(), /privskill|zzteam|zzguard/);
  assert.ok(!fx.exists('tools/harvest/.data/sources/named/skills/privskill'));
});

// A link to every kind of folder the scan must never read. Each one is refused and only counted.
function linkFixture() {
  const fx = fixture({ families: each('named', 'closed'), exclude: [{ project: 'closed', reason: 'private' }] });
  fx.put('named/.claude/agents/ok.md', agent('ok'));
  const link = (target, rel) => {
    fs.mkdirSync(path.dirname(path.join(fx.root, rel)), { recursive: true });
    fs.symlinkSync(path.join(fx.root, target), path.join(fx.root, rel));
  };
  return { ...fx, link };
}

test('a symlink into a project under an NDA marker is refused', () => {
  const fx = linkFixture();
  fx.put('ndaproj/.claude/nda/denylist.txt', 'acme\n');
  fx.put('ndaproj/.claude/skills/clientskill/SKILL.md', '---\nname: clientskill\n---\n');
  fx.link('ndaproj/.claude/skills/clientskill', 'named/.claude/skills/linked');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.counters.refused, 1);
  assert.doesNotMatch(fx.written(), /ndaproj|clientskill|linked/);
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /1 path\(s\) lead outside their project or into a folder that is never read/);
});

test('a symlink to a file outside the named project is refused', () => {
  const fx = linkFixture();
  fx.put('elsewhere/zzshared.md', agent('zzshared'));
  fx.link('elsewhere/zzshared.md', 'named/.claude/agents/zzshared.md');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.counters.refused, 1);
  assert.doesNotMatch(fx.written(), /zzshared|elsewhere/);
});

test('a symlink into an excluded project is refused', () => {
  const fx = linkFixture();
  fx.put('closed/.claude/agents/zzclosed.md', agent('zzclosed'));
  fx.link('closed/.claude/agents', 'named/.claude/agents/borrowed');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.counters.refused, 1);
  assert.doesNotMatch(fx.written(), /zzclosed|borrowed/);
});

test('a symlink into an opted-out folder of the same project is refused', () => {
  const fx = linkFixture();
  fx.put('named/vault/.no-harvest', '');
  fx.put('named/vault/zzvaulted.md', agent('zzvaulted'));
  fx.link('named/vault/zzvaulted.md', 'named/.claude/agents/zzvaulted.md');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.counters.refused, 1);
  assert.doesNotMatch(fx.written(), /zzvaulted/);
});

test('a client clone written in another case is still refused', (t) => {
  const fx = linkFixture();
  fx.put('named/vendor/zzclient.md', agent('zzclient'));
  if (!fs.existsSync(path.join(fx.root, 'named/VENDOR'))) {
    t.skip('case-sensitive filesystem: a path in another case is another folder');
    return;
  }
  fx.put('engagement/.claude/nda/denylist.txt', 'acme\n');
  fs.mkdirSync(path.join(fx.root, 'engagement/client'));
  fs.symlinkSync(path.join(fx.root, 'named/VENDOR'), path.join(fx.root, 'engagement/client/app'));
  fx.link('named/vendor/zzclient.md', 'named/.claude/agents/zzclient.md');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.equal(scanResult.counters.refused, 1);
  assert.doesNotMatch(fx.written(), /zzclient/);
});

test('an NDA project nested inside a named project is never read, and neither is its client clone', () => {
  const fx = linkFixture();
  fx.put('named/work/.claude/nda/denylist.txt', 'acme\n');
  fx.put('named/work/.claude/agents/zzleak.md', agent('zzleak'));
  fx.put('named/clone/.claude/agents/zztheirs.md', agent('zztheirs'));
  fs.mkdirSync(path.join(fx.root, 'named/work/client'));
  fs.symlinkSync(path.join(fx.root, 'named/clone'), path.join(fx.root, 'named/work/client/app'));
  fx.link('named/clone/.claude/agents/zztheirs.md', 'named/.claude/agents/zzlinked.md');

  const { families } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['named:agent/ok']);
  assert.doesNotMatch(fx.written(), /zzleak|zztheirs|zzlinked/);
});

test('a project under an NDA marker is never read, and neither is the clone it links to', () => {
  const fx = fixture({ families: each('open', 'secret-client-work', 'client-clone') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('secret-client-work/.claude/nda/denylist.txt', 'acme\n');
  fx.put('secret-client-work/.claude/agents/leak.md', agent('leak'));
  fx.put('client-clone/.claude/agents/theirs.md', agent('theirs'));
  fs.mkdirSync(path.join(fx.root, 'secret-client-work/client'));
  fs.symlinkSync(path.join(fx.root, 'client-clone'), path.join(fx.root, 'secret-client-work/client/app'));

  const { families } = runScan(fx.repo);
  assert.deepEqual(families.map((f) => f.name), ['open']);
  assert.deepEqual(fs.readdirSync(path.join(fx.repo, 'tools/harvest/.data/sources')), ['open']);
  assert.doesNotMatch(fx.written(), /secret-client-work|client-clone|leak|theirs/);
  assert.match(fx.read('tools/harvest/.data/CATALOG.md'), /2 folder\(s\) under a confidentiality marker/);
});

test('a named clone is still refused when the NDA project that links to it is not named', () => {
  const fx = fixture({ families: each('open', 'client-clone') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('engagement/.claude/nda/denylist.txt', 'acme\n');
  fx.put('client-clone/.claude/agents/theirs.md', agent('theirs'));
  fs.mkdirSync(path.join(fx.root, 'engagement/client'));
  fs.symlinkSync(path.join(fx.root, 'client-clone'), path.join(fx.root, 'engagement/client/app'));

  const { families } = runScan(fx.repo);
  assert.deepEqual(families.map((f) => f.name), ['open']);
  assert.doesNotMatch(fx.written(), /engagement|client-clone|theirs/);
});

test('excluded projects, skip rules, gitignored files and secrets are left out and reported', () => {
  const fx = fixture({
    families: each('open', 'private'),
    exclude: [{ project: 'private', reason: 'private material' }],
    skip: [{ match: 'open:skill/vendor-*', reason: 'third-party' }],
  });
  fx.put('private/.claude/agents/no.md', agent('no'));
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('open/.claude/agents/local.md', agent('local'));
  fx.put('open/.claude/agents/keyed.md', agent('keyed', 'key ' + 'ghp_' + 'b'.repeat(36)));
  fx.put('open/.claude/skills/vendor-thing/SKILL.md', '---\nname: vendor-thing\n---\n');
  fx.put('open/.gitignore', '.claude/agents/local.md\n');
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['open:agent/ok']);
  const reasons = Object.fromEntries(scanResult.skipped.map((s) => [s.id, s.reason]));
  assert.equal(reasons['open:agent/local'], 'gitignored in its source repo');
  assert.equal(reasons['open:agent/keyed'], 'possible secret (GitHub token)');
  assert.equal(reasons['open:skill/vendor-thing'], 'third-party');
  assert.deepEqual(scanResult.excludedProjects, [{ project: 'private', reason: 'private material' }]);
  assert.ok(!fx.exists('tools/harvest/.data/sources/private'));
});

// A git project with one gitignored agent. When git cannot answer, the scan must stop, not
// snapshot the ignored file.
function ignoredFixture() {
  const fx = fixture({ families: each('open') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('open/.claude/agents/local.md', agent('local'));
  fx.put('open/.gitignore', '.claude/agents/local.md\n');
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);
  return fx;
}

function withPath(dir, fn) {
  const old = process.env.PATH;
  process.env.PATH = dir;
  try { return fn(); } finally { process.env.PATH = old; }
}

test('the scan stops when git is missing from PATH', () => {
  const fx = ignoredFixture();
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'nogit-'));
  assert.throws(() => withPath(empty, () => runScan(fx.repo)), /git/);
  assert.ok(!fx.exists('tools/harvest/.data/sources/open'));
});

test('the scan stops when a project has a corrupt .git', () => {
  const fx = ignoredFixture();
  fs.writeFileSync(path.join(fx.root, 'open/.git/HEAD'), 'not a ref\n');
  assert.throws(() => runScan(fx.repo), /git/);
  assert.ok(!fx.exists('tools/harvest/.data/sources/open'));
});

test('the scan stops when git check-ignore fails', () => {
  const fx = ignoredFixture();
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'fakegit-'));
  fs.writeFileSync(path.join(bin, 'git'), [
    '#!/bin/sh',
    'for a in "$@"; do [ "$a" = check-ignore ] && { echo "fatal: simulated failure" >&2; exit 128; }; done',
    `exec "${realGit}" "$@"`,
    '',
  ].join('\n'), { mode: 0o755 });
  assert.throws(() => withPath(bin, () => runScan(fx.repo)), /git check-ignore failed/);
  assert.ok(!fx.exists('tools/harvest/.data/sources/open'));
});

test('the scan stops when a project links into a repo whose .git is corrupt', () => {
  const fx = fixture({ families: each('open') });
  const outside = path.join(path.dirname(fx.root), 'outside-repo');
  fs.mkdirSync(path.join(outside, 'sub/.claude/agents'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'sub/.claude/agents/ok.md'), agent('ok'));
  fs.writeFileSync(path.join(outside, 'sub/.claude/agents/local.md'), agent('local'));
  fs.writeFileSync(path.join(outside, '.gitignore'), 'sub/.claude/agents/local.md\n');
  spawnSync('git', ['init', '-q', outside]);
  fs.writeFileSync(path.join(outside, '.git/HEAD'), 'not a ref\n');
  fs.symlinkSync(path.join(outside, 'sub'), path.join(fx.root, 'open'));
  assert.throws(() => runScan(fx.repo), /git/);
  assert.ok(!fx.exists('tools/harvest/.data/sources/open'));
});

test('a file gitignored by a repo nested in a non-git project is left out', () => {
  const fx = fixture({ families: each('open') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('open/sub/.claude/agents/local.md', agent('local'));
  fx.put('open/sub/.gitignore', '.claude/agents/local.md\n');
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open/sub')]);

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['open:agent/ok']);
  assert.deepEqual(scanResult.skipped, [{ id: 'open:agent/local', reason: 'gitignored in its source repo' }]);
  assert.ok(!fx.exists('tools/harvest/.data/sources/open/agents/local.md'));
});

test('a nested repo that an outer repo gitignores is left out', () => {
  const fx = fixture({ families: each('open') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('open/.gitignore', '/nested/\n');
  fx.put('open/nested/.claude/agents/zzinner.md', agent('zzinner'));
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open/nested')]);

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['open:agent/ok']);
  assert.deepEqual(scanResult.skipped, [{ id: 'open:agent/zzinner', reason: 'gitignored in its source repo' }]);
  assert.doesNotMatch(fs.readFileSync(path.join(fx.repo, 'tools/harvest/.data/inventory.json'), 'utf8'), /zzinner\.md/);
});

for (const [pattern, file] of [['nested/*', 'zzinner.md'], ['*-local.md', 'zzinner-local.md']]) {
  test(`an outer repo's "${pattern}" ignores a file inside a nested repo`, () => {
    const fx = fixture({ families: each('open') });
    fx.put('open/.claude/agents/ok.md', agent('ok'));
    fx.put('open/.gitignore', `${pattern}\n`);
    fx.put(`open/nested/.claude/agents/${file}`, agent('zzinner'));
    spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);
    spawnSync('git', ['init', '-q', path.join(fx.root, 'open/nested')]);

    const { families, scanResult } = runScan(fx.repo);
    assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['open:agent/ok']);
    assert.deepEqual(scanResult.skipped.map((s) => s.reason), ['gitignored in its source repo']);
  });
}

test('a gitignored file with a non-ASCII name is left out', () => {
  const fx = fixture({ families: each('open') });
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fx.put('open/.claude/agents/café-local.md', agent('café-local'));
  fx.put('open/.gitignore', '*-local.md\n');
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families.flatMap((f) => f.pieces.map((p) => p.id)), ['open:agent/ok']);
  assert.deepEqual(scanResult.skipped, [{ id: 'open:agent/café-local', reason: 'gitignored in its source repo' }]);
});

test('the gitignore check still works when a folder is a symlink', () => {
  const fx = fixture({ families: each('open') });
  fx.put('open/.claude/skills/tool/SKILL.md', '---\nname: tool\n---\n');
  fx.put('open/private/agents/advisor.md', agent('advisor'));
  fx.put('open/.claude/agents/ok.md', agent('ok'));
  fs.mkdirSync(path.join(fx.root, 'open/.agents'));
  fs.symlinkSync('../.claude/skills', path.join(fx.root, 'open/.agents/skills'));
  fs.symlinkSync(path.join(fx.root, 'open/private/agents/advisor.md'), path.join(fx.root, 'open/.claude/agents/advisor.md'));
  fx.put('open/.gitignore', '/.claude/agents/advisor.md\n/private/\n');
  spawnSync('git', ['init', '-q', path.join(fx.root, 'open')]);

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families[0].pieces.map((p) => p.id), ['open:agent/ok', 'open:skill/tool']);
  assert.deepEqual(scanResult.skipped, [{ id: 'open:agent/advisor', reason: 'gitignored in its source repo' }]);
});

test('a rescan removes snapshot files whose source is gone', () => {
  const fx = fixture({ families: each('alpha') });
  fx.put('alpha/.claude/agents/keep.md', agent('keep'));
  const gone = fx.put('alpha/.claude/agents/gone.md', agent('gone'));
  runScan(fx.repo);
  assert.ok(fx.exists('tools/harvest/.data/sources/alpha/agents/gone.md'));
  fs.rmSync(gone);
  runScan(fx.repo);
  assert.ok(!fx.exists('tools/harvest/.data/sources/alpha/agents/gone.md'));
  assert.ok(fx.exists('tools/harvest/.data/sources/alpha/agents/keep.md'));
});

test('the cross-reference sorts sources into mapped, left out and unmapped', () => {
  const fx = fixture({ families: each('alpha', 'beta') });
  fx.put('alpha/.claude/agents/reviewer.md', agent('reviewer'));
  fx.put('beta/.claude/agents/auditor.md', agent('auditor'));
  fx.put('alpha/.claude/commands/db.md', 'Run the database script.\n');
  fx.put('beta/.claude/skills/new-thing/SKILL.md', '---\nname: new-thing\n---\n');
  fx.inRepo('tools/harvest/.data/crossref/review.json', {
    pieces: {
      'agents/security-reviewer.md': ['alpha:agent/reviewer', 'beta:agent/auditor', 'elsewhere:skill/method'],
      'commands/review.md': [],
    },
    left_out: [{ id: 'alpha:command/db', reason: 'Wraps one project.' }],
  });

  const { report } = runScan(fx.repo);
  assert.equal(report.total, 4);
  assert.deepEqual(ids(report.mapped), ['alpha:agent/reviewer', 'beta:agent/auditor']);
  assert.deepEqual(report.mapped[0].usedBy, ['review/agents/security-reviewer.md']);
  assert.deepEqual(report.leftOut.map((s) => [s.id, s.reason]), [['alpha:command/db', 'Wraps one project.']]);
  assert.deepEqual(ids(report.unmapped), ['beta:skill/new-thing']);
  assert.deepEqual(report.notScanned, ['elsewhere:skill/method']);
  assert.deepEqual(report.changed, []);

  const page = fx.read('tools/harvest/.data/CROSSREF.md');
  assert.match(page, /\| 4 \| 2 \| 1 \| 1 \| 0 \|/);
  assert.match(page, /\| alpha \| 2 \| 1 \| 1 \| 0 \| 50% \|/);
  assert.match(page, /\| beta \| 2 \| 1 \| 0 \| 1 \| 50% \|/);
  assert.match(page, /`commands\/review.md` \| written new/);
});

test('a source that changes after it was mapped is reported until it is accepted', () => {
  const fx = fixture({ families: each('alpha') });
  const source = fx.put('alpha/.claude/agents/reviewer.md', agent('reviewer', 'first version'));
  fx.inRepo('tools/harvest/.data/crossref/review.json', { pieces: { 'agents/reviewer.md': ['alpha:agent/reviewer'] } });

  assert.deepEqual(runScan(fx.repo).report.changed, []);
  fs.writeFileSync(source, agent('reviewer', 'second version'));
  assert.deepEqual(ids(runScan(fx.repo).report.changed), ['alpha:agent/reviewer']);
  assert.deepEqual(ids(runScan(fx.repo).report.changed), ['alpha:agent/reviewer']);
  assert.deepEqual(runScan(fx.repo, { accept: true }).report.changed, []);
  assert.deepEqual(runScan(fx.repo).report.changed, []);
});

test('a family can track project files outside .claude, with the same privacy rules', () => {
  const fx = fixture({ families: { app: { sources: ['app'], track: ['tools/**', '.githooks/*', 'docs/wiki/*.md'] } } });
  fx.put('app/tools/e2e/judge.mjs', 'export const judge = 1;\n');
  fx.put('app/tools/gate.sh', '#!/bin/sh\n');
  fx.put('app/tools/node_modules/dep/index.js', 'vendored\n');
  fx.put('app/tools/blob.bin', 'a\u0000b');
  fx.put('app/tools/keyed.sh', 'TOKEN=' + 'ghp_' + 'c'.repeat(36) + '\n');
  fx.put('app/tools/vault/.no-harvest', '');
  fx.put('app/tools/vault/hidden.sh', 'hidden\n');
  fx.put('app/.githooks/pre-push', '#!/bin/sh\n');
  fx.put('app/docs/wiki/HOME.md', '# Home\n');
  fx.put('app/docs/wiki/deep/page.md', '# Not matched: * stays in one folder\n');
  fx.put('app/src/main.js', 'not tracked\n');

  const { families, scanResult } = runScan(fx.repo);
  assert.deepEqual(families[0].pieces.map((p) => p.id), [
    'app:file/.githooks/pre-push', 'app:file/docs/wiki/HOME.md', 'app:file/tools/e2e/judge.mjs', 'app:file/tools/gate.sh',
  ]);
  assert.deepEqual(scanResult.skipped, [{ id: 'app:file/tools/keyed.sh', reason: 'possible secret (GitHub token)' }]);
  assert.equal(fx.read('tools/harvest/.data/sources/app/files/tools/e2e/judge.mjs'), 'export const judge = 1;\n');
  assert.doesNotMatch(fx.written(), /hidden|vendored|main\.js/);
});

test('cross-reference ids may use * to account for many files at once', () => {
  const fx = fixture({ families: { app: { sources: ['app'], track: ['tools/**'] } } });
  fx.put('app/tools/desktop-build.sh', 'a\n');
  fx.put('app/tools/desktop-release.sh', 'b\n');
  fx.put('app/tools/e2e/run.mjs', 'c\n');
  fx.put('app/tools/lint.mjs', 'd\n');
  fx.inRepo('tools/harvest/.data/crossref/qa.json', {
    pieces: { 'skills/e2e': ['app:file/tools/e2e/*'] },
    left_out: [{ id: 'app:file/tools/desktop-*', reason: 'One app\'s packaging.' }, { id: 'app:file/tools/gone-*', reason: 'Old.' }],
  });
  const { report } = runScan(fx.repo);
  assert.deepEqual(ids(report.mapped), ['app:file/tools/e2e/run.mjs']);
  assert.deepEqual(ids(report.leftOut), ['app:file/tools/desktop-build.sh', 'app:file/tools/desktop-release.sh']);
  assert.deepEqual(ids(report.unmapped), ['app:file/tools/lint.mjs']);
  assert.deepEqual(report.notScanned, ['app:file/tools/gone-*']);
});

test('the check reports the cross-reference and writes nothing', () => {
  const fx = fixture({ families: each('alpha') });
  fx.put('alpha/.claude/agents/reviewer.md', agent('reviewer'));
  fx.put('alpha/.claude/agents/extra.md', agent('extra'));
  fx.inRepo('tools/harvest/.data/crossref/qa.json', { pieces: { 'agents/reviewer.md': ['alpha:agent/reviewer'] } });
  const report = checkCrossref(fx.repo);
  assert.deepEqual(ids(report.mapped), ['alpha:agent/reviewer']);
  assert.deepEqual(ids(report.unmapped), ['alpha:agent/extra']);
  assert.deepEqual(fs.readdirSync(path.join(fx.repo, 'tools/harvest/.data')).sort(), ['config.json', 'crossref']);
});

test('the marketplace lists every plugin under its domain folder and keeps its other fields', () => {
  const fx = fixture();
  fx.inRepo('.claude-plugin/marketplace.json', {
    name: 'kit', owner: { name: 'Owner' }, metadata: { description: 'Kept.' }, plugins: [{ name: 'stale', source: './plugins/stale' }],
  });
  fx.inRepo('plugins/quality/quality-review/.claude-plugin/plugin.json', { name: 'quality-review', description: 'Reviews.', version: '1.2.0' });
  fx.inRepo('plugins/quality/quality-guardrails/.claude-plugin/plugin.json', { name: 'quality-guardrails' });
  fx.inRepo('plugins/business/business-legal/.claude-plugin/plugin.json', { name: 'business-legal' });
  fx.inRepo('plugins/CONVENTIONS.md', '# Not a plugin\n');
  fx.inRepo('plugins/quality/drafts/notes.md', 'no manifest here\n');

  writeMarketplace(fx.repo);
  const market = JSON.parse(fx.read('.claude-plugin/marketplace.json'));
  assert.equal(market.name, 'kit');
  assert.deepEqual(market.owner, { name: 'Owner' });
  assert.deepEqual(market.metadata, { description: 'Kept.' });
  assert.deepEqual(market.plugins, [
    { name: 'business-legal', source: './plugins/business/business-legal', category: 'business' },
    { name: 'quality-guardrails', source: './plugins/quality/quality-guardrails', category: 'quality' },
    { name: 'quality-review', source: './plugins/quality/quality-review', description: 'Reviews.', version: '1.2.0', category: 'quality' },
  ]);
});
