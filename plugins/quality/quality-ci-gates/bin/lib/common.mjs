// Shared plumbing for the gate-* scripts: arguments, the project's settings, git, path patterns.
// Node built-ins only, so a copy of bin/ runs anywhere Node 18 or later does.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const CONFIG_FILE = '.claude/quality-ci-gates.json';
export const ZERO = '0'.repeat(40);

/** Every setting with its default. A project's file changes only the keys it names. */
export const DEFAULTS = {
  main_branch: 'main',
  remote: 'origin',
  secrets: { enabled: true, extra_patterns: [], allow_paths: [], allow: [] },
  content: {
    forbidden_paths: ['CLAUDE.local.md', '.claude/settings.local.json'],
    rules: [],
    presets: [],
    skip_paths: [],
    denylist_file: '',
    denylist_allow: [],
  },
  message: { strip_ai_attribution: false, require_trailer: [], together: [] },
  headers: {
    text: '',
    lines: 5,
    extensions: ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'sh', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'php'],
    skip_paths: ['node_modules/*', '*/node_modules/*', 'vendor/*', 'third_party/*'],
  },
  licences: {
    allow: ['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'BSL-1.0', 'Zlib', 'Unlicense',
      'CC0-1.0', 'Python-2.0', 'BlueOak-1.0.0'],
    exceptions: {},
    include_dev: false,
  },
  ratchets: [],
  ratchet_dir: '.claude/ratchets',
  mutation: {
    tests: ['test-*.mjs', '*.test.mjs', 'test-*.sh'],
    shared: ['package-lock.json'],
    timeout_seconds: 180,
  },
  pre_commit: { commands: [] },
  pre_push: { commands: [], commands_when: [], link_dirs: ['node_modules'], jobs: 4 },
  review: {
    enabled: true,
    model: 'sonnet',
    strong_model: 'opus',
    strong_paths: [],
    prompt_file: '',
    skip_docs_only: true,
    governance_paths: ['CLAUDE.md', 'AGENTS.md', '.claude/*', '.githooks/*', '.github/*'],
    block_on: ['fail'],
    max_diff_chars: 200000,
    timeout_minutes: 20,
  },
  autopush: { enabled: false, delay_minutes: 15 },
  worktree: {
    branch_prefix: 'worktree-',
    folder: '.claude/worktrees',
    link: [],
    session_start: false,
    sweep_idle_hours: 12,
    clear_after_land: [],
    main_checkout_commits: 'allow',
    watch_paths: ['CLAUDE.md', '.claude/*', '.githooks/*'],
  },
  dep_merge: { ecosystems: ['npm_and_yarn'], groups: ['npm-minor-and-patch'], hold_packages: [], hold_install_scripts: true },
  doctor: { tools: [], claude_version_file: '' },
  ci_pause: { keep: [] },
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The defaults with the project's values laid over them. A value of the wrong type keeps its default. */
export function mergeSettings(defaults, given, warn, at = '') {
  if (!isObject(given)) return defaults;
  const out = { ...defaults };
  for (const [key, value] of Object.entries(given)) {
    const name = at ? `${at}.${key}` : key;
    const base = defaults[key];
    if (base === undefined) { out[key] = value; continue; }
    if (isObject(base)) {
      if (isObject(value)) out[key] = mergeSettings(base, value, warn, name);
      else warn(`${name} should be an object: the default is kept`);
    } else if (Array.isArray(base) !== Array.isArray(value) || typeof base !== typeof value) {
      warn(`${name} should be ${Array.isArray(base) ? 'a list' : `a ${typeof base}`}: the default is kept`);
    } else out[key] = value;
  }
  return out;
}

/** The project's settings. `file` overrides where they are read from (CI reads the base branch's copy).
 *  No file means the defaults. A file that is there but cannot be read, is empty, or holds a value of
 *  the wrong type throws: the defaults run no checks, so falling back to them would pass a gate on a
 *  file someone broke. `_given` is the file's own object, before the defaults are laid under it. */
export function loadConfig(repo, file) {
  const at = file ? path.resolve(file) : path.join(repo, CONFIG_FILE);
  const name = file ? at : CONFIG_FILE;
  if (!existsSync(at)) return { ...structuredClone(DEFAULTS), _file: null, _text: '', _given: {} };
  const text = readFileSync(at, 'utf8');
  const broken = (why) => new Error(`${name} ${why}: fix it, a gate does not run on settings it cannot read`);
  if (!text.trim()) throw broken('is empty');
  let given;
  try { given = JSON.parse(text); } catch (error) { throw broken(`cannot be read (${error.message})`); }
  if (!isObject(given)) throw broken('should hold one JSON object');
  const problems = [];
  const merged = mergeSettings(structuredClone(DEFAULTS), given, (m) => problems.push(m.replace(/: the default is kept$/, '')));
  if (problems.length) throw broken(`has a wrong value (${problems.join('; ')})`);
  return { ...merged, _file: at, _text: text, _given: given };
}

/** Flags and positional words. `values` names the flags that take a value. */
export function parseArgs(argv, values = []) {
  const flags = {}; const words = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [name, inline] = a.slice(2).split(/=(.*)/s);
      if (values.includes(name)) flags[name] = inline ?? argv[++i];
      else flags[name] = true;
    } else words.push(a);
  }
  return { flags, words };
}

/** The environment with git's per-repository variables removed. A hook exports GIT_DIR and
 *  GIT_INDEX_FILE, and a git call aimed at another tree would otherwise act on this one. */
export function cleanGitEnv(extra = {}) {
  const env = { ...process.env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_QUARANTINE_PATH', 'GIT_NAMESPACE', 'GIT_CEILING_DIRECTORIES']) delete env[name];
  return { ...env, ...extra };
}

/** Runs git. Returns { ok, code, out, err }; `out` is a string unless `buffer` is set. */
export function git(repo, args, { buffer = false, env, input, cwd } = {}) {
  const done = spawnSync('git', repo ? ['-C', repo, ...args] : args, {
    cwd, env: env ?? process.env, input, maxBuffer: 1 << 30, encoding: buffer ? 'buffer' : 'utf8',
  });
  return { ok: done.status === 0, code: done.status, out: done.stdout ?? '', err: String(done.stderr ?? '') };
}

/** git's output, or throws with git's own message. */
export function gitOut(repo, args, opts) {
  const r = git(repo, args, opts);
  if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err.trim() || `exit ${r.code}`}`);
  return opts?.buffer ? r.out : r.out.replace(/\n$/, '');
}

/** The top of the checkout `dir` is in, or null. */
export function repoRoot(dir = process.cwd()) {
  const r = git(null, ['rev-parse', '--show-toplevel'], { cwd: dir });
  return r.ok ? r.out.trim() : null;
}

/** Where a checkout's git files are: its own folder, the shared one, and whether it is the main checkout. */
export function checkoutInfo(repo) {
  const own = gitOut(repo, ['rev-parse', '--path-format=absolute', '--git-dir']);
  const common = gitOut(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return { gitDir: own, commonDir: common, isMain: own === common, mainCheckout: path.dirname(common) };
}

/** A path pattern as a test. `*` crosses folders. A pattern with no slash matches the file name in any folder. */
export function patternTest(pattern) {
  const body = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  const re = new RegExp(`^${body}$`);
  return pattern.includes('/') ? (p) => re.test(p) : (p) => re.test(p.slice(p.lastIndexOf('/') + 1));
}

/** A list of patterns, with `!pattern` exceptions, as one test. */
export function matcher(patterns = []) {
  const yes = patterns.filter((p) => !p.startsWith('!')).map(patternTest);
  const no = patterns.filter((p) => p.startsWith('!')).map((p) => patternTest(p.slice(1)));
  return (p) => yes.some((t) => t(p)) && !no.some((t) => t(p));
}

/** A regular expression from settings, or throws a message that names it. */
export function regex(source, name, flags = '') {
  try { return new RegExp(source, flags); } catch (error) { throw new Error(`the pattern '${name}' cannot be read: ${error.message}`); }
}

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Writes lines with a tag: `[tag] text`. */
export const sayer = (tag) => (text) => process.stdout.write(`[${tag}] ${text}\n`);

/** Runs a script's main and turns a thrown error into exit 2, the "could not judge" code. */
export async function main(tag, fn) {
  try {
    const code = await fn();
    process.exitCode = typeof code === 'number' ? code : 0;
  } catch (error) {
    process.stdout.write(`[${tag}] ${error.message}\n`);
    process.exitCode = 2;
  }
}
