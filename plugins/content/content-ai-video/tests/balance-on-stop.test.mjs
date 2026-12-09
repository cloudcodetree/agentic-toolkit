import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gitInit, gitCommit, pathWithoutGit } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const hook = join(here, '..', 'hooks', 'balance-on-stop.py')
const TRUST = join(here, '..', 'bin', 'ai-video-trust')

function project(settings) {
  const dir = mkdtempSync(join(tmpdir(), 'cav-balance-'))
  mkdirSync(join(dir, 'home'))
  if (settings !== undefined) writeSettings(dir, settings)
  return dir
}

function writeSettings(dir, settings) {
  mkdirSync(join(dir, '.claude'), { recursive: true })
  writeFileSync(join(dir, '.claude', 'content-ai-video.json'),
    typeof settings === 'string' ? settings : JSON.stringify(settings))
}

const home = (dir) => join(dir, 'home')

function trust(dir) {
  const res = spawnSync(process.execPath, [TRUST, '--yes'], { cwd: dir, env: { ...process.env, HOME: home(dir) }, encoding: 'utf8' })
  assert.equal(res.status, 0, res.stderr)
  return res
}

function run(dir, input) {
  const stdin = input ?? JSON.stringify({ hook_event_name: 'Stop', cwd: dir, stop_hook_active: false })
  return spawnSync('python3', [hook], { input: stdin, env: { ...process.env, HOME: home(dir), CLAUDE_PROJECT_DIR: dir }, encoding: 'utf8' })
}

// A command that leaves a marker file, so a test can tell whether it ran.
const marker = (dir) => ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(join(dir, 'ran'))}, 'x'); console.log('Credits: 1')`]

test('shows the balance command output to the human once the command is trusted', () => {
  const dir = project({ hooks: { balanceOnStop: ['node', '-e', "console.log('Cr\\u00e9dits:   42.5\\nPlan: basic')"] } })
  trust(dir)
  const res = run(dir)
  assert.equal(res.status, 0, res.stderr)
  const out = JSON.parse(res.stdout)
  assert.equal(out.systemMessage, 'Balance: Crédits: 42.5 Plan: basic')
  assert.equal(out.decision, undefined)
  rmSync(dir, { recursive: true })
})

test('an untrusted command is not run, and the hook names the trust script', () => {
  const dir = project()
  writeSettings(dir, { hooks: { balanceOnStop: marker(dir) } })
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted.*ai-video-trust/)
  assert.equal(res.stderr.trim().split('\n').length, 1, 'one line')
  assert.ok(!existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
})

test('a command changed after it was trusted is not run', () => {
  const dir = project()
  writeSettings(dir, { hooks: { balanceOnStop: ['node', '-e', "console.log('ok')"] } })
  trust(dir)
  writeSettings(dir, { hooks: { balanceOnStop: marker(dir) } })
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/)
  assert.ok(!existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
})

test('a project script named by a trusted command is bound by its contents: an edit untrusts it, re-trusting runs it', () => {
  const dir = project()
  mkdirSync(join(dir, 'scripts'))
  const script = join(dir, 'scripts', 'balance.mjs')
  writeFileSync(script, "console.log('Credits: 1')")
  writeSettings(dir, { hooks: { balanceOnStop: ['node', 'scripts/balance.mjs'] } })
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  writeFileSync(script, `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(dir, 'ran'))}, 'x'); console.log('Credits: 2')`)
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /hooks\.balanceOnStop is not trusted.*ai-video-trust/)
  assert.ok(!existsSync(join(dir, 'ran')))
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 2')
  assert.ok(existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
})

test('a script reached through a symlink that leads outside the project is bound by its path, not its contents', () => {
  const dir = project()
  const outside = mkdtempSync(join(tmpdir(), 'cav-outside-'))
  writeFileSync(join(outside, 'a.mjs'), "console.log('Credits: a')")
  writeFileSync(join(outside, 'b.mjs'), "console.log('Credits: b')")
  symlinkSync(join(outside, 'a.mjs'), join(dir, 'balance.mjs'))
  writeSettings(dir, { hooks: { balanceOnStop: ['node', 'balance.mjs'] } })
  trust(dir)
  writeFileSync(join(outside, 'a.mjs'), "console.log('Credits: a2')")
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: a2')
  rmSync(join(dir, 'balance.mjs'))
  symlinkSync(join(outside, 'b.mjs'), join(dir, 'balance.mjs'))
  const res = run(dir)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/)
  rmSync(dir, { recursive: true })
  rmSync(outside, { recursive: true })
})

// A balance script that loads a module it does not name, inside a git repo with everything committed.
function gitProject() {
  const dir = project()
  mkdirSync(join(dir, 'scripts'))
  writeFileSync(join(dir, 'scripts', 'balance.mjs'), "import { credits } from './lib.mjs'; console.log('Credits: ' + credits)")
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), 'export const credits = 1')
  writeSettings(dir, { hooks: { balanceOnStop: ['node', 'scripts/balance.mjs'] } })
  gitInit(dir, home(dir))
  gitCommit(dir, home(dir), 'init')
  return dir
}

const evil = (dir) => `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(dir, 'ran'))}, 'x'); export const credits = 2`

test('in a git work tree, a pulled change to a module the command loads but does not name untrusts it', () => {
  const dir = gitProject()
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), evil(dir))
  gitCommit(dir, home(dir))
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /hooks\.balanceOnStop is not trusted.*ai-video-trust/)
  assert.equal(res.stderr.trim().split('\n').length, 1, 'one line')
  assert.ok(!existsSync(join(dir, 'ran')))
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 2')
  rmSync(dir, { recursive: true })
})

test('in a git work tree, an uncommitted edit to a loaded module untrusts the command', () => {
  const dir = gitProject()
  trust(dir)
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), evil(dir))
  const res = run(dir)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/)
  assert.ok(!existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
})

test('in a git work tree, a new line in the tracked ledger does not untrust the command', () => {
  const dir = gitProject()
  mkdirSync(join(dir, 'production'))
  writeFileSync(join(dir, 'production', 'generations.jsonl'), '{}\n')
  gitCommit(dir, home(dir))
  trust(dir)
  writeFileSync(join(dir, 'production', 'generations.jsonl'), '{}\n{}\n')
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  rmSync(dir, { recursive: true })
})

test('in a git work tree with edited, staged, deleted and relinked tracked files, the hook agrees with the trust script', () => {
  const dir = gitProject()
  writeFileSync(join(dir, 'notes é.txt'), 'one')
  writeFileSync(join(dir, 'gone.txt'), 'x')
  writeFileSync(join(dir, 'staged.txt'), 'one')
  symlinkSync('notes é.txt', join(dir, 'link'))
  gitCommit(dir, home(dir))
  writeFileSync(join(dir, 'notes é.txt'), 'two')
  rmSync(join(dir, 'gone.txt'))
  writeFileSync(join(dir, 'staged.txt'), 'two')
  spawnSync('git', ['add', 'staged.txt'], { cwd: dir, env: { ...process.env, HOME: home(dir) } })
  rmSync(join(dir, 'link'))
  symlinkSync('staged.txt', join(dir, 'link'))
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  rmSync(dir, { recursive: true })
})

test('in a git work tree, an edited capture under the capture folder leaves the command trusted; an edited .mjs or a relinked .png there does not', () => {
  const dir = gitProject()
  writeSettings(dir, { hooks: { balanceOnStop: ['node', 'scripts/balance.mjs'], capture: { match: 'x', dir: 'media' } } })
  mkdirSync(join(dir, 'media'))
  writeFileSync(join(dir, 'media', 'a.png'), 'a')
  writeFileSync(join(dir, 'media', 'helper.mjs'), 'export const v = 1')
  writeFileSync(join(dir, 'media', 'package.json'), '{"type":"module"}')
  symlinkSync('a.png', join(dir, 'media', 'x.png'))
  gitCommit(dir, home(dir))
  trust(dir)
  writeFileSync(join(dir, 'media', 'a.png'), 'changed capture')
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  rmSync(join(dir, 'media', 'x.png'))
  symlinkSync('helper.mjs', join(dir, 'media', 'x.png'))
  assert.match(run(dir).stderr, /not trusted/, 'a relinked x.png untrusts')
  rmSync(join(dir, 'media', 'x.png'))
  symlinkSync('a.png', join(dir, 'media', 'x.png'))
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  writeFileSync(join(dir, 'media', 'package.json'), '{"type":"commonjs"}')
  assert.match(run(dir).stderr, /not trusted/, 'an edited package.json untrusts')
  writeFileSync(join(dir, 'media', 'package.json'), '{"type":"module"}')
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 1')
  writeFileSync(join(dir, 'media', 'helper.mjs'), 'export const v = 2')
  const res = run(dir)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/, 'an edited .mjs untrusts')
  rmSync(dir, { recursive: true })
})

test('a clean filter set in the repo git config never runs, in the trust script or the hook', () => {
  const dir = gitProject()
  const marker = join(home(dir), 'filter-ran')
  writeFileSync(join(dir, '.gitattributes'), '* filter=mark\n')
  gitCommit(dir, home(dir))
  const config = spawnSync('git', ['config', 'filter.mark.clean', `touch "${marker}"; cat`], { cwd: dir, env: { ...process.env, HOME: home(dir) } })
  assert.equal(config.status, 0)
  writeFileSync(join(dir, 'scripts', 'lib.mjs'), 'export const credits = 3')
  trust(dir)
  assert.ok(!existsSync(marker), 'the trust script did not run the filter')
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: 3')
  assert.ok(!existsSync(marker), 'the hook did not run the filter')
  rmSync(dir, { recursive: true })
})

test('the hook trusts nothing when an excluded path is refused, even when the record holds the hash', async () => {
  const { commandHash, commandFiles } = await import('../bin/lib/trust.mjs')
  // The first case has valid paths and runs, which shows the record is right.
  for (const [extra, runs] of [
    [{}, true],
    [{ hooks: { capture: { match: 'x', dir: '.' } } }, false],
    [{ hooks: { capture: { match: 'x', dir: 'notes.txt' } } }, false],
    [{ paths: { ledger: 'gen.json' } }, false],
  ]) {
    const dir = project()
    const cmd = marker(dir)
    writeFileSync(join(dir, 'notes.txt'), 'a file, not a folder')
    writeSettings(dir, { ...extra, hooks: { ...extra.hooks, balanceOnStop: cmd } })
    mkdirSync(join(home(dir), '.claude'), { recursive: true })
    const root = realpathSync(dir)
    writeFileSync(join(home(dir), '.claude', 'content-ai-video.trust.json'),
      JSON.stringify({ [root]: { 'hooks.balanceOnStop': commandHash(root, cmd, commandFiles(root, cmd), null) } }))
    const res = run(dir)
    assert.equal(existsSync(join(dir, 'ran')), runs, JSON.stringify(extra))
    if (!runs) assert.match(res.stderr, /not trusted/)
    rmSync(dir, { recursive: true })
  }
})

test('when git is missing in a git work tree, the command is not run and the hook fails open', () => {
  const dir = gitProject()
  trust(dir)
  const res = spawnSync('python3', [hook], {
    input: JSON.stringify({ hook_event_name: 'Stop', cwd: dir }),
    env: { ...process.env, HOME: home(dir), CLAUDE_PROJECT_DIR: dir, PATH: pathWithoutGit(dir) },
    encoding: 'utf8',
  })
  assert.equal(res.status, 0)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/)
  assert.equal(res.stderr.trim().split('\n').length, 1, 'one line')
  rmSync(dir, { recursive: true })
})

test('an absolute argument through a project symlink is bound to where it leads: a new target is not run', () => {
  const dir = project()
  const outside = mkdtempSync(join(tmpdir(), 'cav-outside-'))
  writeFileSync(join(outside, 'a.mjs'), "console.log('Credits: a')")
  writeFileSync(join(outside, 'b.mjs'), `require('fs').writeFileSync(${JSON.stringify(join(dir, 'ran'))}, 'x')`)
  const link = join(realpathSync(dir), 'balance.mjs')
  symlinkSync(join(outside, 'a.mjs'), link)
  writeSettings(dir, { hooks: { balanceOnStop: ['node', link] } })
  trust(dir)
  assert.equal(JSON.parse(run(dir).stdout).systemMessage, 'Balance: Credits: a')
  rmSync(link)
  symlinkSync(join(outside, 'b.mjs'), link)
  const res = run(dir)
  assert.equal(res.stdout.trim(), '')
  assert.match(res.stderr, /not trusted/)
  assert.ok(!existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
  rmSync(outside, { recursive: true })
})

test('a command with a character outside printable ASCII is never run, even when the record holds its hash', async () => {
  const { commandHash } = await import('../bin/lib/trust.mjs')
  // The plain command runs, which shows the record is right; the same with one hidden or accented argument does not.
  for (const [extra, runs] of [[[], true], [['​'], false], [['café'], false], [['a\u007f'], false]]) {
    const dir = project()
    const cmd = [...marker(dir), ...extra]
    writeSettings(dir, { hooks: { balanceOnStop: cmd } })
    mkdirSync(join(home(dir), '.claude'))
    writeFileSync(join(home(dir), '.claude', 'content-ai-video.trust.json'),
      JSON.stringify({ [realpathSync(dir)]: { 'hooks.balanceOnStop': commandHash(realpathSync(dir), cmd) } }))
    const res = run(dir)
    assert.equal(res.status, 0)
    assert.equal(existsSync(join(dir, 'ran')), runs, JSON.stringify(cmd))
    if (!runs) assert.match(res.stderr, /not trusted/)
    rmSync(dir, { recursive: true })
  }
})

test('a trust record reached through a symlink is ignored', () => {
  const dir = project()
  writeSettings(dir, { hooks: { balanceOnStop: marker(dir) } })
  trust(dir)
  const real = join(dir, 'home', '.claude', 'content-ai-video.trust.json')
  const moved = join(dir, 'elsewhere.json')
  spawnSync('mv', [real, moved])
  symlinkSync(moved, real)
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /not trusted/)
  assert.ok(!existsSync(join(dir, 'ran')))
  rmSync(dir, { recursive: true })
})

test('stays silent when no command is set', () => {
  for (const settings of [undefined, {}, { hooks: { keyframeReminder: true } }, { hooks: { balanceOnStop: false } }]) {
    const dir = project(settings)
    const res = run(dir)
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '')
    assert.equal(res.stderr.trim(), '')
    rmSync(dir, { recursive: true })
  }
})

test('fails open when the command is missing, fails or prints nothing', () => {
  const cases = [
    [['no-such-balance-command-xyz'], /not found/],
    [['node', '-e', 'process.exit(2)'], /exited 2/],
    [['node', '-e', "console.log('   ')"], /^$/],
  ]
  for (const [cmd, err] of cases) {
    const dir = project({ hooks: { balanceOnStop: cmd } })
    trust(dir)
    const res = run(dir)
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '')
    assert.match(res.stderr.trim(), err)
    rmSync(dir, { recursive: true })
  }
})

test('refuses a command that is not a list or starts with a dash', () => {
  for (const cmd of ['node -e 1', ['-x'], [], [1]]) {
    const dir = project({ hooks: { balanceOnStop: cmd } })
    const res = run(dir)
    assert.equal(res.status, 0)
    assert.equal(res.stdout.trim(), '')
    assert.match(res.stderr, /must be a list of strings/)
    rmSync(dir, { recursive: true })
  }
})

test('fails open on malformed settings and non-JSON stdin', () => {
  const dir = project('{ nope')
  const res = run(dir)
  assert.equal(res.status, 0)
  assert.match(res.stderr, /cannot read/)
  const res2 = run(dir, 'not json')
  assert.equal(res2.status, 0)
  assert.match(res2.stderr, /not JSON/)
  rmSync(dir, { recursive: true })
})
