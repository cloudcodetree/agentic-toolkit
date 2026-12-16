import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, readdirSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gitInit, gitCommit } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const hook = join(here, '..', 'hooks', 'capture-generations.py')
const TRUST = join(here, '..', 'bin', 'ai-video-trust')
const MATCH = 'gen-tool create'
// Writes the file, except for a URL with "slow" in it: that one waits and writes nothing.
const FAKE_FETCH = [
  "import { writeFileSync } from 'node:fs'",
  'const [url, dest] = process.argv.slice(2)',
  "if (url.includes('slow')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000)",
  "else writeFileSync(dest, 'bytes of ' + url)",
].join('\n')

function project(settings, { trusted = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cav-capture-'))
  mkdirSync(join(dir, 'home'))
  mkdirSync(join(dir, 'scripts'))
  writeFileSync(join(dir, 'scripts', 'fake-fetch.mjs'), FAKE_FETCH)
  if (settings !== undefined) {
    writeSettings(dir, settings)
    if (trusted) trust(dir)
  }
  return dir
}

function writeSettings(dir, settings) {
  mkdirSync(join(dir, '.claude'), { recursive: true })
  writeFileSync(join(dir, '.claude', 'content-ai-video.json'),
    typeof settings === 'string' ? settings : JSON.stringify(settings))
}

function trust(dir) {
  return spawnSync(process.execPath, [TRUST, '--yes'], { cwd: dir, env: { ...process.env, HOME: join(dir, 'home') }, encoding: 'utf8' })
}

function capture(extra = {}) {
  return { hooks: { capture: { match: MATCH, dir: 'out', fetch: ['node', 'scripts/fake-fetch.mjs'], ...extra } } }
}

function run(input, dir, { env = {}, timeout } = {}) {
  const stdin = typeof input === 'string' ? input : JSON.stringify({ cwd: dir, ...input })
  return spawnSync('python3', [hook], {
    input: stdin, timeout, encoding: 'utf8',
    env: { ...process.env, HOME: join(dir, 'home'), CLAUDE_PROJECT_DIR: dir, ...env },
  })
}

function bash(command, stdout) {
  return { tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '' } }
}

function ledger(dir, rel = 'production/generations.jsonl') {
  const p = join(dir, rel)
  return existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []
}

function context(res) {
  return res.stdout.trim() ? JSON.parse(res.stdout).hookSpecificOutput.additionalContext : ''
}

test('downloads each result with the project fetch command and logs it', () => {
  const dir = project(capture())
  const out = 'Job done: https://cdn.example.test/a/one.png and https://cdn.example.test/b/two.mp4?sig=1'
  const res = run(bash(`${MATCH} still-model --prompt "x"`, out), dir)
  assert.equal(res.status, 0, res.stderr)
  const files = readdirSync(join(dir, 'out')).sort()
  assert.equal(files.length, 2)
  assert.ok(files.some((f) => f.endsWith('.png')) && files.some((f) => f.endsWith('.mp4')))
  const lines = ledger(dir)
  assert.equal(lines.length, 2)
  assert.equal(lines[0].setting, 'still-model')
  assert.equal(lines[0].url, 'https://cdn.example.test/a/one.png')
  assert.match(lines[0].local_path, /^out\/\d{8}_\d{6}_0\.png$/)
  assert.equal(readFileSync(join(dir, lines[0].local_path), 'utf8'), 'bytes of https://cdn.example.test/a/one.png')
  assert.match(context(res), /Saved: out\//)
  rmSync(dir, { recursive: true })
})

test('an untrusted fetch command is not run: results are logged as not downloaded', () => {
  const dir = project(capture(), { trusted: false })
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /hooks\.capture\.fetch is not trusted.*ai-video-trust/)
  assert.ok(!existsSync(join(dir, 'out')))
  assert.equal(ledger(dir)[0].local_path, null)
  assert.match(context(res), /Not downloaded/)
  assert.match(context(res), /ai-video-trust/)
  rmSync(dir, { recursive: true })
})

test('a fetch command changed after it was trusted is not run', () => {
  const dir = project(capture())
  writeSettings(dir, capture({ fetch: ['node', 'scripts/fake-fetch.mjs', '--extra'] }))
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /not trusted/)
  assert.ok(!existsSync(join(dir, 'out')))
  rmSync(dir, { recursive: true })
})

test('a fetch script edited after it was trusted is not run until it is trusted again', () => {
  const dir = project(capture())
  writeFileSync(join(dir, 'scripts', 'fake-fetch.mjs'), `${FAKE_FETCH}\n// changed after trust\n`)
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /hooks\.capture\.fetch is not trusted.*ai-video-trust/)
  assert.ok(!existsSync(join(dir, 'out')))
  assert.match(context(res), /Not downloaded/)
  assert.equal(trust(dir).status, 0)
  const again = run(bash(`${MATCH} m1`, 'https://cdn.example.test/y.png'), dir)
  assert.equal(again.status, 0, again.stderr)
  assert.match(context(again), /Saved: out\//)
  rmSync(dir, { recursive: true })
})

test('in a git work tree, the tracked ledger and downloads leave the fetch command trusted; a pulled change elsewhere untrusts it', () => {
  const dir = project(capture(), { trusted: false })
  mkdirSync(join(dir, 'production'))
  mkdirSync(join(dir, 'out'))
  writeFileSync(join(dir, 'production', 'generations.jsonl'), '')
  writeFileSync(join(dir, 'out', 'old.png'), 'old')
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), 'export const v = 1')
  gitInit(dir, join(dir, 'home'))
  gitCommit(dir, join(dir, 'home'), 'init')
  assert.equal(trust(dir).status, 0)
  const first = run(bash(`${MATCH} m1`, 'https://cdn.example.test/a.png'), dir)
  assert.match(context(first), /Saved: out\//, first.stderr)
  gitCommit(dir, join(dir, 'home'), 'keep the results')
  const second = run(bash(`${MATCH} m1`, 'https://cdn.example.test/b.png'), dir)
  assert.match(context(second), /Saved: out\//, second.stderr)
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), 'export const v = 2')
  gitCommit(dir, join(dir, 'home'))
  const third = run(bash(`${MATCH} m1`, 'https://cdn.example.test/c.png'), dir)
  assert.match(third.stderr, /hooks\.capture\.fetch is not trusted.*ai-video-trust/)
  assert.match(context(third), /Not downloaded/)
  assert.equal(ledger(dir).length, 3)
  rmSync(dir, { recursive: true })
})

test('logs without downloading when no fetch command is set', () => {
  const dir = project({ hooks: { capture: { match: MATCH } } })
  const res = run(bash(`${MATCH} m1`, 'url: https://cdn.example.test/x.jpg'), dir)
  assert.equal(res.status, 0)
  const lines = ledger(dir)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].local_path, null)
  assert.match(context(res), /Not downloaded: https:\/\/cdn\.example\.test\/x\.jpg/)
  assert.ok(!existsSync(join(dir, 'production', 'outputs')))
  rmSync(dir, { recursive: true })
})

test('uses the ledger path from project settings', () => {
  const dir = project({ ...capture(), paths: { ledger: 'gen.jsonl' } })
  run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(ledger(dir, 'gen.jsonl').length, 1)
  assert.ok(!existsSync(join(dir, 'production')))
  rmSync(dir, { recursive: true })
})

test('stays silent when capture is not configured', () => {
  for (const settings of [undefined, {}, { hooks: { keyframeReminder: true } }, { hooks: { capture: { match: '' } } }]) {
    const dir = project(settings)
    const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '')
    assert.equal(ledger(dir).length, 0)
    rmSync(dir, { recursive: true })
  }
})

test('ignores commands that do not match, other tools, and output with no media URL', () => {
  const dir = project(capture())
  assert.equal(run(bash('ls out', 'https://cdn.example.test/x.png'), dir).stdout.trim(), '')
  assert.equal(run({ tool_name: 'Write', tool_input: { command: MATCH } }, dir).stdout.trim(), '')
  assert.equal(run(bash(`${MATCH} m1`, 'queued, see https://example.test/status and http://cdn.example.test/x.png'), dir).stdout.trim(), '')
  assert.equal(ledger(dir).length, 0)
  rmSync(dir, { recursive: true })
})

test('reports a failed download and still logs the result', () => {
  const dir = project(capture({ fetch: ['node', '-e', 'process.exit(3)'] }))
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /fetch exited 3/)
  assert.match(context(res), /Download failed/)
  assert.equal(ledger(dir)[0].local_path, null)
  rmSync(dir, { recursive: true })
})

test('refuses a fetch command that starts with a dash and a path that escapes the project', () => {
  const dir = project(capture({ fetch: ['-rf'], dir: '../elsewhere' }))
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /downloads are off/)
  assert.match(res.stderr, /refusing path/)
  assert.equal(ledger(dir)[0].local_path, null)
  assert.ok(!existsSync(join(dir, '..', 'elsewhere')))
  rmSync(dir, { recursive: true })
})

test('never writes the ledger through a symlink', () => {
  const dir = project(capture())
  mkdirSync(join(dir, 'production'))
  writeFileSync(join(dir, 'target.txt'), '')
  symlinkSync(join(dir, 'target.txt'), join(dir, 'production', 'generations.jsonl'))
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /symlink/)
  assert.equal(readFileSync(join(dir, 'target.txt'), 'utf8'), '')
  rmSync(dir, { recursive: true })
})

test('never writes the ledger or downloads under a symlinked parent folder that leads outside the project', () => {
  const outside = mkdtempSync(join(tmpdir(), 'cav-outside-'))
  const dir = project(capture({ dir: 'media/out' }))
  symlinkSync(outside, join(dir, 'production'))
  symlinkSync(outside, join(dir, 'media'))
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /outside the project/)
  assert.deepEqual(readdirSync(outside), [])
  rmSync(dir, { recursive: true })
  rmSync(outside, { recursive: true })
})

test('fails open when the download folder cannot be made', () => {
  const dir = project(capture({ dir: 'locked/out' }))
  mkdirSync(join(dir, 'locked'))
  chmodSync(join(dir, 'locked'), 0o500)
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  chmodSync(join(dir, 'locked'), 0o700)
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stderr, /cannot create/)
  assert.equal(ledger(dir)[0].local_path, null)
  rmSync(dir, { recursive: true })
})

test('a file where the download folder should be untrusts the fetch command, which then does not run', () => {
  const dir = project(capture())
  writeFileSync(join(dir, 'out'), 'a file where the folder should be')
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), dir)
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stderr, /hooks\.capture\.fetch is not trusted/)
  assert.equal(ledger(dir)[0].local_path, null)
  rmSync(dir, { recursive: true })
})

test('writes each ledger line as its result finishes, so a killed hook keeps the earlier ones', () => {
  const dir = project(capture())
  const out = 'https://cdn.example.test/fast.png https://cdn.example.test/slow.png'
  const res = run(bash(`${MATCH} m1`, out), dir, { timeout: 2500 })
  assert.equal(res.status, null, 'the hook was killed')
  const lines = ledger(dir)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].url, 'https://cdn.example.test/fast.png')
  rmSync(dir, { recursive: true })
})

test('stops downloading at the time budget and logs the rest as not downloaded', () => {
  const dir = project(capture())
  const out = 'https://cdn.example.test/a.png https://cdn.example.test/slow.png https://cdn.example.test/c.png'
  const res = run(bash(`${MATCH} m1`, out), dir, { env: { CONTENT_AI_VIDEO_CAPTURE_BUDGET: '1.5' } })
  assert.equal(res.status, 0, res.stderr)
  const lines = ledger(dir)
  assert.equal(lines.length, 3)
  assert.ok(lines[0].local_path)
  assert.equal(lines[1].local_path, null)
  assert.equal(lines[2].local_path, null)
  assert.match(context(res), /time limit/)
  assert.match(context(res), /c\.png/)
  rmSync(dir, { recursive: true })
})

test('fails open on malformed settings and non-JSON stdin', () => {
  const bad = project('{ not json')
  const res = run(bash(`${MATCH} m1`, 'https://cdn.example.test/x.png'), bad)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /capture is off/)
  assert.equal(res.stdout.trim(), '')
  rmSync(bad, { recursive: true })
  const dir = project(capture())
  const res2 = run('not json', dir)
  assert.equal(res2.status, 0)
  assert.match(res2.stderr, /not JSON/)
  rmSync(dir, { recursive: true })
})

// The ledger is a project file that is usually committed: a secret in the submit command must
// never reach it. Fixtures are joined from parts so no secret-shaped string sits in this file.
test('the ledger records the submit command with its secrets redacted', () => {
  const dir = project({ hooks: { capture: { match: MATCH } } })
  const key = ['sk', 'live', 'A1b2C3d4E5f6G7h8I9j0K1l2'].join('-')
  const bearer = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjMifQ', 'c2lnbmF0dXJlLXZhbHVl'].join('.')
  const stray = ['Zq8', 'Lm2Nx7Rt5Vb9Kc3Hd6Jf1Wp4Ys0Ga'].join('')
  const secrets = [key, bearer, 'hunter2-pass', 'qs-secret-value', 'env-secret-value', 'pw-in-url', stray]
  const command = [
    `GEN_API_KEY=env-secret-value ${MATCH} m1 "a red kite over hills"`,
    `--api-key ${key}`,
    `-H "Authorization: Bearer ${bearer}"`,
    '--password=hunter2-pass',
    '--callback "https://user:pw-in-url@hooks.example.test/x?token=qs-secret-value&size=2"',
    `--extra ${stray}`,
    '--steps 30',
  ].join(' ')
  const res = run(bash(command, 'url: https://cdn.example.test/x.jpg'), dir)
  assert.equal(res.status, 0)
  const [line] = ledger(dir)
  for (const secret of secrets) assert.ok(!line.command.includes(secret), `the ledger holds ${secret}`)
  assert.equal(line.setting, 'm1')
  assert.match(line.command, /gen-tool create m1 "a red kite over hills"/, 'the rest of the command is kept')
  assert.match(line.command, /--api-key \[REDACTED\]/)
  assert.match(line.command, /GEN_API_KEY=\[REDACTED\]/)
  assert.match(line.command, /size=2/)
  assert.match(line.command, /--steps 30/)
  rmSync(dir, { recursive: true })
})

test('a very long submit command is cut in the ledger', () => {
  const dir = project({ hooks: { capture: { match: MATCH } } })
  const res = run(bash(`${MATCH} m1 "${'word '.repeat(2000)}"`, 'url: https://cdn.example.test/x.jpg'), dir)
  assert.equal(res.status, 0)
  assert.ok(ledger(dir)[0].command.length <= 2001)
  rmSync(dir, { recursive: true })
})
