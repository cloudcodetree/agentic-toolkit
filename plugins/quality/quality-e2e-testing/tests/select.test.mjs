import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedFiles, globPattern, select, staleCovers } from '../bin/lib/select.mjs';
import { runBin, tempDir, writeTree } from './helpers.mjs';

test('globPattern: * stays in a folder, ** crosses folders, the rest is literal', () => {
  assert.ok(globPattern('src/*.ts').test('src/app.ts'));
  assert.ok(!globPattern('src/*.ts').test('src/ui/app.ts'));
  assert.ok(globPattern('src/**/*.ts').test('src/app.ts'));
  assert.ok(globPattern('src/**/*.ts').test('src/ui/deep/app.ts'));
  assert.ok(globPattern('src/**').test('src/ui/app.tsx'));
  assert.ok(!globPattern('src/**').test('lib/src/app.ts'));
  assert.ok(globPattern('a+b(1).ts').test('a+b(1).ts'));
  assert.ok(!globPattern('app.ts').test('appXts'));
});

const scenarios = [
  { id: 'notes', file: 'e2e/scenarios/notes.json', covers: ['src/notes/**'] },
  { id: 'about', file: 'e2e/scenarios/about.json', covers: ['src/about.ts'] },
];

test('select: E2E_ALL takes all, E2E_ONLY takes the named', () => {
  assert.deepEqual(select(scenarios, { env: { E2E_ALL: '1' } }).picked, ['notes', 'about']);
  const only = select(scenarios, { env: { E2E_ONLY: 'about, judge-canary' } });
  assert.deepEqual(only.picked, ['about']);
  assert.match(only.why, /named in E2E_ONLY: about, judge-canary/);
});

test('select: a changed covered file or a changed scenario file picks the scenario', () => {
  const picked = select(scenarios, { env: {}, changed: ['src/notes/list.ts', 'e2e/scenarios/about.json', 'src/theme.ts', 'README.md'], sourceGlobs: ['src/**'] });
  assert.deepEqual(picked.picked, ['notes', 'about']);
  assert.deepEqual(picked.uncovered, ['src/theme.ts']);
  const none = select(scenarios, { env: {}, changed: ['README.md'], baseRef: 'origin/trunk' });
  assert.deepEqual(none.picked, []);
  assert.match(none.why, /nothing to run: no scenario covers what changed since origin\/trunk/);
});

test('changedFiles: committed, uncommitted and untracked, once each', () => {
  const answers = {
    'merge-base origin/main HEAD': 'abc\n',
    'diff --name-only abc HEAD': 'src/a.ts\nsrc/b.ts\n',
    'diff --name-only HEAD': 'src/b.ts\n',
    'ls-files --others --exclude-standard': 'e2e/scenarios/new.json\n',
  };
  const git = args => answers[args.join(' ')];
  assert.deepEqual(changedFiles({ git }), ['src/a.ts', 'src/b.ts', 'e2e/scenarios/new.json']);
  assert.throws(() => changedFiles({ git: () => { throw new Error('no ref'); }, baseRef: 'origin/dev' }), /no origin\/dev here.*E2E_ONLY/);
});

test('staleCovers: no covers, or a glob that matches nothing', () => {
  assert.deepEqual(staleCovers([{ id: 'a', covers: ['src/gone/*.ts', 'src/notes/*.ts'] }, { id: 'b' }], ['src/notes/list.ts']),
    ['a: src/gone/*.ts matches no tracked file', 'b: no covers']);
  assert.deepEqual(staleCovers(scenarios, ['src/notes/x.ts', 'src/about.ts']), []);
});

test('e2e-select lists the selection and refuses a bad scenario file by name', () => {
  const root = writeTree(tempDir(), {
    'package.json': '{}',
    'e2e/scenarios/home.json': { id: 'home', title: 'Home', sizes: ['phone'], steps: [{ check: 'The first screen loads whole' }] },
  });
  const all = runBin('e2e-select', [], { cwd: root, env: { E2E_ALL: '1' } });
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /every scenario \(E2E_ALL=1\)\n {2}home/);
  writeTree(root, { 'e2e/scenarios/bad.json': { id: 'bad', title: 'Bad', sizes: ['watch'], steps: [] } });
  const bad = runBin('e2e-select', [], { cwd: root, env: { E2E_ALL: '1' } });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /e2e\/scenarios\/bad.json: sizes must be among/);
});
