import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fake, git, put, repo, run, standIns, tempDir, TEMPLATES } from './helpers.mjs';

/** The jobs of a workflow template, by name, each as its own block of text. */
function jobsOf(file) {
  const text = readFileSync(path.join(TEMPLATES, 'dot-github/workflows', file), 'utf8');
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  const jobs = {};
  for (const block of body.split(/\n(?= {2}[\w-]+:\n)/)) {
    const name = /^ {2}([\w-]+):/.exec(block)?.[1];
    if (name) jobs[name] = block;
  }
  return jobs;
}

test('ci workflow: the scans and checks jobs run for every pull request, whatever its branch is called', () => {
  // A skipped required check counts as passed, so a skip by branch name lets
  // `git push --no-verify origin worktree-x` reach a green pull request unscanned.
  const jobs = jobsOf('ci-gates.yml');
  for (const name of ['scans', 'checks']) {
    assert.ok(jobs[name], `the ${name} job exists`);
    assert.ok(!/^ {4}if:/m.test(jobs[name]), `the ${name} job has no condition that can skip it`);
    assert.ok(!/head_ref|worktree-/.test(jobs[name]), `the ${name} job never looks at the branch name`);
  }
});

test('ci workflow: the checks job runs the base branch\'s command list, never the pull request\'s alone', () => {
  // A pull request that empties pre_push.commands or breaks the settings file must not get a green
  // required check for running nothing.
  const checks = jobsOf('ci-gates.yml').checks;
  assert.match(checks, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.sha \}\}/);
  assert.match(checks, /config=\.\.\/rules\/\.claude\/quality-ci-gates\.json/);
  assert.match(checks, /node "\$scripts\/gate-run" "\$@"/);
});

test('ci workflow: no pull request code runs before the checks job has read the base branch\'s copy', () => {
  // Install scripts are pull request code: they could rewrite ../rules, plant links there, or
  // write GITHUB_ENV. So the install runs none, the choice of what to run is made before it, and
  // the base copy is cleared and checked out again after it.
  const checks = jobsOf('ci-gates.yml').checks;
  const at = (re) => { const m = re.exec(checks); assert.ok(m, `the checks job has ${re}`); return m.index; };
  const decide = at(/id: base\n/);
  const install = at(/npm ci --ignore-scripts/);
  const clear = at(/rm -rf "\$GITHUB_WORKSPACE\/rules"/);
  const fresh = at(/- name: Check out the base commit's gate scripts and settings, after the install/);
  const runs = at(/- name: Run pre_push\.commands/);
  assert.ok(decide < install && install < clear && clear < fresh && fresh < runs, 'decide, install, clear, check out, run');
  assert.ok(!/npm ci(?! --ignore-scripts)/.test(checks), 'every install runs no scripts');
  assert.ok(!/--allow-empty --config/.test(checks), '--allow-empty is never passed unconditionally');
  assert.match(checks, /\[ "\$ALLOW_EMPTY" = 1 \] && set -- "\$@" --allow-empty/);
  assert.match(checks, /ALLOW_EMPTY: \$\{\{ steps\.base\.outputs\.allow_empty \}\}/);
});

/** The shell of a step's `run: |` block in a job, by the step's name. */
function runBlock(job, step) {
  const lines = job.slice(job.indexOf(`- name: ${step}`)).split('\n');
  const at = lines.findIndex((l) => /^\s+run: \|$/.test(l));
  assert.ok(at > 0, `the ${step} step has a run block`);
  const indent = lines[at + 1].match(/^\s*/)[0];
  const body = [];
  for (const l of lines.slice(at + 1)) { if (l.trim() && !l.startsWith(indent)) break; body.push(l.slice(indent.length)); }
  return body.join('\n');
}

test('ci workflow: the install uses the base commit\'s .npmrc, never the pull request\'s, and names every program', () => {
  // A text filter on the pull request's .npmrc can be dodged by quoting, escapes or ${} forms, so
  // the file is replaced: npm reads the base commit's copy, or none when the base has none.
  const job = jobsOf('ci-gates.yml').checks;
  const decide = runBlock(job, 'Decide from the base commit, before any pull request code runs');
  assert.match(decide, /cp rules\/\.npmrc "\$RUNNER_TEMP\/base\.npmrc"/, 'the base copy is kept before the base folder goes');
  assert.match(job, /sparse-checkout: \|\n(\s+\S+\n)*?\s+\/\.npmrc\n/, 'the base checkout includes the root .npmrc');
  const script = runBlock(job, 'Install, running no install scripts');
  const log = path.join(tempDir(), 'npm-log');
  const bin = standIns({ npm: `{ echo "args: $*"; if [ -e .npmrc ]; then echo "npmrc:"; cat .npmrc; else echo "npmrc: none"; fi; } > ${log}` });
  const install = (prNpmrc, baseNpmrc, { link } = {}) => {
    const dir = tempDir();
    const temp = tempDir();
    writeFileSync(path.join(dir, 'package-lock.json'), '{}\n');
    if (link) symlinkSync(link, path.join(dir, '.npmrc'));
    else if (prNpmrc !== null) writeFileSync(path.join(dir, '.npmrc'), prNpmrc);
    if (baseNpmrc !== null) writeFileSync(path.join(temp, 'base.npmrc'), baseNpmrc);
    const r = spawnSync('bash', ['-e', '-c', script], { cwd: dir, env: { ...process.env, RUNNER_TEMP: temp, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    return readFileSync(log, 'utf8');
  };
  const forms = ['script-shell=/tmp/x\n', '  GIT = ./evil\n', 'node_options=--require ./x.js\n', '"git"=./evil\n', 'g\\it=./evil\n', 'script-shell=${HOME}/x\n'];
  for (const form of forms) {
    const base = install(form, 'registry=https://registry.example.com/\n');
    assert.match(base, /^npmrc:\nregistry=https:\/\/registry\.example\.com\/\n$/m, `${form}: the base copy is what npm reads`);
    assert.ok(!/evil|\/tmp\/x|x\.js|HOME/.test(base), base);
    const none = install(form, null);
    assert.match(none, /^npmrc: none$/m, `${form}: with no base copy, npm reads no project .npmrc`);
  }
  const outside = path.join(tempDir(), 'outside');
  writeFileSync(outside, 'keep\n');
  install(null, 'registry=https://registry.example.com/\n', { link: outside });
  assert.equal(readFileSync(outside, 'utf8'), 'keep\n', 'a .npmrc link is removed, never written through');
  const args = install(null, null);
  assert.match(args, /^args: ci --ignore-scripts /m);
  assert.match(args, / --git=\/\S*git( |$)/m);
  assert.match(args, / --node-options= /);
  assert.match(args, / --script-shell=\/bin\/sh( |$)/m);
});

const scan = (dir, ...args) => run('gate-scan', args, { cwd: dir });

test('secrets: a staged credential is refused, by file and line, never echoed', () => {
  const dir = repo();
  put(dir, 'config.txt', `key = "${fake.aws()}"\n`);
  git(dir, 'add', 'config.txt');
  const r = scan(dir, '--staged');
  assert.equal(r.code, 1);
  assert.match(r.out, /config\.txt:1: an added line looks like a credential \(AWS access key\)/);
  assert.ok(!r.out.includes(fake.aws()), 'the scan never prints what it found');
});

test('secrets: prose naming a prefix and a value read from elsewhere pass', () => {
  const dir = repo();
  put(dir, 'doc.md', 'Keys start with the sk_live_ prefix.\nSMTP_PASSWORD = process.env.SMTP_PASSWORD\n');
  git(dir, 'add', 'doc.md');
  assert.equal(scan(dir, '--staged').code, 0);
});

test('secrets: every commit of a range is read, so a key added then removed still blocks', () => {
  const dir = repo();
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'a.txt', `${fake.github()}\n`);
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'add');
  put(dir, 'a.txt', 'clean\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'remove');
  const r = scan(dir, `${base}..HEAD`);
  assert.equal(r.code, 1);
  assert.match(r.out, /GitHub token/);
});

test('secrets: a binary attribute, a non-UTF-8 byte and a rename cannot hide a key', () => {
  const dir = repo({ files: { 'README.md': 'x\n', 'old/name.txt': 'plain\n' } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, '.gitattributes', '*.txt binary\n');
  writeFileSync(path.join(dir, 'pic.txt'), Buffer.concat([Buffer.from([0xff, 0xfe, 0x00]), Buffer.from(`\n${fake.stripe()}\n`)]));
  git(dir, 'mv', 'old/name.txt', 'renamed.txt');
  put(dir, 'renamed.txt', `plain\n${fake.privateKey()}\n`);
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'hide');
  const r = scan(dir, `${base}..HEAD`, '--only', 'secrets');
  assert.equal(r.code, 1);
  assert.match(r.out, /pic\.txt:2: .*Stripe live key/);
  assert.match(r.out, /renamed\.txt:2: .*private key block/);
});

test('secrets: allow_paths and a scoped allow entry let a fixture through, nothing else', () => {
  const dir = repo({ config: { secrets: { allow_paths: ['fixtures/*'], allow: [{ shape: 'AWS access key', paths: ['app.json'], line: '"public"' }] } } });
  put(dir, 'fixtures/keys.txt', `${fake.aws()}\n`);
  put(dir, 'app.json', `{"public": "${fake.aws()}"}\n`);
  git(dir, 'add', '-A');
  assert.equal(scan(dir, '--staged').code, 0);
  put(dir, 'other.json', `{"public": "${fake.aws()}"}\n`);
  git(dir, 'add', '-A');
  assert.equal(scan(dir, '--staged').code, 1);
});

test('secrets: a project pattern grep cannot read stops the scan with exit 2', () => {
  const dir = repo({ config: { secrets: { extra_patterns: ['broken|(unclosed'] } } });
  put(dir, 'a.txt', 'x\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'secrets');
  assert.equal(r.code, 2);
  assert.match(r.out, /cannot be read/);
});

test('secrets: a range git cannot read is exit 2, never clean', () => {
  const dir = repo();
  assert.equal(scan(dir, 'nosuchref..HEAD', '--only', 'secrets').code, 2);
});

test('content: a forbidden path is refused, its deletion is not', () => {
  const dir = repo();
  put(dir, 'CLAUDE.local.md', 'mine\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /CLAUDE\.local\.md: this path may not be committed/);
  git(dir, 'commit', '-q', '--no-verify', '-m', 'oops');
  git(dir, 'rm', '-q', 'CLAUDE.local.md');
  assert.equal(scan(dir, '--staged', '--only', 'content').code, 0);
});

test('content: a rule reads only its paths, and its allow text is removed first', () => {
  const dir = repo({ config: { content: { rules: [{ name: 'internal host', pattern: 'intranet\\.local', paths: ['src/*'], allow: ['docs\\.intranet\\.local'] }] } } });
  put(dir, 'src/a.ts', 'fetch("https://intranet.local/x")\n');
  put(dir, 'src/b.ts', 'link("https://docs.intranet.local/")\n');
  put(dir, 'notes.md', 'intranet.local is ours\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /src\/a\.ts:1: internal host/);
  assert.ok(!/b\.ts|notes\.md/.test(r.out), r.out);
});

test('content: the private-facts preset and an untracked denylist beside the main checkout', () => {
  const dir = repo({ config: { content: { presets: ['private-facts'], denylist_file: '../denylist.txt' } } });
  writeFileSync(path.join(dir, '..', 'denylist.txt'), '# names\nbluebird\n');
  put(dir, 'a.txt', `path ${['', 'home', 'someone', 'x'].join('/')}\nmail someone@company.io\nsee git@host.example:org/x\nbluebird ships\n`);
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: home path/);
  assert.match(r.out, /a\.txt:2: email address/);
  assert.match(r.out, /a\.txt:4: denylist entry \(line 2\)/);
  assert.ok(!/a\.txt:3/.test(r.out), 'the git remote form is allowed');
});

test('content: a plain one-term-per-line list is a denylist for lines, paths and messages; denylist_allow exempts attribution', () => {
  const config = { content: { denylist_file: '../terms.txt', denylist_allow: [{ paths: ['plugin.json'], line: '^\\s*"name"\\s*:' }] } };
  const dir = repo({ config });
  writeFileSync(path.join(dir, '..', 'terms.txt'), '# private names\nbluebird\nnightjar\n');
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'x/plugin.json', '{\n  "name": "Bluebird"\n}\n');
  put(dir, 'notes.md', 'the nightjar port\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'port the Bluebird parser');
  const r = scan(dir, `${base}..HEAD`, '--only', 'content,messages');
  assert.equal(r.code, 1);
  assert.match(r.out, /notes\.md:1: denylist entry/);
  assert.match(r.out, /message: denylist entry/);
  assert.ok(!/plugin\.json/.test(r.out), 'an attribution line the allow list names passes');
  assert.ok(!/bluebird|nightjar/i.test(r.out), 'a finding never prints the term');
  put(dir, 'x/plugin.json', '{\n  "name": "x",\n  "description": "for bluebird"\n}\n');
  git(dir, 'add', '-A');
  assert.match(scan(dir, '--staged', '--only', 'content').out, /x\/plugin\.json:3: denylist entry/, 'only the allowed line passes');
});

test('content: a denylist_allow entry that would exempt every line stops the scan', () => {
  const bad = [
    ['typo'],
    [{ paths: ['plugin.json'] }],
    [{ paths: ['plugin.json'], line: '' }],
    [{ paths: ['plugin.json'], line: '.*' }],
    [{ paths: [], line: '^name' }],
    [{ paths: 'plugin.json', line: '^name' }],
    [{ line: 7 }],
  ];
  for (const allow of bad) {
    const dir = repo({ config: { content: { denylist_file: '../terms.txt', denylist_allow: allow } } });
    writeFileSync(path.join(dir, '..', 'terms.txt'), 'bluebird\n');
    put(dir, 'a.txt', 'the bluebird port\n');
    git(dir, 'add', '-A');
    const r = scan(dir, '--staged', '--only', 'content');
    assert.equal(r.code, 2, `${JSON.stringify(allow)}: ${r.out}`);
    assert.match(r.out, /content\.denylist_allow\[0\]/);
  }
  const dir = repo({ config: { content: { denylist_file: '../terms.txt', denylist_allow: [{ line: '^\\s*"author"' }] } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), 'bluebird\n');
  put(dir, 'a.txt', '  "author": "Bluebird"\nthe bluebird port\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1, 'an entry with a line and no paths still applies everywhere');
  assert.match(r.out, /a\.txt:2: denylist entry/);
  assert.ok(!/a\.txt:1/.test(r.out), r.out);
});

test('content: a denylist line that is not a pattern stops the scan, and the line is never printed', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), 'fine\nbroken(kestrel\n');
  put(dir, 'a.txt', 'x\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 2);
  assert.match(r.out, /terms\.txt line 2 is not a valid pattern/);
  assert.ok(!/kestrel/.test(r.out), r.out);
});

test('content: a denylist line is one whole regex, an alternation included; a finding names its line number only', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), '# names\nbluebird|nightjar\n');
  put(dir, 'a.txt', 'the nightjar port\nthe bluebird port\nclean\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: denylist entry \(line 2\)/);
  assert.match(r.out, /a\.txt:2: denylist entry \(line 2\)/);
  assert.ok(!/bluebird|nightjar/i.test(r.out), 'no half of a line is ever printed as a label');
});

test('content: a denylist line that starts with re: is the regex after the prefix', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), 're: blue(bird|jay)\n');
  put(dir, 'a.txt', 'the bluejay port\nre: bluebird\nclean\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: denylist entry \(line 1\)/);
  assert.match(r.out, /a\.txt:2: denylist entry \(line 1\)/);
  assert.ok(!/a\.txt:3/.test(r.out), r.out);
  assert.ok(!/blue/.test(r.out), r.out);
  writeFileSync(path.join(dir, '..', 'terms.txt'), 're:   \n');
  const empty = scan(dir, '--staged', '--only', 'content');
  assert.equal(empty.code, 2, 'a prefix with nothing after it is refused');
  assert.match(empty.out, /terms\.txt line 1 matches an empty line/);
});

test('content: a denylist line that starts with text: is that text, its regex characters taken literally', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), 'text: c++ (beta)\n');
  put(dir, 'a.txt', 'built with C++ (Beta) today\ncc (beta)\nc+ beta\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: denylist entry \(line 1\)/);
  assert.ok(!/a\.txt:[23]/.test(r.out), 'only the literal text matches');
  assert.ok(!/beta/i.test(r.out), r.out);
});

test('content: a CRLF denylist matches like an LF one', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  writeFileSync(path.join(dir, '..', 'terms.txt'), 'bluebird\r\n  nightjar  \r\n');
  put(dir, 'a.txt', 'bluebird\nnightjar\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: denylist entry \(line 1\)/);
  assert.match(r.out, /a\.txt:2: denylist entry \(line 2\)/);
});

test('content: a denylist pattern that matches an empty line stops the scan, never matches everything', () => {
  const dir = repo({ config: { content: { denylist_file: '../terms.txt' } } });
  for (const bad of ['bluebird|\n', '|\n', 'x*\n']) {
    writeFileSync(path.join(dir, '..', 'terms.txt'), `fine\n${bad}`);
    put(dir, 'a.txt', 'clean\n');
    git(dir, 'add', '-A');
    const r = scan(dir, '--staged', '--only', 'content');
    assert.equal(r.code, 2, `${bad}: ${r.out}`);
    assert.match(r.out, /terms\.txt line 2 matches an empty line/);
    assert.ok(!/bluebird/.test(r.out), r.out);
  }
});

test('content: a denylist file that is not there is no rule, so CI without the file still runs', () => {
  const dir = repo({ config: { content: { denylist_file: 'tools/private/terms.txt' } } });
  put(dir, 'a.txt', 'x\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 0, r.out);
});

test('content: a symlink committed at a forbidden folder\'s own path is refused', () => {
  // `data/*` matches what is inside the folder, not a link that stands in for the folder itself.
  const dir = repo({ config: { content: { forbidden_paths: ['tools/private', 'tools/private/*'] } } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'docs/x/list.txt', 'dummy\n');
  mkdirSync(path.join(dir, 'tools'), { recursive: true });
  symlinkSync('../docs/x', path.join(dir, 'tools/private'));
  git(dir, 'add', 'docs', 'tools/private');
  git(dir, 'commit', '-q', '-m', 'swap the folder');
  const r = scan(dir, `${base}..HEAD`, '--only', 'content');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /tools\/private: this path may not be committed/);
});

test('content: a symlink at any folder above a forbidden one is refused when each is listed bare', () => {
  // A link at tools or tools/harvest swaps tools/harvest/.data as surely as a link at .data itself.
  const forbidden_paths = ['tools', 'tools/harvest', 'tools/harvest/.data', 'tools/harvest/.data/*'];
  for (const [link, target] of [['tools', 'elsewhere'], ['tools/harvest', '../elsewhere/harvest']]) {
    const dir = repo({ config: { content: { forbidden_paths } } });
    const base = git(dir, 'rev-parse', 'HEAD');
    put(dir, 'elsewhere/harvest/.data/banned-terms.txt', 'dummy\n');
    mkdirSync(path.dirname(path.join(dir, link)), { recursive: true });
    symlinkSync(target, path.join(dir, link));
    git(dir, 'add', 'elsewhere', link);
    git(dir, 'commit', '-q', '-m', 'swap');
    const r = scan(dir, `${base}..HEAD`, '--only', 'content');
    assert.equal(r.code, 1, `${link}: ${r.out}`);
    assert.match(r.out, new RegExp(`${link.replace('/', '\\/')}: this path may not be committed`));
  }
});

test('content: a change to the gate settings is announced', () => {
  const dir = repo();
  put(dir, '.claude/quality-ci-gates.json', '{}\n');
  git(dir, 'add', '-A');
  assert.match(scan(dir, '--staged', '--only', 'content').out, /edits the gate's own settings/);
});

test('headers: a new covered file without the header is named, in staged, range and tree modes', () => {
  const dir = repo({ config: { headers: { text: 'SPDX-License-Identifier: MIT' } } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'good.ts', '#!/usr/bin/env node\n// SPDX-License-Identifier: MIT\nexport {}\n');
  put(dir, 'bad.py', 'print(1)\n');
  put(dir, 'notes.md', 'prose\n');
  git(dir, 'add', '-A');
  const staged = scan(dir, '--staged', '--only', 'headers');
  assert.equal(staged.code, 1);
  assert.match(staged.out, /bad\.py: no licence header/);
  assert.ok(!/good\.ts|notes\.md/.test(staged.out));
  git(dir, 'commit', '-q', '-m', 'add');
  assert.equal(scan(dir, `${base}..HEAD`, '--only', 'headers').code, 1);
  assert.equal(scan(dir, '--tree', '--only', 'headers').code, 1);
});

test('messages: a path that asks for a trailer, and files that change together', () => {
  const config = { message: { require_trailer: [{ trailer: 'Security-review', paths: ['auth/*'] }], together: [{ group: 'client', paths: ['web/api.ts', 'app/api.ts'] }] } };
  const dir = repo({ config, files: { 'web/api.ts': '1\n', 'app/api.ts': '1\n', 'auth/a.ts': '1\n' } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'auth/a.ts', '2\n');
  git(dir, 'commit', '-q', '-am', 'auth change');
  put(dir, 'web/api.ts', '2\n');
  git(dir, 'commit', '-q', '-am', 'one side');
  put(dir, 'app/api.ts', '2\n');
  git(dir, 'commit', '-q', '-am', 'other side\n\nTogether-exempt: client: the app catches up next');
  put(dir, 'auth/a.ts', '3\n');
  git(dir, 'commit', '-q', '-am', 'auth again\n\nSecurity-review: token expiry checked');
  const r = scan(dir, `${base}..HEAD`, '--only', 'messages');
  assert.equal(r.code, 1);
  assert.equal(r.out.split('\n').filter((l) => /^\[gate-scan\] [0-9a-f]{12} /.test(l)).length, 2, r.out);
  assert.match(r.out, /Security-review: </);
  assert.match(r.out, /changes web\/api\.ts of 'client' but not app\/api\.ts/);
});

test('content: an allowed email form cannot hide a real address that contains it', () => {
  const dir = repo({ config: { content: { presets: ['private-facts'] } } });
  put(dir, 'a.txt', [
    'bob.noreply@company.io', 'secret@example.company.io', 'xgit@host.example:org',
    'mysupport@github.com', 'support@github.company.io',
    'noreply@github.com', 'see tester@example.com.', 'git@host.example:org/x',
    'Signed-off-by: dependabot[bot] <support@github.com>', '',
  ].join('\n'));
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  for (const n of [1, 2, 3, 4, 5]) assert.match(r.out, new RegExp(`a\\.txt:${n}: email address`));
  for (const n of [6, 7, 8, 9]) assert.ok(!new RegExp(`a\\.txt:${n}:`).test(r.out), `line ${n} is an allowed form: ${r.out}`);
});

test('content: a denylist entry matches whatever the case', () => {
  const dir = repo({ config: { content: { denylist_file: '../denylist.txt' } } });
  writeFileSync(path.join(dir, '..', 'denylist.txt'), 'bluebird\n');
  put(dir, 'a.txt', 'BlueBird ships\n');
  git(dir, 'add', '-A');
  const r = scan(dir, '--staged', '--only', 'content');
  assert.equal(r.code, 1);
  assert.match(r.out, /a\.txt:1: denylist entry \(line 1\)/);
});

test('messages: a commit message is read for private facts and denylist entries, never echoed', () => {
  const dir = repo({ config: { content: { presets: ['private-facts'], denylist_file: '../denylist.txt' } } });
  writeFileSync(path.join(dir, '..', 'denylist.txt'), 'bluebird\n');
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'a.txt', '1\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'ship the Bluebird import');
  put(dir, 'a.txt', '2\n');
  git(dir, 'commit', '-q', '-am', 'clean message\n\nCo-Authored-By: Claude <noreply@anthropic.com>');
  put(dir, 'a.txt', '3\n');
  git(dir, 'commit', '-q', '-am', 'write to someone@company.io');
  const r = scan(dir, `${base}..HEAD`, '--only', 'messages');
  assert.equal(r.code, 1);
  assert.equal(r.out.split('\n').filter((l) => /^\[gate-scan\] [0-9a-f]{12} message: /.test(l)).length, 2, r.out);
  assert.match(r.out, /message: denylist entry \(line 1\)/);
  assert.match(r.out, /message: email address/);
  assert.ok(!/bluebird|company\.io/i.test(r.out), 'the scan never prints what it found');
});

test('messages: a group naming a file that is gone stops with exit 2', () => {
  const dir = repo({ config: { message: { together: [{ group: 'g', paths: ['a.ts', 'gone.ts'] }] } }, files: { 'a.ts': '1\n' } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'a.ts', '2\n');
  git(dir, 'commit', '-q', '-am', 'x');
  assert.equal(scan(dir, `${base}..HEAD`, '--only', 'messages').code, 2);
});

test('scan: CI reads another checkout and another settings file', () => {
  const dir = repo();
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'x.txt', 'internal-codename\n');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'x');
  const rules = path.join(tempDir(), 'rules.json');
  writeFileSync(rules, JSON.stringify({ content: { rules: [{ name: 'codename', pattern: 'internal-codename' }] } }));
  const r = run('gate-scan', [`${base}...HEAD`, '--repo', dir, '--config', rules], { cwd: tempDir() });
  assert.equal(r.code, 1);
  assert.match(r.out, /x\.txt:1: codename/);
});
