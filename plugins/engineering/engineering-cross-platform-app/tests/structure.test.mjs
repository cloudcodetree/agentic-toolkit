import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings } from '../bin/lib/config.mjs';
import { boundaryProblems, exportsOf, importsOf, layoutProblems, twinProblems } from '../bin/lib/structure.mjs';
import { environments, project, runBin } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
const HOST = 'export async function readText(key: string) { return null; }\nexport const name = "x";\n';

function workspace(extra = {}) {
  return project({
    [SETTINGS]: { apps: ['apps/phone', 'apps/web'], libs: ['libs/core', 'libs/ui'], i18n: { locales: 'libs/i18n/locales', roots: [] } },
    'package.json': { name: 'w', private: true, workspaces: ['apps/*', 'libs/*'] },
    'apps/phone/package.json': { name: 'phone' },
    'apps/phone/host/storage.ts': HOST,
    'apps/web/package.json': { name: 'web' },
    'apps/web/host/storage.ts': HOST,
    'libs/core/package.json': { name: 'core' },
    'libs/core/src/index.ts': 'export const one = 1;\n',
    'libs/ui/package.json': { name: 'ui' },
    'libs/ui/src/index.ts': "import { one } from '@shared/core';\nexport const two = one + 1;\n",
    'libs/i18n/locales/en/ui.json': {},
    'config/environments.json': environments(),
    ...extra,
  });
}

test('import specifiers are found in every form', () => {
  const text = "import a from 'a';\nimport { b } from \"b\";\nimport type { C } from 'c';\nexport * from 'd';\nconst e = await import('e');\nconst f = require('f');\nimport 'g';\n";
  assert.deepEqual(importsOf(text).map((i) => i.spec), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
});

test('exports are read from declarations, lists, defaults and re-exports', () => {
  const text = 'export const a = 1;\nexport async function b() {}\nexport default class X {}\nexport interface C {}\nexport type D = string;\nexport enum E { A }\nconst f = 1, g = 2;\nexport { f, g as h };\nexport * as ns from "./n";\n';
  assert.deepEqual(exportsOf(text), ['C', 'D', 'E', 'a', 'b', 'default', 'f', 'h', 'ns']);
});

test('a clean workspace passes every part', () => {
  const root = workspace();
  const settings = loadSettings(root);
  assert.deepEqual(layoutProblems(root, settings), []);
  assert.deepEqual(boundaryProblems(root, settings), []);
  assert.deepEqual(twinProblems(root, settings), []);
  const result = runBin('xplat-structure', [], { cwd: root });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /twins: PASS/);
});

test('layout: a library outside the workspaces, a missing package.json or host folder, a bad table fail', () => {
  const root = workspace({ 'package.json': { name: 'w', workspaces: ['apps/*'] } });
  const table = environments();
  delete table.environments.prod;
  project({ 'config/environments.json': table, 'apps/extra/package.json': { name: 'x' } }, root);
  const settings = { ...loadSettings(root), apps: ['apps/phone', 'apps/web', 'apps/extra'], libs: ['libs/core', 'libs/ui', 'libs/none'] };
  const problems = layoutProblems(root, settings).join('\n');
  assert.match(problems, /libs\/core is not in the root package\.json workspaces/);
  assert.match(problems, /libs\/none does not exist/);
  assert.match(problems, /apps\/extra has no host\/ folder/);
  assert.match(problems, /no "prod" environment/);
});

test('boundaries: shared code reaching into an app, a platform import in the UI, a platform check fail', () => {
  const root = workspace({
    'libs/ui/src/screen.ts': "import { readText } from '../../../apps/web/host/storage';\nimport { x } from '@platform/storage';\nconst wide = Platform.OS === 'web';\n",
    'libs/ui/src/allowed.ts': "const ok = Platform.OS; // xplat-ignore: a measured exception\n",
    'libs/core/src/bad.ts': "import React from 'react';\n",
  });
  const problems = boundaryProblems(root, loadSettings(root)).join('\n');
  assert.match(problems, /libs\/ui\/src\/screen\.ts:1  reaches apps\/web\/host\/storage/);
  assert.match(problems, /libs\/ui\/src\/screen\.ts:2  imports @platform\/storage/);
  assert.match(problems, /libs\/ui\/src\/screen\.ts:3  uses Platform\.OS/);
  assert.match(problems, /libs\/core\/src\/bad\.ts:1  imports react/);
  assert.doesNotMatch(problems, /allowed\.ts/);
  const result = runBin('xplat-structure', ['boundaries'], { cwd: root });
  assert.equal(result.status, 1);
});

test('twins: a missing host file, a lonely one and a missing export fail', () => {
  const root = workspace({
    'apps/web/host/storage.ts': 'export async function readText(key: string) { return null; }\n',
    'apps/web/host/clipboard.ts': 'export const copy = () => {};\n',
    'apps/phone/host/haptics.ts': 'export const buzz = () => {};\n',
  });
  const problems = twinProblems(root, loadSettings(root)).join('\n');
  assert.match(problems, /apps\/web\/host: no haptics/);
  assert.match(problems, /apps\/web\/host: clipboard has no twin/);
  assert.match(problems, /apps\/web\/host\/storage: lacks name/);
});
