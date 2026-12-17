import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fillTemplate } from '../bin/lib/package.mjs';
import { copyTemplate, targetName, TEMPLATE } from '../skills/set-up-cross-platform-app/scripts/copy-template.mjs';
import { project, runBin, scratch } from './helpers.mjs';

const require = createRequire(import.meta.url);
const settings = require(join(TEMPLATE, 'config/public-settings.cjs'));
const alias = require(join(TEMPLATE, 'config/platform-alias.cjs'));
const COPY = join(TEMPLATE, '..', '..', 'skills/set-up-cross-platform-app/scripts/copy-template.mjs');

test('dot- folders become dot folders', () => {
  assert.equal(targetName('dot-claude/settings.json'), '.claude/settings.json');
  assert.equal(targetName('dot-gitignore'), '.gitignore');
  assert.equal(targetName('apps/web/host/storage.ts'), 'apps/web/host/storage.ts');
});

test('the copy writes into an empty folder, a dry run writes nothing, and nothing is overwritten', () => {
  const dry = scratch();
  const plan = copyTemplate(dry, { dryRun: true });
  assert.ok(plan.length > 30);
  assert.ok(!existsSync(join(dry, 'package.json')));
  const dest = project({ 'package.json': '{"name":"mine"}\n' });
  const result = spawnSync(process.execPath, [COPY, dest], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /exists package\.json/);
  assert.equal(readFileSync(join(dest, 'package.json'), 'utf8'), '{"name":"mine"}\n');
  assert.ok(existsSync(join(dest, '.claude/engineering-cross-platform-app.json')));
  assert.ok(existsSync(join(dest, '.gitignore')));
  const beside = copyTemplate(dest, { beside: true });
  assert.ok(beside.some((p) => p.action === 'beside' && p.path === 'package.json.template'));
  assert.ok(existsSync(join(dest, 'package.json.template')));
});

test('copies keep the template file modes, beside files included, and an existing beside file is kept', () => {
  const dest = scratch();
  const script = 'packaging/linux/install.sh.in';
  const mode = (file) => statSync(join(dest, file)).mode & 0o777;
  copyTemplate(dest);
  assert.equal(mode(script) & 0o111, 0o111 & ~process.umask(), 'the install script stays executable');
  assert.equal(mode('package.json') & 0o111, 0, 'a plain file stays plain');
  copyTemplate(dest, { beside: true });
  assert.equal(mode(`${script}.template`) & 0o111, 0o111 & ~process.umask());
  writeFileSync(join(dest, `${script}.template`), 'my merge notes\n');
  const again = copyTemplate(dest, { beside: true });
  assert.deepEqual(again.find((p) => p.path.startsWith(`${script}.template`)), { action: 'exists', path: `${script}.template` });
  assert.equal(readFileSync(join(dest, `${script}.template`), 'utf8'), 'my merge notes\n');
});

test('the copied skeleton passes its own structure, environment and translation checks', () => {
  const dest = scratch();
  copyTemplate(dest);
  for (const args of [['xplat-structure'], ['xplat-env', 'table'], ['xplat-i18n', 'extract', '--check'], ['xplat-i18n', 'check', '--complete'], ['xplat-i18n', 'literals', '--strict']]) {
    const result = runBin(args[0], args.slice(1), { cwd: dest });
    assert.equal(result.status, 0, `${args.join(' ')}\n${result.stdout}${result.stderr}`);
  }
  const allow = runBin('xplat-android-check', ['permissions', 'm.xml'], { cwd: project({ 'm.xml': '<manifest><uses-permission android:name="android.permission.INTERNET"/></manifest>' }, dest) });
  assert.equal(allow.status, 0, allow.stderr);
});

test('a boundary broken in the copied skeleton is caught', () => {
  const dest = scratch();
  copyTemplate(dest);
  writeFileSync(join(dest, 'libs/ui/src/leak.ts'), "import { readText } from '@platform/storage';\nexport const x = readText;\n");
  const result = runBin('xplat-structure', ['boundaries'], { cwd: dest });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /libs\/ui\/src\/leak\.ts:1  imports @platform\/storage/);
});

test('public settings: only allowed names, each by shape; a secret never passes', () => {
  const text = ['PUBLIC_API_URL=https://api.example.com', 'PUBLIC_API_URL_PROD=https://api.prod.example.com', 'PRIVATE_THING=hidden', 'PUBLIC_SIGN_IN_CLIENT_ID='].join('\n');
  const read = settings.readPublicSettings(text, { environments: ['prod', 'beta'] });
  assert.deepEqual(read, { PUBLIC_API_URL: 'https://api.example.com', PUBLIC_API_URL_PROD: 'https://api.prod.example.com' });
  assert.deepEqual(settings.settingFor(read, 'PUBLIC_API_URL', 'prod'), { value: 'https://api.prod.example.com', from: 'PUBLIC_API_URL_PROD' });
  assert.deepEqual(settings.settingFor(read, 'PUBLIC_API_URL', 'beta'), { value: 'https://api.example.com', from: 'PUBLIC_API_URL' });
  const secretValue = ['sk', 'live', 'abcdefghij'].join('_');
  assert.throws(() => settings.readPublicSettings(`PUBLIC_SIGN_IN_CLIENT_ID=${secretValue}`), (error) => /PUBLIC_SIGN_IN_CLIENT_ID/.test(error.message) && !error.message.includes(secretValue));
  assert.throws(() => settings.readPublicSettings('PUBLIC_API_URL=http://plain.example.com'), /not a public value/);
  const claims = (role) => Buffer.from(JSON.stringify({ role })).toString('base64url');
  assert.equal(settings.looksSecret(['eyJhbGciOiJIUzI1NiJ9', claims('anon'), 'sig'].join('.')), false);
  assert.equal(settings.looksSecret(['eyJhbGciOiJIUzI1NiJ9', claims('service_role'), 'sig'].join('.')), true);
  assert.throws(() => settings.refuseSecrets({ apiKey: secretValue }), /apiKey shaped like a secret/);
});

test('platform alias: the app host file, an error for a missing one, and pass-through for others', () => {
  const root = project({ 'host/storage.ts': 'export {}', 'host/view.tsx': 'export {}' });
  const host = join(root, 'host');
  assert.equal(alias.resolvePlatform('@platform/storage', host), join(host, 'storage.ts'));
  assert.equal(alias.resolvePlatform('@platform/view', host), join(host, 'view.tsx'));
  assert.equal(alias.resolvePlatform('react', host), null);
  assert.throws(() => alias.resolvePlatform('@platform/camera', host), /no camera\.ts in .*every host file exists in every app/);
  const config = alias.applyMetroWorkspace({ resolver: {} }, { projectRoot: join(root, 'app'), workspaceRoot: root, hostDir: host });
  assert.deepEqual(config.watchFolders, [root]);
  assert.equal(config.resolver.disableHierarchicalLookup, true);
  assert.deepEqual(config.resolver.resolveRequest({}, '@platform/storage', 'ios'), { type: 'sourceFile', filePath: join(host, 'storage.ts') });
  const passed = config.resolver.resolveRequest({ resolveRequest: (_c, name) => `default:${name}` }, 'react', 'ios');
  assert.equal(passed, 'default:react');
});

test('linux install and uninstall scripts work in a scratch home and leave saved data', { skip: process.platform === 'win32' && 'needs a POSIX shell' }, () => {
  const values = { NAME: 'Example Beta', ID: 'com.example.app.beta.desktop', SCHEME: 'example-beta', FILE: 'Example-Beta', VERSION: '1.0.0' };
  const pkg = scratch();
  for (const name of ['install.sh', 'uninstall.sh']) {
    writeFileSync(join(pkg, name), fillTemplate(readFileSync(join(TEMPLATE, `packaging/linux/${name}.in`), 'utf8'), values));
    chmodSync(join(pkg, name), 0o755);
  }
  mkdirSync(join(pkg, 'app'));
  writeFileSync(join(pkg, 'app/Example-Beta'), '#!/bin/sh\n');
  chmodSync(join(pkg, 'app/Example-Beta'), 0o755);
  const home = scratch();
  mkdirSync(join(home, '.config/Example Beta'), { recursive: true });
  writeFileSync(join(home, '.config/Example Beta/save.json'), '{}');
  const env = { ...process.env, HOME: home, XDG_DATA_HOME: join(home, '.local/share'), PATH: '/usr/bin:/bin' };
  const install = spawnSync(join(pkg, 'install.sh'), { env, encoding: 'utf8' });
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(home, '.local/opt/Example-Beta/Example-Beta')));
  const entry = readFileSync(join(home, '.local/share/applications/com.example.app.beta.desktop.desktop'), 'utf8');
  assert.match(entry, /MimeType=x-scheme-handler\/example-beta;/);
  assert.match(entry, /Exec=".*\/\.local\/opt\/Example-Beta\/Example-Beta" %u/);
  const remove = spawnSync(join(pkg, 'uninstall.sh'), { env, encoding: 'utf8' });
  assert.equal(remove.status, 0, remove.stderr);
  assert.ok(!existsSync(join(home, '.local/opt/Example-Beta')));
  assert.ok(!existsSync(join(home, '.local/share/applications/com.example.app.beta.desktop.desktop')));
  assert.ok(existsSync(join(home, '.config/Example Beta/save.json')), 'saved data stays');
});

test('the Windows installer script fills with no mark left and stays per user', () => {
  const text = fillTemplate(readFileSync(join(TEMPLATE, 'packaging/windows/installer.nsi'), 'utf8'), { NAME: 'Example', ID: 'com.example.app.desktop', SCHEME: 'example', FILE: 'Example', VERSION: '1.0.0' });
  assert.doesNotMatch(text, /@[A-Z]+@/);
  assert.match(text, /RequestExecutionLevel user/);
  assert.match(text, /SetCompressor \/SOLID zlib/);
  assert.doesNotMatch(text, /\bHKLM\b(?!.*WOW6432Node)/);
});

const stripsTypes = spawnSync(process.execPath, ['--input-type=module-typescript', '-e', 'const a: number = 1;'], { encoding: 'utf8' }).status === 0;

test('the translation runtime answers keys, fills values once, picks plural forms and prefers overrides', { skip: !stripsTypes && 'this Node cannot run TypeScript directly' }, async () => {
  const i18n = await import(join(TEMPLATE, 'libs/i18n/src/t.ts'));
  assert.equal(i18n.t('Agree and continue'), 'Agree and continue');
  assert.equal(i18n.t('Playing {{title}}', { title: 'a {{title}} b' }), 'Playing a {{title}} b');
  assert.equal(i18n.tn(1, '{{count}} note', '{{count}} notes'), '1 note');
  i18n.registerDictionary('pl', { '{{count}} notes': { one: '{{count}} notatka', few: '{{count}} notatki', many: '{{count}} notatek', other: '{{count}} notatki' } });
  i18n.registerOverrides('pl', { 'Agree and continue': 'Zgadzam się' });
  i18n.setLanguage('pl');
  assert.equal(i18n.tn(2, '{{count}} note', '{{count}} notes'), '2 notatki');
  assert.equal(i18n.tn(5, '{{count}} note', '{{count}} notes'), '5 notatek');
  assert.equal(i18n.t('Agree and continue'), 'Zgadzam się');
  assert.equal(i18n.t('Not translated yet'), 'Not translated yet');
  i18n.setLanguage('en');
});
