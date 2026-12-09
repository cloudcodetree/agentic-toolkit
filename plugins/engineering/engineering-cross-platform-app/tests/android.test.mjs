import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignmentProblems, collectLibs, parseAllow, permissionProblems, requestedPermissions } from '../bin/lib/android.mjs';
import { readElf } from '../bin/lib/binary.mjs';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { elf, environments, project, runBin, scratch, zip } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
const PAGE = 16384;

test('the ELF reader finds LOAD alignments and section names', () => {
  const info = readElf(elf({ aligns: [0x4000, 0x10000], sections: ['.text', '.debug_info'] }));
  assert.equal(info.bits, 64);
  assert.deepEqual(info.loadAligns, [0x4000, 0x10000]);
  assert.ok(info.sections.includes('.debug_info'));
  assert.equal(readElf(elf({ bits: 32, aligns: [0x1000] })).bits, 32);
  assert.throws(() => readElf(Buffer.alloc(64)), /not an ELF/);
});

test('16 KB: aligned 64-bit libraries pass, 4 KB ones fail, 32-bit ones are noted', () => {
  const libs = [
    { name: 'lib/arm64-v8a/libgood.so', bytes: elf({ aligns: [0x4000, 0x4000] }) },
    { name: 'lib/arm64-v8a/libwide.so', bytes: elf({ aligns: [0x10000] }) },
    { name: 'lib/arm64-v8a/libold.so', bytes: elf({ aligns: [0x4000, 0x1000] }) },
    { name: 'lib/armeabi-v7a/libarm.so', bytes: elf({ bits: 32, aligns: [0x1000] }) },
  ];
  const { problems, notes, checked } = alignmentProblems(libs, PAGE);
  assert.equal(checked, 3);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /libold\.so: LOAD alignment 0x4000 0x1000, needs 0x4000/);
  assert.match(notes[0], /32-bit/);
});

test('16 KB: an uncompressed library off a 16 KB boundary in the APK fails; a compressed one is not held to it', () => {
  const lib = elf();
  const aligned = collectLibs(writeApk({ 'lib/arm64-v8a/libx.so': lib }, PAGE));
  assert.deepEqual(alignmentProblems(aligned, PAGE).problems, []);
  const loose = collectLibs(writeApk({ 'AndroidManifest.xml': 'x', 'lib/arm64-v8a/libx.so': lib }, 4));
  assert.match(alignmentProblems(loose, PAGE).problems.join('\n'), /not on a 16384-byte boundary/);
  const packed = collectLibs(writeApk({ 'lib/arm64-v8a/libx.so': lib }, 4, ['lib/arm64-v8a/libx.so']));
  assert.deepEqual(alignmentProblems(packed, PAGE).problems, []);
});

function writeApk(files, align, deflate = []) {
  const root = project({ 'app.apk': zip(files, { align, deflate }) });
  return `${root}/app.apk`;
}

test('16 KB: the command passes an aligned APK and fails a 4 KB one', () => {
  const root = project({
    [SETTINGS]: {},
    'good.apk': zip({ 'lib/arm64-v8a/liba.so': elf() }, { align: PAGE }),
    'bad.apk': zip({ 'lib/arm64-v8a/liba.so': elf({ aligns: [0x1000] }) }, { align: PAGE }),
    'none.apk': zip({ 'classes.dex': 'dex' }),
  });
  const good = runBin('xplat-android-check', ['align', 'good.apk'], { cwd: root });
  assert.equal(good.status, 0, good.stderr);
  const bad = runBin('xplat-android-check', ['align', 'bad.apk'], { cwd: root });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /FAIL/);
  assert.match(runBin('xplat-android-check', ['align', 'none.apk'], { cwd: root }).stdout, /no 64-bit native libraries/);
});

const ALLOW = `# comment
android.permission.INTERNET
android.permission.CAMERA page
android.permission.BLUETOOTH maxSdk=30
android.permission.BLUETOOTH_SCAN flags=neverForLocation page
*.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
`;

const MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.example.app">
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.CAMERA" />
  <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30"/>
  <uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation"/>
  <uses-permission android:name="com.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"/>
</manifest>`;

test('permissions: the allowlist parser reads ceilings, flags, page marks and prefixes', () => {
  const allow = parseAllow(ALLOW);
  assert.equal(allow.length, 5);
  assert.deepEqual(allow[2], { name: 'android.permission.BLUETOOTH', maxSdk: '30', flags: null, page: false });
  assert.throws(() => parseAllow('android.permission.X sometimes'), /unknown "sometimes"/);
});

test('permissions: a merged manifest and an aapt2 dump read the same', () => {
  const dump = [
    "package: com.example.app",
    "uses-permission: name='android.permission.INTERNET'",
    "uses-permission: name='android.permission.BLUETOOTH' maxSdkVersion='30'",
    "uses-permission: name='android.permission.BLUETOOTH_SCAN' usesPermissionFlags='neverForLocation'",
  ].join('\n');
  assert.deepEqual(requestedPermissions(dump), requestedPermissions(MANIFEST).filter((p) => !/CAMERA|DYNAMIC/.test(p.name)));
});

test('permissions: an unlisted permission, a lifted ceiling or a lost flag fails', () => {
  const allow = parseAllow(ALLOW);
  assert.deepEqual(permissionProblems(requestedPermissions(MANIFEST), allow), []);
  const worse = MANIFEST
    .replace('android:maxSdkVersion="30"', '')
    .replace(' android:usesPermissionFlags="neverForLocation"', '')
    .replace('</manifest>', '<uses-permission android:name="android.permission.READ_CONTACTS"/></manifest>');
  const problems = permissionProblems(requestedPermissions(worse), allow).join('\n');
  assert.match(problems, /READ_CONTACTS is not on the allowlist/);
  assert.match(problems, /BLUETOOTH has maxSdkVersion none; the list says 30/);
  assert.match(problems, /BLUETOOTH_SCAN has flags none; the list says neverForLocation/);
});

test('permissions: a page permission the privacy page does not name fails', () => {
  const allow = parseAllow(ALLOW);
  const page = 'We use the CAMERA to scan codes.';
  assert.match(permissionProblems(requestedPermissions(MANIFEST), allow, page).join('\n'), /BLUETOOTH_SCAN is marked page/);
  assert.deepEqual(permissionProblems(requestedPermissions(MANIFEST), allow, `${page} Bluetooth: BLUETOOTH_SCAN finds pedals.`), []);
});

test('permissions: the command reads the settings file allowlist and names the fix', () => {
  const root = project({
    [SETTINGS]: { android: { permissionsAllow: 'perm.allow' } },
    'perm.allow': ALLOW,
    'AndroidManifest.xml': MANIFEST,
    'extra.xml': MANIFEST.replace('</manifest>', '<uses-permission android:name="android.permission.RECORD_AUDIO"/></manifest>'),
  });
  const good = runBin('xplat-android-check', ['permissions', 'AndroidManifest.xml'], { cwd: root });
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /5 requested/);
  const bad = runBin('xplat-android-check', ['permissions', 'extra.xml'], { cwd: root });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /RECORD_AUDIO is not on the allowlist/);
  assert.match(bad.stderr, /blockedPermissions/);
});

test('permissions: text that holds no manifest is refused; an empty manifest that was read passes', () => {
  assert.throws(() => requestedPermissions(''), /no manifest/);
  assert.throws(() => requestedPermissions(zip({ 'base/manifest/AndroidManifest.xml': 'x' }).toString('utf8')), /no manifest/);
  assert.throws(() => requestedPermissions('<manifestation/>'), /no manifest/);
  assert.deepEqual(requestedPermissions('<?xml version="1.0"?>\n<manifest package="com.example.app">\n</manifest>'), []);
  assert.deepEqual(requestedPermissions('package: com.example.app\n'), []);
});

const posix = process.platform !== 'win32';
// The first bytes of a compiled (binary XML) AndroidManifest.xml: RES_XML_TYPE, header size 8.
const BINARY_MANIFEST = Buffer.concat([Buffer.from([0x03, 0x00, 0x08, 0x00, 0x40, 0x00, 0x00, 0x00]), Buffer.alloc(56)]);

/** A folder holding one executable shell script `name` that prints `output`. */
function fakeTool(dir, name, output) {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\ncat <<'EOF'\n${output}\nEOF\n`);
  chmodSync(path, 0o755);
  return dir;
}

test('permissions: an App Bundle or a binary manifest never passes unread', { skip: !posix && 'needs a POSIX shell for the fake tools' }, () => {
  const root = project({
    [SETTINGS]: { android: { permissionsAllow: 'perm.allow' } },
    'perm.allow': ALLOW,
    'app.aab': zip({ 'base/manifest/AndroidManifest.xml': BINARY_MANIFEST }),
    'AndroidManifest.xml': BINARY_MANIFEST,
    'empty-sdk/build-tools/.keep': '',
  });
  const noTools = { PATH: join(root, 'empty-sdk'), ANDROID_HOME: join(root, 'empty-sdk'), ANDROID_SDK_ROOT: '' };
  const aab = runBin('xplat-android-check', ['permissions', 'app.aab'], { cwd: root, env: noTools });
  assert.equal(aab.status, 2, aab.stdout + aab.stderr);
  assert.doesNotMatch(aab.stdout, /PASS/);
  assert.match(aab.stderr, /install bundletool/);
  const binary = runBin('xplat-android-check', ['permissions', 'AndroidManifest.xml'], { cwd: root, env: noTools });
  assert.equal(binary.status, 2, binary.stdout + binary.stderr);
  assert.doesNotMatch(binary.stdout, /PASS/);
  assert.match(binary.stderr, /aapt2/);

  const tools = scratch();
  fakeTool(tools, 'bundletool', MANIFEST);
  mkdirSync(join(tools, 'sdk/build-tools/35.0.0'), { recursive: true });
  fakeTool(join(tools, 'sdk/build-tools/35.0.0'), 'aapt2', "package: com.example.app\nuses-permission: name='android.permission.INTERNET'");
  const withTools = { PATH: `${tools}:/bin:/usr/bin`, ANDROID_HOME: join(tools, 'sdk') };
  const readAab = runBin('xplat-android-check', ['permissions', 'app.aab'], { cwd: root, env: withTools });
  assert.equal(readAab.status, 0, readAab.stderr);
  assert.match(readAab.stdout, /PASS: 5 requested/);
  const readBinary = runBin('xplat-android-check', ['permissions', 'AndroidManifest.xml'], { cwd: root, env: withTools });
  assert.equal(readBinary.status, 0, readBinary.stderr);
  assert.match(readBinary.stdout, /PASS: 1 requested/);
});

test('bundle-match: the bundle must carry the APK JavaScript and libraries byte for byte', () => {
  const js = 'console.log(1)';
  const lib = elf();
  const config = JSON.stringify({ android: { package: 'com.example.app' }, extra: { environment: 'prod' } });
  const apk = { 'assets/index.android.bundle': js, 'lib/arm64-v8a/liba.so': lib };
  const root = project({
    [SETTINGS]: {},
    'config/environments.json': environments(),
    'app.apk': zip(apk),
    'same.aab': zip({ 'base/assets/index.android.bundle': js, 'base/lib/arm64-v8a/liba.so': lib, 'base/lib/x86_64/liba.so': lib, 'base/assets/app.config': config }),
    'stale.aab': zip({ 'base/assets/index.android.bundle': 'console.log(0)', 'base/lib/arm64-v8a/liba.so': lib, 'base/lib/arm64-v8a/libextra.so': lib }),
  });
  const same = runBin('xplat-android-check', ['bundle-match', 'same.aab', 'app.apk', '--env', 'prod'], { cwd: root });
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /x86_64.*not compared/);
  const stale = runBin('xplat-android-check', ['bundle-match', 'stale.aab', 'app.apk'], { cwd: root });
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /index\.android\.bundle differs/);
  assert.match(stale.stderr, /the bundle has lib\/arm64-v8a\/libextra\.so, the APK does not/);
  const otherEnv = runBin('xplat-android-check', ['bundle-match', 'same.aab', 'app.apk', '--env', 'beta'], { cwd: root });
  assert.equal(otherEnv.status, 1);
  assert.match(otherEnv.stderr, /the bundle: its extra\.environment is prod, not beta/);
});
