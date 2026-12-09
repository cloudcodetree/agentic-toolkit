// Public settings an app build may embed, read from the root .env. Two locks, both needed:
//   1. Only names listed in SHAPES are read. A secret has no line that could reach it.
//   2. Each value must have its name's shape. A secret pasted under a public name stops the build
//      here, named and never echoed, before its bytes reach a bundle anyone can unzip.
// Absent is fine: a build without a value runs without that feature and says so.
// A setting may have one value per environment (PUBLIC_API_URL_PROD) over a shared one.
const fs = require('node:fs');
const path = require('node:path');

/** Each public name and the test its value must pass. Edit this list for the project. */
const SHAPES = {
  PUBLIC_API_URL: (value) => /^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(value),
  PUBLIC_SIGN_IN_CLIENT_ID: (value) => /^[A-Za-z0-9._-]{8,200}$/.test(value),
};

/** Prefixes that only ever start a secret. Built from parts so this file is not secret-shaped. */
const SECRET_PREFIXES = [['sk', 'live'].join('_') + '_', ['sb', 'secret'].join('_') + '_', ['gh', 'p_'].join('')];

const withEnvironments = (shapes, environments) => {
  const out = { ...shapes };
  for (const [name, test] of Object.entries(shapes)) {
    for (const env of environments) out[`${name}_${env.toUpperCase()}`] = test;
  }
  return out;
};

/** The allowed settings present in `envText`, each checked by shape. Throws on a wrong shape. */
function readPublicSettings(envText, { shapes = SHAPES, environments = [] } = {}) {
  const allowed = withEnvironments(shapes, environments);
  const settings = {};
  for (const line of String(envText).split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match || !Object.hasOwn(allowed, match[1])) continue;
    const value = match[2].trim().replace(/^"(.*)"$/, '$1');
    if (!value) continue;
    if (!allowed[match[1]](value) || looksSecret(value)) {
      throw new Error(`${match[1]} in .env is not a public value of the expected shape; refusing to embed it.`);
    }
    settings[match[1]] = value;
  }
  return settings;
}

/** One setting for one environment: its own value over the shared one, and which name it came from. */
function settingFor(settings, name, environment) {
  const own = `${name}_${environment.toUpperCase()}`;
  if (settings[own]) return { value: settings[own], from: own };
  if (settings[name]) return { value: settings[name], from: name };
  return { value: '', from: '' };
}

/** Whether a value is shaped like a secret: a known secret prefix, or a token whose role is not public. */
function looksSecret(value) {
  if (SECRET_PREFIXES.some((prefix) => value.includes(prefix))) return true;
  const parts = value.split('.');
  if (parts.length !== 3 || !parts[0].startsWith('eyJ')) return false;
  try {
    const claims = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return !(claims && ['anon', 'public'].includes(claims.role));
  } catch {
    return false;
  }
}

/** Refuses an extra-config object (from anywhere) that carries a secret-shaped string. */
function refuseSecrets(extra, source = 'the app config') {
  for (const [name, value] of Object.entries(extra)) {
    if (typeof value === 'string' && looksSecret(value)) throw new Error(`${source} returned ${name} shaped like a secret; refusing to embed it.`);
  }
  return extra;
}

/** The root .env's text, or '' when there is none. */
function envText(root = path.resolve(__dirname, '..')) {
  const file = path.join(root, '.env');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

module.exports = { SHAPES, readPublicSettings, settingFor, looksSecret, refuseSecrets, envText };
