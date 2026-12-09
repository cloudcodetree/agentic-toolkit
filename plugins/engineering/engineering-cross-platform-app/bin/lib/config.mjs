// Project root and settings for every xplat-* script.
// Settings live in .claude/engineering-cross-platform-app.json. Every key has a default, so a
// project with no file still gets the layout the plugin's template writes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const SETTINGS_FILE = join('.claude', 'engineering-cross-platform-app.json');

export const DEFAULTS = Object.freeze({
  apps: ['apps/mobile', 'apps/desktop', 'apps/web'],
  hostDir: 'host',
  libs: ['libs/core', 'libs/host', 'libs/services', 'libs/ui', 'libs/i18n'],
  sourceExtensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'],
  skipDirs: ['node_modules', 'dist', 'build', 'tests', '__tests__'],
  boundaries: [
    {
      files: 'libs',
      forbidPaths: ['apps/'],
      why: 'shared code never reaches into an app',
    },
    {
      files: 'libs/core',
      forbidImports: ['^@platform/', '^react', '^react-native', '^expo', '^electron', '^@tauri-apps/', '^@capacitor/'],
      why: 'the core is plain logic: no platform, no UI framework',
    },
    {
      files: 'libs/ui',
      forbidImports: ['^@platform/'],
      forbidText: ['Platform\\.OS', 'process\\.platform', 'navigator\\.userAgent'],
      why: 'a screen asks a capability flag from its services, never the platform',
    },
  ],
  environments: 'config/environments.json',
  i18n: {
    locales: 'libs/i18n/locales',
    source: 'en',
    roots: [
      { dir: 'libs/ui/src', namespace: 'ui' },
      { dir: 'libs/services/src', namespace: 'services' },
      { dir: 'apps', namespace: 'app' },
    ],
    budgets: null,
    keep: [],
    allow: [],
    lengthFlag: 2.5,
  },
  android: {
    permissionsAllow: 'config/android-permissions.allow',
    pageSize: 16384,
    privacyPage: null,
  },
  generated: {},
  bundleScan: { forbid: [], secretPrefixes: null },
  release: {
    ref: 'origin/main',
    shipIgnore: ['docs/', '.claude/', '.github/'],
    versionFiles: [{ file: 'package.json', path: 'version' }],
    buildNumberOffset: 0,
  },
});

/** The project: the nearest folder upward holding the settings file, else a .git, else `start`. */
export function findRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, SETTINGS_FILE))) return dir;
    if (existsSync(join(dir, '.git'))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
}

const isPlain = (value) => value && typeof value === 'object' && !Array.isArray(value);

/** Defaults with the project's file over them, one level of nesting merged. */
export function loadSettings(root) {
  const file = join(root, SETTINGS_FILE);
  let own = {};
  if (existsSync(file)) {
    try {
      own = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`${SETTINGS_FILE} is not JSON: ${error.message}`);
    }
  }
  const merged = {};
  for (const key of new Set([...Object.keys(DEFAULTS), ...Object.keys(own)])) {
    const base = DEFAULTS[key];
    const mine = own[key];
    merged[key] = isPlain(base) && isPlain(mine) ? { ...base, ...mine } : mine === undefined ? base : mine;
  }
  merged.fromFile = existsSync(file);
  return merged;
}

/** Reads `--name value` and `--flag` options; the rest stay positional. */
export function parseArgs(argv, flags = []) {
  const options = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { rest.push(arg); continue; }
    const name = arg.slice(2);
    if (name.includes('=')) {
      const [key, ...value] = name.split('=');
      options[key] = value.join('=');
    } else if (flags.includes(name)) options[name] = true;
    else {
      if (i + 1 >= argv.length) throw new Error(`--${name} needs a value`);
      const value = argv[++i];
      options[name] = name in options ? [].concat(options[name], value) : value;
    }
  }
  return { options, rest };
}

/** Runs `main` and turns a thrown error into one tagged line and exit 2. */
export async function run(tag, main) {
  try {
    const code = await main();
    process.exitCode = code ?? 0;
  } catch (error) {
    console.error(`[${tag}] ${error.message}`);
    process.exitCode = 2;
  }
}
