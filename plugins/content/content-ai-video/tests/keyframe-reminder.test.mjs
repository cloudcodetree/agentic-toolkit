import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const hook = join(here, '..', 'hooks', 'keyframe-reminder.py')

function project(settings) {
  const dir = mkdtempSync(join(tmpdir(), 'content-ai-video-test-'))
  if (settings !== undefined) {
    mkdirSync(join(dir, '.claude'))
    writeFileSync(join(dir, '.claude', 'content-ai-video.json'), settings)
  }
  return dir
}

function run(input, dir) {
  const stdin = typeof input === 'string' ? input : JSON.stringify({ cwd: dir, ...input })
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir }
  const res = spawnSync('python3', [hook], { input: stdin, env, encoding: 'utf8' })
  return res
}

function bash(command) {
  return { tool_name: 'Bash', tool_input: { command } }
}

function reminded(res) {
  if (!res.stdout.trim()) return false
  const out = JSON.parse(res.stdout)
  return out.hookSpecificOutput.hookEventName === 'PostToolUse' &&
    out.hookSpecificOutput.additionalContext.includes('/content-ai-video:review-continuity')
}

test('reminds when cp writes an image into keyframes/', () => {
  const dir = project()
  const res = run(bash('cp out/abc.png keyframes/ACT1_S01_wide.png'), dir)
  assert.equal(res.status, 0)
  assert.ok(reminded(res))
  assert.match(res.stdout, /ACT1_S01_wide\.png/)
  rmSync(dir, { recursive: true })
})

test('reminds when mv targets the keyframes folder itself', () => {
  const dir = project()
  const res = run(bash('mv out/a.png ./keyframes/'), dir)
  assert.ok(reminded(res))
  rmSync(dir, { recursive: true })
})

test('reminds on an output flag and a redirect into keyframes', () => {
  const dir = project()
  assert.ok(reminded(run(bash('curl -sL https://example.test/x.png -o keyframes/S02.png'), dir)))
  assert.ok(reminded(run(bash('some-tool render > keyframes/S03.png'), dir)))
  rmSync(dir, { recursive: true })
})

test('reminds on an absolute path inside the project', () => {
  const dir = project()
  const res = run(bash(`cp a.png ${join(dir, 'keyframes', 'S04.png')}`), dir)
  assert.ok(reminded(res))
  rmSync(dir, { recursive: true })
})

test('reminds when the Write tool writes an image into keyframes', () => {
  const dir = project()
  const res = run({ tool_name: 'Write', tool_input: { file_path: join(dir, 'keyframes', 'S05.png') } }, dir)
  assert.ok(reminded(res))
  rmSync(dir, { recursive: true })
})

test('allows reading or listing keyframes without a reminder', () => {
  const dir = project()
  for (const cmd of ['ls keyframes/', 'cp keyframes/S01.png /tmp/review.png', 'open keyframes/S01.png']) {
    const res = run(bash(cmd), dir)
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '', cmd)
  }
  rmSync(dir, { recursive: true })
})

test('allows non-image writes into keyframes and unrelated commands', () => {
  const dir = project()
  assert.equal(run({ tool_name: 'Write', tool_input: { file_path: join(dir, 'keyframes', 'index.html') } }, dir).stdout.trim(), '')
  assert.equal(run(bash('npm test 2>&1'), dir).stdout.trim(), '')
  assert.equal(run(bash('cp a.png storyboard/S01.png'), dir).stdout.trim(), '')
  rmSync(dir, { recursive: true })
})

test('uses the keyframes folder from project settings', () => {
  const dir = project(JSON.stringify({ paths: { keyframes: 'frames/key' } }))
  assert.ok(reminded(run(bash('cp a.png frames/key/S01.png'), dir)))
  assert.equal(run(bash('cp a.png keyframes/S01.png'), dir).stdout.trim(), '')
  rmSync(dir, { recursive: true })
})

test('stays silent when disabled in project settings', () => {
  const dir = project(JSON.stringify({ hooks: { keyframeReminder: false } }))
  const res = run(bash('cp a.png keyframes/S01.png'), dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  rmSync(dir, { recursive: true })
})

test('fails open and loud on malformed settings, using defaults', () => {
  const dir = project('{ not json')
  const res = run(bash('cp a.png keyframes/S01.png'), dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /using defaults/)
  assert.ok(reminded(res))
  rmSync(dir, { recursive: true })
})

test('fails open and loud on non-JSON stdin', () => {
  const dir = project()
  const res = run('this is not json', dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not JSON/)
  rmSync(dir, { recursive: true })
})
