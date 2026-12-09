// Shared test helpers: git fixtures, and a PATH that has node and python3 but no git.
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'

function git(dir, home, args) {
  const env = { ...process.env, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  const res = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`)
}

/**
 * Make dir a git repo with a local identity. home stands in for the user's home, so no global config
 * applies. The fixture's home, its no-git PATH folder and the marker file stay out of every commit.
 */
export function gitInit(dir, home) {
  git(dir, home, ['init', '-q'])
  git(dir, home, ['config', 'user.email', 'test@example.test'])
  git(dir, home, ['config', 'user.name', 'Test'])
  git(dir, home, ['config', 'commit.gpgsign', 'false'])
  mkdirSync(join(dir, '.git', 'info'), { recursive: true })
  appendFileSync(join(dir, '.git', 'info', 'exclude'), '/home/\n/nogit-bin/\n/ran\n')
}

/** Stage every file and commit, as a pull that lands new commits would. */
export function gitCommit(dir, home, message = 'change') {
  git(dir, home, ['add', '-A'])
  git(dir, home, ['commit', '-q', '-m', message])
}

/** A PATH with node and python3 and nothing else, so git is missing. */
export function pathWithoutGit(dir) {
  const bin = join(dir, 'nogit-bin')
  mkdirSync(bin)
  const python = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim()
  symlinkSync(process.execPath, join(bin, 'node'))
  symlinkSync(python, join(bin, 'python3'))
  return bin
}
