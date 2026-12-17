// The project's e2e settings: .claude/quality-e2e-testing.json merged over the defaults below.
// Every bin script finds the project from its working directory and reads its settings here.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { isInside, realOf } from './safe-write.mjs';

export const CONFIG_FILE = '.claude/quality-e2e-testing.json';

export const DEFAULTS = Object.freeze({
  appName: 'the app',
  dir: 'e2e',
  port: 4173,
  baseRef: 'origin/main',
  sourceGlobs: ['src/**'],
  locale: 'en-US',
  sizes: {
    phone: { width: 390, height: 844, touch: true },
    landscape: { width: 844, height: 390, touch: true },
    tablet: { width: 1194, height: 834, touch: true },
    medium: { width: 800, height: 1000 },
    wide: { width: 1440, height: 900 },
  },
  targets: { local: { serve: 'dist', build: 'npm run build' } },
  browserArgs: ['--mute-audio'],
  permissions: [],
  initScripts: [],
  standin: '',
  buildMark: null,
  timeoutMs: 240_000,
  canary: {
    size: '',
    steps: [],
    falseSentence: 'A large red banner reading TEST CANARY runs across the top of the screen',
    rule: { sentence: 'Nothing on this screen overlaps or covers other content', inject: 'overlap' },
  },
  judge: { model: 'sonnet', jobs: 4, rules: 'judge-rules.md', timeoutMs: 300_000 },
});

const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** The project root: the nearest folder up from `start` that holds the settings file, else the
 *  nearest that holds package.json or .git, else `start` itself. */
export function findProject(start = process.cwd()) {
  const from = resolve(start);
  for (const marker of [CONFIG_FILE, 'package.json', '.git']) {
    for (let dir = from; ; dir = dirname(dir)) {
      if (existsSync(join(dir, marker))) return dir;
      if (dirname(dir) === dir) break;
    }
  }
  return from;
}

/** `own` over `base`, one level into canary, canary.rule and judge. Sizes and targets replace the
 *  defaults whole, so a project lists only the windows and targets it uses. */
export function merge(base, own) {
  const out = { ...base, ...own };
  for (const key of ['canary', 'judge']) {
    if (plain(own[key])) out[key] = { ...base[key], ...own[key] };
  }
  if (plain(own.canary?.rule)) out.canary.rule = { ...base.canary.rule, ...own.canary.rule };
  return out;
}

/** What is wrong with a merged config, as a list of sentences. Empty when it can be used. */
export function problemsOf(config) {
  const problems = [];
  if (!plain(config.sizes) || !Object.keys(config.sizes).length) problems.push('sizes must name at least one window');
  for (const [name, size] of Object.entries(config.sizes ?? {})) {
    if (!/^[a-z0-9-]+$/.test(name)) problems.push(`size ${name}: use lower-case letters, digits and dashes`);
    if (!(size?.width > 0 && size?.height > 0)) problems.push(`size ${name} needs a width and a height`);
  }
  if (!plain(config.targets) || !Object.keys(config.targets).length) problems.push('targets must name at least one target');
  for (const [name, target] of Object.entries(config.targets ?? {})) {
    if (!target?.serve === !target?.baseURL) problems.push(`target ${name} needs serve (a built folder) or baseURL, not both`);
  }
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) problems.push('port must be a port number');
  if (!['overlap', 'divider'].includes(config.canary?.rule?.inject)) problems.push('canary.rule.inject is overlap or divider');
  if (config.canary?.size && !(config.canary.size in (config.sizes ?? {}))) problems.push(`canary.size ${config.canary.size} is not a size`);
  if (!Array.isArray(config.sourceGlobs)) problems.push('sourceGlobs is a list of globs');
  return problems;
}

/** Each target's app origin: the local server for a built folder, else the origin of its baseURL.
 *  A target whose baseURL is not a URL has none. */
export function targetOrigins(config) {
  const origins = {};
  for (const [name, target] of Object.entries(config.targets)) {
    try { origins[name] = target.serve ? `http://127.0.0.1:${config.port}` : new URL(target.baseURL).origin; } catch { /* no origin */ }
  }
  return origins;
}

/** The project's settings with absolute paths filled in. Throws on a file that is not JSON or a
 *  setting that cannot work, naming the file. */
export function loadConfig(root = findProject(), env = process.env) {
  const file = join(root, CONFIG_FILE);
  let own = {};
  if (existsSync(file)) {
    try { own = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { throw new Error(`${CONFIG_FILE} is not JSON: ${error.message}`); }
    if (!plain(own)) throw new Error(`${CONFIG_FILE} must hold one JSON object`);
  }
  const config = merge(structuredClone(DEFAULTS), own);
  const problems = problemsOf(config);
  if (problems.length) throw new Error(`${CONFIG_FILE}: ${problems.join('; ')}`);
  const e2eDir = resolve(root, config.dir);
  // The settings file comes with the repository, so its folder must stay inside the project, real
  // paths compared. A folder outside is set only by the person running: E2E_OUT or an argument.
  const realE2e = realOf(e2eDir);
  if (!realE2e || !isInside(realOf(root), realE2e)) throw new Error(`${CONFIG_FILE}: dir ${config.dir} is outside the project, through a link or a path. Point it at a folder inside the project`);
  const out = env.E2E_OUT ? resolve(root, env.E2E_OUT) : join(e2eDir, 'out', 'run');
  const canarySize = config.canary.size || ('phone' in config.sizes ? 'phone' : Object.keys(config.sizes)[0]);
  return {
    ...config,
    root,
    configFound: existsSync(file),
    e2eDir,
    scenarioDir: env.E2E_SCENARIO_DIR ? resolve(root, env.E2E_SCENARIO_DIR) : join(e2eDir, 'scenarios'),
    outDir: out,
    port: Number(env.E2E_PORT) || config.port,
    canary: { ...config.canary, size: canarySize },
    inE2e: path => (isAbsolute(path) ? path : join(e2eDir, path)),
  };
}
