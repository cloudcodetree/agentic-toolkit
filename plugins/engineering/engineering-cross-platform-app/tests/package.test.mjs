import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { machoArchs } from '../bin/lib/binary.mjs';
import { fillTemplate, linuxProblems, macProblems } from '../bin/lib/package.mjs';
import { parsePlistXml } from '../bin/lib/plist.mjs';
import { elf, environments, macho, plist, project, runBin } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
const FAKE_HOME = ['', 'home', 'builder'].join('/');

test('fill replaces every mark, refuses an unsafe value, and names a mark left empty', () => {
  assert.equal(fillTemplate('<title>@NAME@ @VERSION@</title>', { NAME: 'Example Beta', VERSION: '1.2.3' }), '<title>Example Beta 1.2.3</title>');
  assert.throws(() => fillTemplate('@NAME@', { NAME: 'A"; rm -rf ~' }), /NAME=.*cannot carry safely/);
  assert.throws(() => fillTemplate('@NAME@ @SCHEME@', { NAME: 'A' }), /no value for SCHEME/);
  assert.throws(() => fillTemplate('@VERSION@', { VERSION: 'latest' }), /VERSION/);
});

test('fill takes the identity from the environments table and never overwrites', () => {
  const root = project({ [SETTINGS]: {}, 'config/environments.json': environments(), 'in.txt': '@NAME@|@ID@|@SCHEME@|@FILE@|@VERSION@' });
  const out = runBin('xplat-package', ['fill', 'in.txt', '--env', 'beta', '--version', '2.0.0'], { cwd: root });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, 'Example Beta|com.example.app.beta.desktop|example-beta|Example-Beta|2.0.0');
  assert.equal(runBin('xplat-package', ['fill', 'in.txt', '--env', 'beta', '--version', '2.0.0', '--out', 'out.txt'], { cwd: root }).status, 0);
  const again = runBin('xplat-package', ['fill', 'in.txt', '--env', 'beta', '--version', '2.0.0', '--out', 'out.txt'], { cwd: root });
  assert.equal(again.status, 2);
  assert.match(again.stderr, /out\.txt exists/);
});

function linuxPackage(extra = {}) {
  const root = project({
    'pkg/install.sh': '#!/bin/sh\necho "MimeType=x-scheme-handler/example;"\n',
    'pkg/uninstall.sh': '#!/bin/sh\n',
    'pkg/app/Example': elf({ sections: ['.text'] }),
    ...extra,
  });
  chmodSync(join(root, 'pkg/install.sh'), 0o755);
  chmodSync(join(root, 'pkg/uninstall.sh'), 0o755);
  return join(root, 'pkg');
}

test('linux: a stripped package with both scripts and the scheme passes', () => {
  assert.deepEqual(linuxProblems(linuxPackage(), { scheme: 'example', home: FAKE_HOME }), []);
});

test('linux: debug sections, a home path, an unfilled mark, a missing script, the size cap and the scheme fail', () => {
  const dir = linuxPackage({
    'pkg/app/Example': elf({ sections: ['.text', '.debug_info'], extra: `${FAKE_HOME}/src/main.c` }),
    'pkg/install.sh': '#!/bin/sh\necho @NAME@\n',
  });
  chmodSync(join(dir, 'uninstall.sh'), 0o644);
  const problems = linuxProblems(dir, { scheme: 'example', maxMiB: 0.000001, home: FAKE_HOME }).join('\n');
  assert.match(problems, /keeps debug sections \(\.debug_info\)/);
  assert.match(problems, /names the builder's home folder/);
  assert.match(problems, /install\.sh has an unfilled @MARK@/);
  assert.match(problems, /uninstall\.sh is not executable/);
  assert.match(problems, /MiB, over the .* MiB cap/);
  assert.match(problems, /nothing registers x-scheme-handler\/example/);
});

test('the plist reader handles dicts, arrays, booleans, numbers and entities', () => {
  const value = parsePlistXml(plist('<dict><key>A</key><string>x &amp; y</string><key>B</key><true/><key>C</key><array><integer>3</integer><dict/></array><key>D</key><false/></dict>'));
  assert.deepEqual(value, { A: 'x & y', B: true, C: [3, {}], D: false });
  assert.throws(() => parsePlistXml('<dict></dict>'), /not an XML plist/);
});

test('the Mach-O reader lists thin and fat architectures', () => {
  assert.deepEqual(machoArchs(macho(['arm64'])), ['arm64']);
  assert.deepEqual(machoArchs(macho(['x86_64', 'arm64'])), ['arm64', 'x86_64']);
  assert.throws(() => machoArchs(Buffer.from('not a binary')), /not a Mach-O/);
});

function app({ version = '1.2.3', archs = ['arm64', 'x86_64'], tail = '', info = '', web = '<html></html>', store = false } = {}) {
  const root = project({
    'Example.app/Contents/Info.plist': plist(`<dict><key>CFBundleExecutable</key><string>Example</string><key>CFBundleShortVersionString</key><string>${version}</string>${info}</dict>`),
    'Example.app/Contents/MacOS/Example': macho(archs, tail),
    'Example.app/Contents/Resources/web/index.html': web,
    ...(store ? { 'Example.app/Contents/embedded.provisionprofile': 'profile' } : {}),
    'rights.plist': plist('<dict><key>com.apple.security.app-sandbox</key><true/><key>com.apple.security.network.client</key><true/></dict>'),
    'loose.plist': plist('<dict><key>com.apple.security.network.client</key><true/><key>com.apple.security.network.server</key><true/></dict>'),
  });
  return root;
}

test('mac: a universal bundle at the right version with its pages passes', () => {
  const root = app();
  const { problems } = macProblems(join(root, 'Example.app'), { version: '1.2.3', archs: ['x86_64', 'arm64'], require: ['Contents/Resources/web/index.html'], home: FAKE_HOME });
  assert.deepEqual(problems, []);
});

test('mac: a stale version, one architecture, empty pages and a home path fail', () => {
  const root = app({ version: '1.2.2', archs: ['arm64'], tail: `${FAKE_HOME}/src/app.mm`, web: '' });
  const problems = macProblems(join(root, 'Example.app'), { version: '1.2.3', archs: ['arm64', 'x86_64'], require: ['Contents/Resources/web/index.html'], home: FAKE_HOME }).problems.join('\n');
  assert.match(problems, /is 1\.2\.2, not 1\.2\.3: a stale build/);
  assert.match(problems, /holds arm64, not arm64 x86_64/);
  assert.match(problems, /index\.html is missing or empty/);
  assert.match(problems, /names the builder's home folder/);
});

test('mac --store: the sandbox, the export answer, the profile, one executable, readable files and the reviewed rights', () => {
  const good = app({ store: true, info: '<key>ITSAppUsesNonExemptEncryption</key><false/>' });
  const pass = macProblems(join(good, 'Example.app'), { store: true, entitlements: join(good, 'rights.plist'), allowEntitlements: ['com.apple.security.app-sandbox', 'com.apple.security.network.client'], home: FAKE_HOME });
  assert.deepEqual(pass.problems, []);
  const bad = app();
  writeFileSync(join(bad, 'Example.app/Contents/MacOS/helper'), 'x');
  mkdirSync(join(bad, 'Example.app/Contents/Resources/private'), { recursive: true });
  writeFileSync(join(bad, 'Example.app/Contents/Resources/private/secret.txt'), 'x');
  chmodSync(join(bad, 'Example.app/Contents/Resources/private/secret.txt'), 0o600);
  const problems = macProblems(join(bad, 'Example.app'), { store: true, entitlements: join(bad, 'loose.plist'), allowEntitlements: ['com.apple.security.app-sandbox', 'com.apple.security.network.client'], home: FAKE_HOME }).problems.join('\n');
  assert.match(problems, /Contents\/MacOS holds 2 files/);
  assert.match(problems, /secret\.txt is not readable by everyone/);
  assert.match(problems, /no ITSAppUsesNonExemptEncryption/);
  assert.match(problems, /no Contents\/embedded\.provisionprofile/);
  assert.match(problems, /do not turn on com\.apple\.security\.app-sandbox/);
  assert.match(problems, /beyond the reviewed list: com\.apple\.security\.network\.server/);
});

test('mac: the command reports and exits 1 on a problem', () => {
  const root = app({ version: '0.9.0' });
  const result = runBin('xplat-package', ['mac', 'Example.app', '--version', '1.0.0', '--home', FAKE_HOME], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /a stale build/);
  assert.ok(readFileSync(join(root, 'Example.app/Contents/Info.plist'), 'utf8').includes('0.9.0'));
});
