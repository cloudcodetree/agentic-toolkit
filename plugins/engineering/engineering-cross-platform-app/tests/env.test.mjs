import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkEmbeddedConfig, configDigest, identity, pickEnvironment, staleReason, validateTable, writeStamp } from '../bin/lib/env.mjs';
import { environments, project, runBin, zip } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';

test('a sound table passes and names each environment', () => {
  assert.deepEqual(validateTable(environments()), []);
  const root = project({ [SETTINGS]: {}, 'config/environments.json': environments() });
  const result = runBin('xplat-env', ['table'], { cwd: root });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /beta\s+com\.example\.app\.beta/);
});

test('two environments sharing an id, a bad id or a missing prod fail', () => {
  const table = environments();
  table.environments.beta.appId = 'com.example.app';
  table.environments.dev.appId = 'com.example-app.dev';
  delete table.environments.prod;
  table.default = 'staging';
  const problems = validateTable(table).join('\n');
  assert.match(problems, /no "prod"/);
  assert.match(problems, /"default" is "staging"/);
  assert.match(problems, /no hyphens/);
  const shared = environments();
  shared.environments.beta.scheme = 'example';
  assert.match(validateTable(shared).join('\n'), /share the scheme "example"/);
});

test('the named environment wins, then the variable, then the fallback, and an unknown one stops', () => {
  const table = environments();
  assert.equal(pickEnvironment(table, { named: 'beta', fromEnv: 'prod' }), 'beta');
  assert.equal(pickEnvironment(table, { fromEnv: 'prod' }), 'prod');
  assert.equal(pickEnvironment(table, { fallback: 'prod' }), 'prod');
  assert.equal(pickEnvironment(table, {}), 'dev');
  assert.throws(() => pickEnvironment(table, { named: 'staging' }), /not an environment: dev, beta, prod/);
  const root = project({ [SETTINGS]: {}, 'config/environments.json': table });
  const picked = runBin('xplat-env', ['pick', '--default', 'prod'], { cwd: root, env: { APP_ENV: '' } });
  assert.equal(picked.stdout.trim(), 'prod');
  const named = runBin('xplat-env', ['pick', '--env', 'beta'], { cwd: root, env: { APP_ENV: 'prod' } });
  assert.equal(named.stdout.trim(), 'beta');
  assert.match(named.stderr, /--env beta wins over APP_ENV=prod/);
});

test('identity gives the desktop id and a file name with no spaces', () => {
  const id = identity(environments(), 'beta');
  assert.equal(id.desktopId, 'com.example.app.beta.desktop');
  assert.equal(id.file, 'Example-Beta');
});

test('an artifact whose embedded config is another environment fails', () => {
  const table = environments();
  const good = { android: { package: 'com.example.app' }, extra: { environment: 'prod' } };
  assert.deepEqual(checkEmbeddedConfig(good, table, 'prod'), []);
  const wrong = { android: { package: 'com.example.app.beta' }, extra: { environment: 'beta' } };
  assert.equal(checkEmbeddedConfig(wrong, table, 'prod').length, 2);
  assert.match(checkEmbeddedConfig({}, table, 'prod').join('\n'), /names no app id/);
  const root = project({
    [SETTINGS]: {},
    'config/environments.json': table,
    'good.apk': zip({ 'assets/app.config': JSON.stringify(good) }, { deflate: ['assets/app.config'] }),
    'wrong.apk': zip({ 'assets/app.config': JSON.stringify(wrong) }),
  });
  assert.equal(runBin('xplat-env', ['artifact', 'good.apk', '--env', 'prod'], { cwd: root }).status, 0);
  const failed = runBin('xplat-env', ['artifact', 'wrong.apk', '--env', 'prod'], { cwd: root });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /android\.package is com\.example\.app\.beta, not com\.example\.app/);
});

test('a generated project is stale until stamped, and again when an input or the environment changes', () => {
  const root = project({ [SETTINGS]: { generated: { 'native/android': ['app.json', 'assets/*.png'] } }, 'config/environments.json': environments(), 'app.json': '{"a":1}', 'assets/icon.png': 'one' });
  mkdirSync(join(root, 'native/android'), { recursive: true });
  const { digest, files } = configDigest(root, ['app.json', 'assets/*.png']);
  assert.deepEqual(files, ['app.json', 'assets/icon.png']);
  assert.equal(staleReason(join(root, 'native/android'), 'prod', digest), 'it carries no stamp');
  writeStamp(join(root, 'native/android'), 'prod', digest, root);
  assert.equal(staleReason(join(root, 'native/android'), 'prod', digest), '');
  assert.match(staleReason(join(root, 'native/android'), 'beta', digest), /generated for prod, not beta/);
  writeFileSync(join(root, 'assets/icon.png'), 'two');
  assert.notEqual(configDigest(root, ['app.json', 'assets/*.png']).digest, digest);
  const stale = runBin('xplat-env', ['stale', 'native/android', '--env', 'prod'], { cwd: root });
  assert.equal(stale.status, 0, 'exit 0 means generate again');
  assert.match(stale.stdout, /an input changed/);
  assert.equal(runBin('xplat-env', ['stamp', 'native/android', '--env', 'prod'], { cwd: root }).status, 0);
  assert.equal(runBin('xplat-env', ['stale', 'native/android', '--env', 'prod'], { cwd: root }).status, 1);
});

test('usage errors exit 2 with one tagged line', () => {
  const root = project({ [SETTINGS]: {}, 'config/environments.json': environments() });
  const result = runBin('xplat-env', ['nonsense'], { cwd: root });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /^\[env\] usage:/);
});
