import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, readdirSync, rmSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { gitInit, gitCommit } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))

/** The ledger's url field: a 16-character sha256 of the whole URL, then the media extension when
 * the last path segment ends in one. No scheme, host or name. */
function hashed(url, ext) {
  return 'sha256:' + createHash('sha256').update(url).digest('hex').slice(0, 16) + (ext ? `.${ext}` : '')
}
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
  const dir = project(capture({ settings: ['still-model'] }))
  const out = 'Job done: https://cdn.example.test/a/one.png and https://cdn.example.test/b/two.mp4?sig=1'
  const res = run(bash(`${MATCH} still-model --prompt "x"`, out), dir)
  assert.equal(res.status, 0, res.stderr)
  const files = readdirSync(join(dir, 'out')).sort()
  assert.equal(files.length, 2)
  assert.ok(files.some((f) => f.endsWith('.png')) && files.some((f) => f.endsWith('.mp4')))
  const lines = ledger(dir)
  assert.equal(lines.length, 2)
  assert.equal(lines[0].setting, 'still-model')
  assert.equal(lines[0].url, hashed('https://cdn.example.test/a/one.png', 'png'))
  assert.equal(lines[1].url, hashed('https://cdn.example.test/b/two.mp4?sig=1', 'mp4'))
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
  assert.equal(lines[0].url, hashed('https://cdn.example.test/fast.png', 'png'))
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

// The ledger is a project file that is usually committed, so it keeps an allowlist and never the
// submit command. Each case hides a secret in a way that beat an earlier redaction, and the whole
// record is searched for it. Fixtures are joined from parts so no secret-shaped string sits here.
const KEY = ['sk', 'live', 'A1b2C3d4E5f6G7h8I9j0K1l2'].join('-')
const JWT = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjMifQ', 'c2lnbmF0dXJlLXZhbHVl'].join('.')

/** The one ledger line written for `command`, and its raw JSON text. */
function logged(command, { stdout = 'url: https://cdn.example.test/x.jpg', settings = ['m1'] } = {}) {
  const dir = project({ hooks: { capture: { match: MATCH, settings } } })
  try {
    const res = run(bash(command, stdout), dir)
    assert.equal(res.status, 0, res.stderr)
    const text = readFileSync(join(dir, 'production/generations.jsonl'), 'utf8')
    const lines = text.trim().split('\n')
    assert.equal(lines.length, 1)
    return { line: JSON.parse(lines[0]), text, context: context(res) }
  } finally { rmSync(dir, { recursive: true }) }
}

test('a ledger line holds only the allowlisted fields', () => {
  const { line } = logged(`GEN_API_KEY=${KEY} ${MATCH} m1 "a red kite" --api-key ${KEY} --steps 30`)
  assert.deepEqual(Object.keys(line).sort(), ['local_path', 'program', 'setting', 'source', 'time', 'url'])
  assert.equal(line.program, 'gen-tool')
  assert.equal(line.setting, 'm1')
  assert.equal(line.url, hashed('https://cdn.example.test/x.jpg', 'jpg'))
})

test('no secret reaches the ledger, however the command hides it', () => {
  const nl = '\\\n'
  const cases = [
    `${MATCH} m1 --api-key ${KEY}`,
    `${MATCH} m1 --header=Authorization:\\ Bearer\\ ${JWT}`,
    `${MATCH} m1 -H'X-Api-Key: ${KEY}'`,
    `${MATCH} m1 --callback=https://hooks.example.test/x?token=${KEY}`,
    `${MATCH} m1 --data='{"api_key":"${KEY}"}'`,
    `bash -c "${MATCH} m1 --api-key ${KEY}"`,
    `${MATCH} m1 --note "$(printf ${KEY})"`,
    `${MATCH} m1 --note \`printf ${KEY}\``,
    `${MATCH} m1 --api-key ${KEY.slice(0, 9)}${nl}${KEY.slice(9)}`,
    `${MATCH} m1 --secret-flag --api-key ${KEY}`,
    `${MATCH} m1 -u user:${KEY}`,
    `${MATCH} m1 --api-key "unterminated ${KEY}`,
    `${MATCH} ${KEY} m1`,
    `${MATCH} --token=${KEY} m1`,
  ]
  for (const command of cases) {
    const { text } = logged(command)
    assert.ok(!text.includes(KEY) && !text.includes(JWT) && !text.includes(KEY.slice(9)), `leaked by: ${command}\n${text}`)
  }
})

test('the setting is logged only when the project lists it', () => {
  assert.equal(logged(`${MATCH} m1`).line.setting, 'm1')
  assert.equal(logged(`${MATCH} m1`, { settings: [] }).line.setting, 'unknown')
  assert.equal(logged(`${MATCH} m2`).line.setting, 'unknown')
  assert.equal(logged(`/usr/local/bin/${MATCH} m1`).line.setting, 'm1', 'a full path to the program still matches')
  assert.equal(logged(`/usr/local/bin/other-tool create m1 ${MATCH}`).line.setting, 'unknown')
  const { line, context: said } = logged(`${MATCH} ${KEY} m1`)
  assert.equal(line.setting, 'unknown')
  assert.ok(!said.includes(KEY), 'the reminder to Claude does not name it either')
})

// Every URL is logged as a hash and the media extension, nothing else. Each case below beat an
// earlier filter that kept part of the URL; the whole record is searched for the hidden value.
test('the result URL is logged as a hash and the media extension only, however it hides a token', () => {
  const HEX = ['9f86d081884c7d65', '9a2feaa0c55ad015', 'a3bf4f1b2b0b822c'].join('')
  const UUID = ['3f2b8c1e', '9d4a', '4b7e', 'a1c2', 'd3e4f5a6b7c8'].join('-')
  const lower = ['qk3j9x', 'm2p7wz', 'r8tn4v'].join('')
  const grouped = ['qk3j', 'x9m2', 'p7wz', 'r8tn'].join('-')
  const cases = [
    [`https://user:pw-in-url@cdn.example.test/t/${KEY}/x.jpg?sig=${KEY}&exp=1#frag`, 'jpg', ['pw-in-url', KEY]],
    [`https://cdn.example.test/out/${HEX}.png`, 'png', [HEX]],
    [`https://cdn.example.test/out/${UUID}.mp4`, 'mp4', [UUID]],
    [`https://cdn.example.test/out/${KEY.slice(8)}.jpg`, 'jpg', [KEY.slice(8)]],
    [`https://cdn.example.test/out/${lower}.jpg`, 'jpg', [lower]],
    [`https://cdn.example.test/out/${lower.slice(0, 10)}.jpg`, 'jpg', [lower.slice(0, 10)]],
    ['https://cdn.example.test/out/deadbeefcafe.jpg', 'jpg', ['deadbeefcafe']],
    [`https://cdn.example.test/out/${['tok1', 'part2', 'sig3'].join('.')}?format=x.mp4`, '', ['tok1', 'part2']],
    [`https://cdn.example.test/out/${KEY.slice(8, 20)}.${KEY.slice(20)}.mp4`, 'mp4', [KEY.slice(8, 20)]],
    [`https://cdn.example.test/out/${'a'.repeat(41)}.png`, 'png', ['a'.repeat(41)]],
    [`https://cdn.example.test/out;jsessionid=${KEY}/x.jpg`, 'jpg', [KEY]],
    [`https://cdn.example.test/out/${grouped}.jpg`, 'jpg', [grouped, 'qk3j']],
    [`https://${grouped}.cdn.example.test/x.jpg`, 'jpg', [grouped, 'qk3j']],
    [`https://${KEY.slice(8)}.cdn.example.test/x.jpg`, 'jpg', [KEY.slice(8)]],
    [`https://cdn.example.test/u/user:${lower}@cdn.example.test/x.jpg`, 'jpg', [lower, 'user:']],
    [`https://cdn.example.test/u/${lower}@x.jpg`, 'jpg', [lower]],
    [`https://cdn.example.test/out/Shot.JPG`, 'jpg', ['Shot']],
    ['https://cdn.example.test/out/final-cut_v2.mp4', 'mp4', ['final-cut']],
  ]
  for (const [url, ext, hidden] of cases) {
    const { line, text } = logged(`${MATCH} m1`, { stdout: `url: ${url}` })
    assert.equal(line.url, hashed(url, ext), url)
    for (const part of [...hidden, 'cdn.example.test', 'https']) assert.ok(!text.includes(part), `${url} leaked ${part}`)
  }
})

test('a URL that cannot be parsed is logged as a bare hash and does not stop the next result', () => {
  const dir = project({ hooks: { capture: { match: MATCH, settings: ['m1'] } } })
  try {
    const res = run(bash(`${MATCH} m1`, 'https://[oops/x.jpg https://cdn.example.test/y.png'), dir)
    assert.equal(res.status, 0, res.stderr)
    assert.deepEqual(ledger(dir).map((l) => l.url), [
      hashed('https://[oops/x.jpg', ''),
      hashed('https://cdn.example.test/y.png', 'png'),
    ])
    assert.match(context(res), /Not downloaded/)
  } finally { rmSync(dir, { recursive: true }) }
})

test('the program is the first word of the configured match, never a word of the command', () => {
  assert.equal(logged(`A=1 B=2 /usr/local/bin/${MATCH} m1`).line.program, 'gen-tool')
  const { line, text } = logged(`KEY=$(echo ${KEY} | cat) ${MATCH} m1`)
  assert.equal(line.program, 'gen-tool')
  assert.ok(!text.includes(KEY))
  assert.ok(!logged(`'${KEY}/x y' ${MATCH} m1`).text.includes(KEY))
})

