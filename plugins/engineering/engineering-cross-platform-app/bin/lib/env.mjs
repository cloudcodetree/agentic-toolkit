// The environments table (dev, beta, prod and any others): each one's app id, name, link scheme and
// hosts, so every environment installs beside the others with its own data and sign-in redirects.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { findRoot, loadSettings, parseArgs, run } from './config.mjs';
import { safeWrite, trustedPlace } from './safe-write.mjs';
import { openZip } from './zip.mjs';

export const STAMP = '.xplat-env';
const APP_ID = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const SCHEME = /^[a-z][a-z0-9+.-]*$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

export function loadTable(root, settings) {
  const file = join(root, settings.environments);
  if (!existsSync(file)) throw new Error(`no environments file at ${settings.environments}`);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${settings.environments} is not JSON: ${error.message}`);
  }
}

/** Every way the table fails the rules, one sentence each; [] when it is sound. */
export function validateTable(table) {
  const problems = [];
  const envs = table?.environments;
  if (!envs || typeof envs !== 'object' || !Object.keys(envs).length) return ['the table has no "environments" object'];
  if (!table.variable || !/^[A-Z][A-Z0-9_]*$/.test(table.variable)) problems.push('"variable" must name an environment variable, such as APP_ENV');
  if (!Object.hasOwn(envs, table.default)) problems.push(`"default" is "${table.default}", which is not an environment`);
  if (!Object.hasOwn(envs, 'prod')) problems.push('there is no "prod" environment');
  const seen = { appId: new Map(), name: new Map(), scheme: new Map() };
  for (const [env, entry] of Object.entries(envs)) {
    if (!/^[a-z][a-z0-9-]*$/.test(env)) problems.push(`"${env}" is not a lowercase environment name`);
    if (!APP_ID.test(entry.appId ?? '')) problems.push(`${env}: appId "${entry.appId}" is not a reverse-domain id (letters, digits and _ per part, no hyphens)`);
    if (!entry.name) problems.push(`${env}: no name`);
    if (!SCHEME.test(entry.scheme ?? '')) problems.push(`${env}: scheme "${entry.scheme}" is not a lowercase URL scheme`);
    if (entry.iconBackground != null && !COLOR.test(entry.iconBackground)) problems.push(`${env}: iconBackground must be #rrggbb or null`);
    if (entry.hosts !== undefined && !Array.isArray(entry.hosts)) problems.push(`${env}: hosts must be a list`);
    for (const field of ['appId', 'name', 'scheme']) {
      const value = entry[field];
      if (!value) continue;
      if (seen[field].has(value)) problems.push(`${env} and ${seen[field].get(value)} share the ${field} "${value}": they would install over each other`);
      else seen[field].set(value, env);
    }
  }
  return problems;
}

/** The environment a build is for: the one named, else the variable's, else `fallback`, else the
 *  table's default. An unknown name stops the build: nothing falls back to another environment. */
export function pickEnvironment(table, { named = '', fromEnv = '', fallback = '' } = {}) {
  const chosen = named || fromEnv || fallback || table.default;
  if (!Object.hasOwn(table.environments, chosen)) {
    throw new Error(`"${chosen}" is not an environment: ${Object.keys(table.environments).join(', ')}`);
  }
  return chosen;
}

export function identity(table, env) {
  const entry = table.environments[pickEnvironment(table, { named: env })];
  return {
    environment: env,
    appId: entry.appId,
    name: entry.name,
    scheme: entry.scheme,
    iconBackground: entry.iconBackground ?? null,
    hosts: entry.hosts ?? [],
    desktopId: `${entry.appId}${table.desktopIdSuffix ?? '.desktop'}`,
    file: entry.name.replaceAll(' ', '-'),
  };
}

const at = (object, path) => path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), object);

/** What keeps an embedded app config from being `env`'s app, one line each. */
export function checkEmbeddedConfig(config, table, env, envField = 'extra.environment') {
  const { appId } = identity(table, env);
  const problems = [];
  const ids = [['android.package', at(config, 'android.package')], ['ios.bundleIdentifier', at(config, 'ios.bundleIdentifier')], ['appId', config.appId]]
    .filter(([, value]) => value !== undefined);
  if (!ids.length) problems.push('the config names no app id (android.package, ios.bundleIdentifier or appId)');
  for (const [field, value] of ids) if (value !== appId) problems.push(`its ${field} is ${value}, not ${appId}`);
  const named = at(config, envField);
  if (named !== env) problems.push(`its ${envField} is ${named}, not ${env}`);
  return problems;
}

const CONFIG_ENTRIES = ['assets/app.config', 'base/assets/app.config'];

/** The app config a built artifact embeds: a JSON file, or an entry inside an APK, AAB or zip. */
export function readArtifactConfig(path, entry) {
  if (path.endsWith('.json')) return JSON.parse(readFileSync(path, 'utf8'));
  const zip = openZip(path);
  const name = entry ?? CONFIG_ENTRIES.find((candidate) => zip.entries.has(candidate));
  if (!name || !zip.entries.has(name)) throw new Error(`${basename(path)} has no ${entry ?? CONFIG_ENTRIES.join(' or ')}`);
  return JSON.parse(zip.read(name).toString('utf8'));
}

/** The files a pattern names: a path, or a folder then `*` and a suffix (`assets/*.png`). */
function expand(root, pattern) {
  const star = pattern.indexOf('*');
  if (star === -1) return existsSync(join(root, pattern)) ? [pattern] : [];
  const folder = dirname(pattern);
  const [head, tail] = basename(pattern).split('*');
  const full = join(root, folder);
  if (!existsSync(full) || !statSync(full).isDirectory()) return [];
  return readdirSync(full).filter((name) => name.startsWith(head) && name.endsWith(tail)).sort().map((name) => join(folder, name));
}

/** A short hash of every input's path and bytes: when it moves, the generated project is stale. */
export function configDigest(root, inputs) {
  const hash = createHash('sha256');
  const files = [...new Set(inputs.flatMap((pattern) => expand(root, pattern)))].sort();
  for (const file of files) hash.update(`${file}\0`).update(readFileSync(join(root, file))).update('\0');
  return { digest: hash.digest('hex').slice(0, 16), files };
}

/** Why the generated folder must be made again, or '' when it is current. */
export function staleReason(dir, env, digest) {
  const stamp = join(dir, STAMP);
  if (!existsSync(dir)) return 'it does not exist';
  if (!existsSync(stamp)) return 'it carries no stamp';
  const [stampedEnv, stampedDigest] = readFileSync(stamp, 'utf8').trim().split('\n');
  if (stampedEnv !== env) return `it was generated for ${stampedEnv}, not ${env}`;
  if (stampedDigest !== digest) return 'an input changed since it was generated';
  return '';
}

/** Writes the stamp in `dir`. Inside `project`, no folder from the project down may be a link;
 *  outside it, `dir` must be a real folder with no link on the way (see trustedPlace). */
export function writeStamp(dir, env, digest, project) {
  const place = trustedPlace(project, dir);
  safeWrite(join(place.dir, STAMP), `${env}\n${digest}\n`, { root: place.root });
}

export function inputsFor(root, settings, dir, given) {
  if (given) return String(given).split(',').map((s) => s.trim()).filter(Boolean);
  const key = relative(root, dir);
  const inputs = settings.generated?.[key];
  if (!inputs) throw new Error(`no inputs for ${key}: pass --inputs, or list them under "generated" in the settings file`);
  return inputs;
}

const USAGE = `usage: xplat-env table
       xplat-env pick [--env <name>] [--default <name>]
       xplat-env get <env> [appId|name|scheme|desktopId|file|hosts]
       xplat-env artifact <apk|aab|zip|json> --env <name> [--entry <path>] [--field extra.environment]
       xplat-env stale <generated dir> --env <name> [--inputs a,b/*.png]
       xplat-env stamp <generated dir> --env <name> [--inputs a,b/*.png]`;

export async function main(argv) {
  await run('env', () => {
    const { options, rest: [command, ...args] } = parseArgs(argv);
    const root = findRoot();
    const settings = loadSettings(root);
    const table = loadTable(root, settings);
    if (command === 'table') {
      const problems = validateTable(table);
      for (const problem of problems) console.error(`[env] ${problem}`);
      if (problems.length) return 1;
      for (const env of Object.keys(table.environments)) {
        const id = identity(table, env);
        console.log(`[env] ${env.padEnd(6)} ${id.appId}  "${id.name}"  ${id.scheme}://`);
      }
      return 0;
    }
    if (command === 'pick') {
      const fromEnv = process.env[table.variable] ?? '';
      const chosen = pickEnvironment(table, { named: options.env, fromEnv, fallback: options.default });
      if (options.env && fromEnv && fromEnv !== chosen) console.error(`[env] --env ${chosen} wins over ${table.variable}=${fromEnv}`);
      console.log(chosen);
      return 0;
    }
    if (command === 'get') {
      const id = identity(table, args[0]);
      const field = args[1];
      if (field && !Object.hasOwn(id, field)) throw new Error(`no field "${field}": ${Object.keys(id).join(', ')}`);
      console.log(field ? [].concat(id[field]).join('\n') : JSON.stringify(id, null, 2));
      return 0;
    }
    if (command === 'artifact') {
      if (!args[0] || !options.env) throw new Error(USAGE);
      const problems = checkEmbeddedConfig(readArtifactConfig(args[0], options.entry), table, options.env, options.field);
      for (const problem of problems) console.error(`[env] ${basename(args[0])}: ${problem}`);
      if (problems.length) return 1;
      console.log(`[env] PASS: ${basename(args[0])} is the ${options.env} app`);
      return 0;
    }
    if (command === 'stale' || command === 'stamp') {
      if (!args[0] || !options.env) throw new Error(USAGE);
      const dir = resolve(args[0]);
      pickEnvironment(table, { named: options.env });
      const { digest } = configDigest(root, inputsFor(root, settings, dir, options.inputs));
      if (command === 'stamp') {
        writeStamp(dir, options.env, digest, root);
        console.log(`[env] stamped ${relative(root, dir)} for ${options.env} (${digest})`);
        return 0;
      }
      const reason = staleReason(dir, options.env, digest);
      console.log(reason ? `[env] generate ${relative(root, dir)} again: ${reason}` : `[env] ${relative(root, dir)} is current`);
      return reason ? 0 : 1;
    }
    throw new Error(USAGE);
  });
}
