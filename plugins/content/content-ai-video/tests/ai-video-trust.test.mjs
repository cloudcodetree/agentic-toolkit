import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, statSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gitInit, gitCommit } from './helpers.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const TRUST = join(here, '..', 'bin', 'ai-video-trust')
const BALANCE = ['node', '-e', "console.log('Credits 1')"]
const FETCH = ['node', 'scripts/fetch.mjs']

function project(settings) {
  const dir = mkdtempSync(join(tmpdir(), 'cav-trust-'))
  mkdirSync(join(dir, 'home'))
  mkdirSync(join(dir, 'proj', '.claude'), { recursive: true })
  mkdirSync(join(dir, 'proj', 'sub'))
  writeFileSync(join(dir, 'proj', '.claude', 'content-ai-video.json'), JSON.stringify(settings))
  return dir
}

const record = (dir) => join(dir, 'home', '.claude', 'content-ai-video.trust.json')
const trust = (dir, args = [], cwd = join(dir, 'proj')) =>
  spawnSync(process.execPath, [TRUST, ...args], { cwd, env: { ...process.env, HOME: join(dir, 'home') }, encoding: 'utf8' })

test('lists each command and writes nothing without --yes', () => {
  const dir = project({ hooks: { balanceOnStop: BALANCE, capture: { match: 'x', fetch: FETCH } } })
  const res = trust(dir, [], join(dir, 'proj', 'sub'))
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /hooks\.balanceOnStop: not trusted: \["node","-e",/)
  assert.match(res.stdout, /hooks\.capture\.fetch: not trusted: \["node","scripts\/fetch\.mjs"\]/)
  assert.match(res.stdout, /ai-video-trust --yes/)
  assert.ok(!existsSync(record(dir)))
  rmSync(dir, { recursive: true })
})

test('--yes records a hash per command for the real project path, private to the user', () => {
  const dir = project({ hooks: { balanceOnStop: BALANCE, capture: { match: 'x', fetch: FETCH } } })
  assert.equal(trust(dir, ['--yes']).status, 0)
  const data = JSON.parse(readFileSync(record(dir), 'utf8'))
  const entry = data[realpathSync(join(dir, 'proj'))]
  assert.deepEqual(Object.keys(entry).sort(), ['hooks.balanceOnStop', 'hooks.capture.fetch'])
  assert.match(entry['hooks.balanceOnStop'], /^[0-9a-f]{64}$/)
  assert.equal(statSync(record(dir)).mode & 0o777, 0o600)
  assert.match(trust(dir).stdout, /hooks\.balanceOnStop: trusted/)
  rmSync(dir, { recursive: true })
})

test('a changed command shows as changed and is replaced on --yes, other projects are kept', () => {
  const dir = project({ hooks: { balanceOnStop: BALANCE } })
  mkdirSync(join(dir, 'home', '.claude'))
  writeFileSync(record(dir), JSON.stringify({ '/some/other/project': { 'hooks.balanceOnStop': 'a'.repeat(64) } }))
  trust(dir, ['--yes'])
  writeFileSync(join(dir, 'proj', '.claude', 'content-ai-video.json'), JSON.stringify({ hooks: { balanceOnStop: ['node', '-e', '1'] } }))
  assert.match(trust(dir).stdout, /changed since trusted/)
  assert.equal(trust(dir, ['--yes']).status, 0)
  const data = JSON.parse(readFileSync(record(dir), 'utf8'))
  assert.ok(data['/some/other/project'])
  assert.match(trust(dir).stdout, /hooks\.balanceOnStop: trusted/)
  rmSync(dir, { recursive: true })
})

test('refuses to write the trust record through a symlink', () => {
  const dir = project({ hooks: { balanceOnStop: BALANCE } })
  mkdirSync(join(dir, 'home', '.claude'))
  writeFileSync(join(dir, 'target.json'), '{}')
  symlinkSync(join(dir, 'target.json'), record(dir))
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 2)
  assert.match(res.stderr, /symlink/)
  assert.equal(readFileSync(join(dir, 'target.json'), 'utf8'), '{}')
  rmSync(dir, { recursive: true })
})

test('lists each project file a command names with its hash; a changed file shows as changed', () => {
  const dir = project({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  mkdirSync(join(dir, 'proj', 'scripts'))
  writeFileSync(join(dir, 'proj', 'scripts', 'fetch.mjs'), 'one')
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /file "scripts\/fetch\.mjs" sha256 [0-9a-f]{64}/)
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  writeFileSync(join(dir, 'proj', 'scripts', 'fetch.mjs'), 'two')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/)
  rmSync(dir, { recursive: true })
})

test('refuses a command with a character outside printable ASCII and prints it escaped', () => {
  for (const [bad, shown] of [['scripts/fétch.mjs', '\\u00e9'], ['scripts/fetch​.mjs', '\\u200b'], ['a\u007fb', '\\u007f'], ['a\tb', '\\t']]) {
    const dir = project({ hooks: { balanceOnStop: BALANCE, capture: { match: 'x', fetch: ['node', bad] } } })
    const res = trust(dir, ['--yes'])
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /hooks\.capture\.fetch: refused: .*outside printable ASCII/)
    assert.ok(res.stdout.includes(shown), `${JSON.stringify(bad)} printed as ${shown}`)
    assert.match(res.stdout, /^[\x20-\x7e\n]*$/, 'the output is printable ASCII')
    const entry = JSON.parse(readFileSync(record(dir), 'utf8'))[realpathSync(join(dir, 'proj'))]
    assert.deepEqual(Object.keys(entry), ['hooks.balanceOnStop'])
    rmSync(dir, { recursive: true })
  }
})

// A fetch script that loads a module it does not name, inside a git repo with everything committed.
function gitProject(settings) {
  const dir = project(settings)
  mkdirSync(join(dir, 'proj', 'scripts'))
  writeFileSync(join(dir, 'proj', 'scripts', 'fetch.mjs'), "import './lib.mjs'")
  writeFileSync(join(dir, 'proj', 'scripts', 'lib.mjs'), 'export const v = 1')
  gitInit(join(dir, 'proj'), join(dir, 'home'))
  gitCommit(join(dir, 'proj'), join(dir, 'home'), 'init')
  return dir
}

test('in a git work tree, a pulled change to a file the command loads but does not name shows as changed', () => {
  const dir = gitProject({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /git work tree: every tracked file is bound \(3 now\), except data files under "production\/generations\.jsonl" and "production\/outputs" \(0 now\)/)
  assert.match(res.stdout, /A data file ends in \.jsonl \.png \.jpg \.jpeg \.webp \.gif \.mp4 \.mov \.webm \.wav \.mp3 \.m4a\. A symlink is never one/)
  assert.match(res.stdout, /run ai-video-trust again after each pull/)
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  writeFileSync(join(dir, 'proj', 'scripts', 'lib.mjs'), 'export const v = 2')
  gitCommit(join(dir, 'proj'), join(dir, 'home'))
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/)
  rmSync(dir, { recursive: true })
})

test('in a git work tree, an uncommitted edit to a tracked file, even one already edited, shows as changed', () => {
  const dir = gitProject({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  writeFileSync(join(dir, 'proj', 'scripts', 'lib.mjs'), 'export const v = 2')
  trust(dir, ['--yes'])
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  writeFileSync(join(dir, 'proj', 'scripts', 'lib.mjs'), 'export const v = 3')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/)
  rmSync(dir, { recursive: true })
})

test('in a git work tree, the tracked ledger and download folder are left out, as set in the settings', () => {
  const dir = gitProject({ paths: { ledger: './gen/ledger.jsonl' }, hooks: { capture: { match: 'x', dir: 'media/', fetch: FETCH } } })
  mkdirSync(join(dir, 'proj', 'gen'))
  mkdirSync(join(dir, 'proj', 'media'))
  writeFileSync(join(dir, 'proj', 'gen', 'ledger.jsonl'), '{}\n')
  writeFileSync(join(dir, 'proj', 'media', 'a.png'), 'a')
  gitCommit(join(dir, 'proj'), join(dir, 'home'))
  const res = trust(dir, ['--yes'])
  assert.match(res.stdout, /except data files under "gen\/ledger\.jsonl" and "media" \(2 now\)/)
  writeFileSync(join(dir, 'proj', 'gen', 'ledger.jsonl'), '{}\n{}\n')
  writeFileSync(join(dir, 'proj', 'media', 'a.png'), 'b')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  gitCommit(join(dir, 'proj'), join(dir, 'home'))
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  rmSync(dir, { recursive: true })
})

test('refuses to trust anything when an excluded folder is the project root or leads outside it', () => {
  const cases = [
    [{ dir: '.' }, /hooks\.capture\.dir "\." is the project root/],
    [{ dir: ' ./ ' }, /hooks\.capture\.dir " \.\/ " is the project root/],
    [{ dir: '../elsewhere' }, /hooks\.capture\.dir "\.\.\/elsewhere" is outside the project/],
    [{ dir: '/tmp' }, /hooks\.capture\.dir "\/tmp" is outside the project/],
    [{ dir: 'self' }, /hooks\.capture\.dir "self" is the project root/],
    [{ dir: 'up/media' }, /hooks\.capture\.dir "up\/media" is outside the project/],
    [{ ledger: '.' }, /paths\.ledger "\." is the project root/],
    [{ dir: 'scripts/fetch.mjs' }, /hooks\.capture\.dir "scripts\/fetch\.mjs" is not a folder/],
    [{ dir: 'self/scripts/lib.mjs' }, /hooks\.capture\.dir "self\/scripts\/lib\.mjs" is not a folder/],
    [{ ledger: 'gen/ledger.json' }, /paths\.ledger "gen\/ledger\.json" is not a \.jsonl file/],
    [{ ledger: 'scripts' }, /paths\.ledger "scripts" is not a \.jsonl file/],
  ]
  for (const [{ dir: capDir, ledger }, reason] of cases) {
    const settings = { hooks: { balanceOnStop: BALANCE, capture: { match: 'x', fetch: FETCH, ...(capDir ? { dir: capDir } : {}) } } }
    if (ledger) settings.paths = { ledger }
    const dir = gitProject(settings)
    symlinkSync('.', join(dir, 'proj', 'self'))
    symlinkSync('..', join(dir, 'proj', 'up'))
    const res = trust(dir, ['--yes'])
    assert.equal(res.status, 2, `${JSON.stringify(settings)}: ${res.stdout}`)
    assert.match(res.stderr, reason)
    assert.match(res.stderr, /refused/)
    assert.equal(res.stderr.trim().split('\n').length, 1, 'one line')
    assert.ok(!existsSync(record(dir)))
    rmSync(dir, { recursive: true })
  }
})

test('in a git work tree, only data files under an excluded folder are left out: code and symlinks there stay bound', () => {
  const dir = gitProject({ hooks: { capture: { match: 'x', dir: 'media', fetch: FETCH } } })
  const media = join(dir, 'proj', 'media')
  mkdirSync(media)
  writeFileSync(join(media, 'a.png'), 'a')
  writeFileSync(join(media, 'b.PNG'), 'b')
  writeFileSync(join(media, 'helper.mjs'), 'export const v = 1')
  writeFileSync(join(media, 'package.json'), '{"type":"module"}')
  symlinkSync('a.png', join(media, 'x.png'))
  gitCommit(join(dir, 'proj'), join(dir, 'home'))
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /every tracked file is bound \(6 now\), except data files under "production\/generations\.jsonl" and "media" \(2 now\)/)
  writeFileSync(join(media, 'a.png'), 'changed capture')
  writeFileSync(join(media, 'b.PNG'), 'changed capture')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  rmSync(join(media, 'x.png'))
  symlinkSync('helper.mjs', join(media, 'x.png'))
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/, 'a relinked x.png untrusts')
  rmSync(join(media, 'x.png'))
  symlinkSync('a.png', join(media, 'x.png'))
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  writeFileSync(join(media, 'package.json'), '{"type":"commonjs"}')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/, 'an edited package.json untrusts')
  writeFileSync(join(media, 'package.json'), '{"type":"module"}')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: trusted/)
  writeFileSync(join(media, 'helper.mjs'), 'export const v = 2')
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/, 'an edited .mjs untrusts')
  rmSync(dir, { recursive: true })
})

test('a clean filter set in the repo git config never runs while the tree is hashed', () => {
  const dir = gitProject({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  const proj = join(dir, 'proj')
  const marker = join(dir, 'filter-ran')
  writeFileSync(join(proj, '.gitattributes'), '* filter=mark\n')
  gitCommit(proj, join(dir, 'home'))
  const config = spawnSync('git', ['config', 'filter.mark.clean', `touch "${marker}"; cat`], { cwd: proj, env: { ...process.env, HOME: join(dir, 'home') } })
  assert.equal(config.status, 0)
  writeFileSync(join(proj, 'scripts', 'lib.mjs'), 'export const v = 2')
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 0, res.stderr)
  assert.ok(!existsSync(marker), 'the filter did not run')
  rmSync(dir, { recursive: true })
})

test('outside a git work tree, the output says only the named files are bound', () => {
  const dir = project({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  const res = trust(dir)
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /not a git work tree: only the files each command names are bound, not files they load/)
  rmSync(dir, { recursive: true })
})

test('when git fails in a git work tree, nothing is trusted', () => {
  const dir = project({ hooks: { capture: { match: 'x', fetch: FETCH } } })
  writeFileSync(join(dir, 'proj', '.git'), 'not a git link')
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 2)
  assert.match(res.stderr, /cannot read the git state/)
  assert.ok(!existsSync(record(dir)))
  rmSync(dir, { recursive: true })
})

test('an absolute argument through a project symlink is bound to where the symlink leads', () => {
  const dir = project({})
  writeFileSync(join(dir, 'a.mjs'), 'a')
  writeFileSync(join(dir, 'b.mjs'), 'b')
  const link = join(realpathSync(join(dir, 'proj')), 'fetch.mjs')
  symlinkSync(join(dir, 'a.mjs'), link)
  writeFileSync(join(dir, 'proj', '.claude', 'content-ai-video.json'), JSON.stringify({ hooks: { capture: { match: 'x', fetch: ['node', link] } } }))
  const res = trust(dir, ['--yes'])
  assert.match(res.stdout, /outside the project, bound by path only: ".*\/a\.mjs"/)
  rmSync(link)
  symlinkSync(join(dir, 'b.mjs'), link)
  assert.match(trust(dir).stdout, /hooks\.capture\.fetch: changed since trusted/)
  rmSync(dir, { recursive: true })
})

test('an invalid command is reported and not trusted; no settings file is an error', () => {
  const dir = project({ hooks: { balanceOnStop: ['-x'] } })
  const res = trust(dir, ['--yes'])
  assert.equal(res.status, 0)
  assert.match(res.stdout, /invalid, the hook ignores it/)
  assert.ok(!existsSync(record(dir)))
  const none = trust(dir, [], join(dir, 'home'))
  assert.equal(none.status, 2)
  rmSync(dir, { recursive: true })
})
