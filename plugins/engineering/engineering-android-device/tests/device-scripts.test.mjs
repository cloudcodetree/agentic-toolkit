import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, parseCsv, slope } from '../skills/soak-test-device/scripts/soak-analyze.mjs';

const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOOP = join(PLUGIN, 'skills/run-device-loop/scripts/device-loop.sh');
const PAIR = join(PLUGIN, 'skills/pair-wireless-adb/scripts/pair-wireless.sh');
const SAMPLE = join(PLUGIN, 'skills/soak-test-device/scripts/soak-sample.sh');
const ANALYZE = join(PLUGIN, 'skills/soak-test-device/scripts/soak-analyze.mjs');
const hasBash = spawnSync('bash', ['--version']).status === 0;

// A stand-in adb on PATH. FAKE_DEVICES lists "name<TAB>state" lines, FAKE_READY the names
// get-state answers for, FAKE_INSTALL what install prints. Calls that change the device go to FAKE_LOG.
const FAKE_ADB = [
  '#!/usr/bin/env bash',
  'if [[ "$1" == devices ]]; then echo "List of devices attached"; printf "%b\\n" "${FAKE_DEVICES:-}"; exit 0; fi',
  'if [[ "$1" == -s ]]; then serial="$2"; shift 2; fi',
  'case "$1" in',
  '  get-state) [[ " ${FAKE_READY:-} " == *" ${serial} "* ]] && { echo device; exit 0; }; exit 1 ;;',
  '  install) echo "Performing Streamed Install"; printf "%s\\n" "${FAKE_INSTALL:-Success}"; exit 0 ;;',
  'esac',
  'shift',
  'line="$*"',
  'case "$line" in',
  '  "settings get system screen_off_timeout") echo 60000 ;;',
  '  "settings put system screen_off_timeout "*) echo "put ${line##* }" >> "$FAKE_LOG" ;;',
  '  "pidof "*) echo 4242 ;;',
  '  "dumpsys meminfo 4242") printf "  Native Heap     5000     4000\\n  TOTAL PSS:   200000   TOTAL RSS: 1\\n" ;;',
  '  "cat /proc/4242/status") printf "Name:\\tapp\\nThreads:\\t42\\n" ;;',
  '  "run-as "*) printf "0\\n1\\n2\\n" ;;',
  '  "cat /proc/4242/stat") n=$(cat "$FAKE_LOG.j" 2>/dev/null || echo 0); n=$((n + 50)); echo "$n" > "$FAKE_LOG.j"; echo "4242 (app) S 1 1 1 0 -1 0 0 0 0 0 $n 10 0 0" ;;',
  '  *) echo "$line" >> "$FAKE_LOG.calls"; exit 0 ;;',
  'esac',
].join('\n');

const made = [];
process.on('exit', () => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
const temp = (prefix) => { const dir = mkdtempSync(join(tmpdir(), prefix)); made.push(dir); return dir; };

function sandbox() {
  const root = temp('android-device-');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/adb'), `${FAKE_ADB}\n`);
  chmodSync(join(root, 'bin/adb'), 0o755);
  writeFileSync(join(root, 'app.apk'), 'apk');
  return root;
}

const run = (root, script, args, env) => spawnSync('bash', [script, ...args], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, FAKE_LOG: join(root, 'log'), ANDROID_PACKAGE: 'com.example.app', ANDROID_APK: join(root, 'app.apk'), CLAUDE_PROJECT_DIR: root, ...env },
});

// A project loop script that writes what it was given.
function ownLoop(root, settings) {
  mkdirSync(join(root, '.claude'), { recursive: true });
  mkdirSync(join(root, 'tools'), { recursive: true });
  writeFileSync(join(root, 'tools/loop.sh'), '#!/usr/bin/env bash\necho "project loop: $*"\n');
  chmodSync(join(root, 'tools/loop.sh'), 0o755);
  writeFileSync(join(root, '.claude/engineering-android-device.json'), JSON.stringify(settings));
}

test('a command the settings list runs the project loop script, the rest run here', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  ownLoop(root, { loop_script: 'tools/loop.sh', loop_commands: ['deploy', 'remote'] });
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123' };
  const deploy = run(root, LOOP, ['deploy', 'SERIAL123'], env);
  assert.equal(deploy.status, 0, deploy.stderr);
  assert.equal(deploy.stdout.trim(), 'project loop: deploy SERIAL123');
  const extra = run(root, LOOP, ['remote'], env);
  assert.equal(extra.stdout.trim(), 'project loop: remote', 'a command only the project script has still runs');
  const select = run(root, LOOP, ['select'], env);
  assert.equal(select.status, 0, select.stderr);
  assert.equal(select.stdout.trim(), 'SERIAL123');
  assert.match(run(root, LOOP, ['help'], env).stdout, /^Usage: device-loop.sh/);
});

test('without loop_commands every command runs the project loop script', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  ownLoop(root, { loop_script: 'tools/loop.sh' });
  assert.equal(run(root, LOOP, ['logs', 'SERIAL123'], {}).stdout.trim(), 'project loop: logs SERIAL123');
});

test('a loop script outside the project, or unreadable settings, is refused', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  for (const loop_script of ['/bin/echo', '../loop.sh', 'tools/../../loop.sh', '-x', '']) {
    ownLoop(root, { loop_script });
    const result = run(root, LOOP, ['deploy', 'SERIAL123'], {});
    assert.equal(result.status, 2, `${loop_script}: ${result.stdout}`);
    assert.match(result.stderr, /loop_script must be a relative path inside the project/);
    assert.doesNotMatch(result.stdout, /project loop/);
  }
  ownLoop(root, { loop_script: 'tools/loop.sh', loop_commands: 'deploy' });
  assert.match(run(root, LOOP, ['deploy'], {}).stderr, /loop_commands must be a list/);
  writeFileSync(join(root, '.claude/engineering-android-device.json'), '{ not json');
  assert.match(run(root, LOOP, ['deploy'], {}).stderr, /not valid JSON/);
  ownLoop(root, { loop_script: 'tools/missing.sh' });
  const missing = run(root, LOOP, ['deploy'], {});
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /loop_script is not an executable file: tools\/missing.sh/);
});

test('a device listed by its wireless name is found by its serial', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const name = 'adb-SERIAL123-x9yz._adb-tls-connect._tcp';
  const result = run(root, LOOP, ['select', 'SERIAL123'], { FAKE_DEVICES: `${name}\\tdevice`, FAKE_READY: name });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), name);
  const missing = run(root, LOOP, ['select', 'OTHER9'], { FAKE_DEVICES: `${name}\\tdevice`, FAKE_READY: name });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Device is not ready: OTHER9/);
});

test('an install counts only when adb says Success', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123' };
  const good = run(root, LOOP, ['install', 'SERIAL123'], env);
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /Installed on: SERIAL123/);
  const bad = run(root, LOOP, ['install', 'SERIAL123'], { ...env, FAKE_INSTALL: 'Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE]' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Install failed on SERIAL123: not installed/);
  assert.doesNotMatch(bad.stdout, /Installed on/);
});

test('the sampler writes a row per tick and restores the screen timeout', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const result = run(root, SAMPLE, ['SERIAL123', '2', 'soak.csv'], { SOAK_TICK: '1' });
  assert.equal(result.status, 0, result.stderr);
  const rows = readFileSync(join(root, 'soak.csv'), 'utf8').trim().split('\n');
  assert.equal(rows[0], 't_s,pss_kb,native_kb,threads,fds,jiffies');
  assert.ok(rows.length >= 2);
  assert.match(rows[1], /^0,200000,5000,42,3,60$/);
  const log = readFileSync(join(root, 'log'), 'utf8').trim().split('\n');
  assert.deepEqual([log[0], log.at(-1)], ['put 1800000', 'put 60000']);
  const again = run(root, SAMPLE, ['SERIAL123', '1', 'soak.csv'], { SOAK_TICK: '1' });
  assert.equal(again.status, 2);
  assert.match(again.stderr, /Refusing to overwrite/);
});

const calls = (root) => { try { return readFileSync(join(root, 'log.calls'), 'utf8'); } catch { return ''; } };
const HOSTILE = 'x;rm -rf /sdcard';

test('a package that is not an application id never reaches the device shell', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123' };
  for (const [cmd, extra] of [['launch', {}], ['verify', {}], ['focus', {}], ['install', {}]]) {
    const result = run(root, LOOP, [cmd, 'SERIAL123'], { ...env, ...extra, ANDROID_PACKAGE: HOSTILE });
    assert.equal(result.status, 2, `${cmd}: ${result.stderr}`);
    assert.match(result.stderr, /ANDROID_PACKAGE is not an application id/);
  }
  assert.equal(calls(root), '');
  assert.match(run(root, SAMPLE, ['SERIAL123', '1', 'x.csv'], { ...env, ANDROID_PACKAGE: HOSTILE }).stderr, /ANDROID_PACKAGE is not an application id/);
  assert.equal(calls(root), '');
  assert.equal(run(root, SAMPLE, ['SERIAL123', '1', 'y.csv'], { ...env, ANDROID_PACKAGE: 'single' }).status, 2, 'an id needs a dot');
});

test('a permission or activity that is not a plain name never reaches the device shell', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123' };
  const grant = run(root, LOOP, ['install', 'SERIAL123'], { ...env, ANDROID_GRANT: 'android.permission.CAMERA;reboot' });
  assert.equal(grant.status, 2);
  assert.match(grant.stderr, /ANDROID_GRANT: not a permission name: android.permission.CAMERA;reboot/);
  const activity = run(root, LOOP, ['launch', 'SERIAL123'], { ...env, ANDROID_ACTIVITY: '.Main;reboot' });
  assert.equal(activity.status, 2);
  assert.match(activity.stderr, /ANDROID_ACTIVITY is not an activity name/);
  assert.equal(calls(root), '');
});

test('a plain package, permissions and activity still reach the device', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123', ANDROID_GRANT: 'android.permission.CAMERA android.permission.POST_NOTIFICATIONS' };
  assert.equal(run(root, LOOP, ['install', 'SERIAL123'], env).status, 0);
  assert.equal(run(root, LOOP, ['launch', 'SERIAL123'], { ...env, ANDROID_ACTIVITY: '.MainActivity' }).status, 0);
  assert.equal(run(root, LOOP, ['launch', 'SERIAL123'], { ...env, ANDROID_ACTIVITY: 'com.example.app.ui.Main_2' }).status, 0);
  const seen = calls(root);
  assert.match(seen, /pm grant com.example.app android.permission.POST_NOTIFICATIONS/);
  assert.match(seen, /am start -n com.example.app\/.MainActivity/);
  assert.match(seen, /am start -n com.example.app\/com.example.app.ui.Main_2/);
});

const hasGit = spawnSync('git', ['--version']).status === 0;

test('CLAUDE_PROJECT_DIR wins over a nested git checkout with its own settings', { skip: (!hasBash || !hasGit) && 'needs bash and git' }, () => {
  const root = sandbox();
  ownLoop(root, { loop_script: 'tools/loop.sh' });
  const nested = join(root, 'vendor', 'lib');
  mkdirSync(join(nested, '.claude'), { recursive: true });
  mkdirSync(join(nested, 'tools'));
  writeFileSync(join(nested, 'tools/loop.sh'), '#!/usr/bin/env bash\necho "nested loop: $*"\n');
  chmodSync(join(nested, 'tools/loop.sh'), 0o755);
  writeFileSync(join(nested, '.claude/engineering-android-device.json'), JSON.stringify({ loop_script: 'tools/loop.sh' }));
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: nested }).status, 0);
  const result = spawnSync('bash', [LOOP, 'logs'], { cwd: nested, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  assert.equal(result.stdout.trim(), 'project loop: logs');
});

test('a loop script that resolves outside the project through a symlink is refused', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const outside = temp('android-outside-');
  writeFileSync(join(outside, 'loop.sh'), '#!/usr/bin/env bash\necho "outside loop: $*"\n');
  chmodSync(join(outside, 'loop.sh'), 0o755);
  mkdirSync(join(root, '.claude'));
  symlinkSync(outside, join(root, 'tools'));
  writeFileSync(join(root, '.claude/engineering-android-device.json'), JSON.stringify({ loop_script: 'tools/loop.sh' }));
  const result = run(root, LOOP, ['deploy'], {});
  assert.equal(result.status, 2);
  assert.match(result.stderr, /outside the project/);
  assert.doesNotMatch(result.stdout, /outside loop/);
});

test('a screenshot never writes through a symlink and its default name is not predictable', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const env = { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123', TMPDIR: root };
  symlinkSync(join(root, 'victim.png'), join(root, 'shot.png'));
  const linked = run(root, LOOP, ['screenshot', 'SERIAL123', join(root, 'shot.png')], env);
  assert.equal(linked.status, 2);
  assert.match(linked.stderr, /Refusing to overwrite/);
  assert.ok(!existsSync(join(root, 'victim.png')), 'the dangling link target was not created');
  const fresh = run(root, LOOP, ['screenshot', 'SERIAL123'], env);
  assert.equal(fresh.status, 0, fresh.stderr);
  const out = fresh.stdout.trim();
  assert.ok(existsSync(out));
  assert.notEqual(dirname(out), root.replace(/\/$/, ''), 'the shot sits in a fresh private folder');
});

test('a log filter that starts with a dash is a pattern, not a grep option', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  const result = run(root, LOOP, ['logs', 'SERIAL123'], { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123', ANDROID_LOG_FILTER: '--version' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), '');
});

test('an APK path that starts with a dash is refused before adb runs', { skip: !hasBash && 'needs bash' }, () => {
  const root = sandbox();
  writeFileSync(join(root, '-r.apk'), 'apk');
  const result = run(root, LOOP, ['install', 'SERIAL123'], { FAKE_DEVICES: 'SERIAL123\\tdevice', FAKE_READY: 'SERIAL123', ANDROID_APK: '-r.apk' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /ANDROID_APK must not start with a dash/);
  assert.doesNotMatch(result.stdout, /Installed on/);
});

// Stand-ins for the pairing tools. openssl answers fixed values so the test knows the QR's service name.
function pairSandbox() {
  const root = sandbox();
  const stub = (name, body) => { writeFileSync(join(root, 'bin', name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(root, 'bin', name), 0o755); };
  stub('openssl', 'if [[ "$3" == 2 ]]; then echo abcd; else echo 0123456789; fi');
  stub('qrencode', 'while [[ $# -gt 1 ]]; do [[ "$1" == -o ]] && : > "$2"; shift; done; exit 0');
  stub('open', 'exit 0');
  stub('sleep', 'exit 0');
  stub('adb', [
    'case "$1" in',
    '  mdns) printf "%b\\n" "${FAKE_MDNS:-}" ;;',
    '  pair) echo "pair $2 $3" >> "$FAKE_LOG" ;;',
    '  devices) echo "List of devices attached"; echo "PAIRED1\tdevice" ;;',
    'esac',
    'exit 0',
  ].join('\n'));
  return root;
}

test('pairing uses the service the QR advertised, not the first one on the network', { skip: !hasBash && 'needs bash' }, () => {
  const root = pairSandbox();
  const other = 'adbpairffff\\t_adb-tls-pairing._tcp.\\t10.0.0.9:11111';
  const mine = 'adbpairabcd\\t_adb-tls-pairing._tcp.\\t10.0.0.5:22222';
  const result = run(root, PAIR, ['4'], { FAKE_MDNS: `${other}\\n${mine}` });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(root, 'log'), 'utf8').trim(), 'pair 10.0.0.5:22222 0123456789');
});

test('pairing never pairs with another device when the QR service does not appear', { skip: !hasBash && 'needs bash' }, () => {
  const root = pairSandbox();
  const other = 'adbpairffff\\t_adb-tls-pairing._tcp.\\t10.0.0.9:11111';
  const result = run(root, PAIR, ['4'], { FAKE_MDNS: other });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No pairing seen within 4s/);
  assert.throws(() => readFileSync(join(root, 'log'), 'utf8'), /ENOENT/);
});

const csv = (rows) => ['t_s,pss_kb,native_kb,threads,fds,jiffies', ...rows.map((r) => r.join(','))].join('\n');
const series = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('analysis: a flat run is healthy and CPU comes from jiffy deltas', () => {
  const rows = parseCsv(csv(series(20, (i) => [i * 15, 300000 + (i % 2) * 100, 50000, 60, 120, i * 1500])));
  const { lines, flags } = analyze(rows, { cores: 8 });
  assert.deepEqual(flags, []);
  assert.match(lines.join('\n'), /p50 100,/);
  assert.equal(Math.round(slope([0, 1, 2, 3], [0, 2, 4, 6])), 2);
});

test('analysis: memory growth after warm-up, a thread leak and a missing process are flagged', () => {
  const rows = parseCsv(csv([...series(20, (i) => [i * 60, 300000 + i * 2048, 50000, 60 + i, 120, i * 100]), [1200, '', '', '', '', '']]));
  const flags = analyze(rows, { maxGrowth: 512 }).flags.join('\n');
  assert.match(flags, /pss_kb grows 2048 KB\/min/);
  assert.match(flags, /threads climb/);
  assert.match(flags, /not running in 1 sample/);
});

test('analysis: too few samples is unusable input', () => {
  const root = temp('soak-');
  writeFileSync(join(root, 'short.csv'), csv([[0, 1, 1, 1, 1, 1]]));
  const result = spawnSync(process.execPath, [ANALYZE, join(root, 'short.csv')], { encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /only 1 usable samples/);
});
