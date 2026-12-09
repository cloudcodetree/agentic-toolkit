// Reads and checks one scenario file. Pure: text in, a scenario or the reason it is refused out.
// It never throws, so the runner can name the file and the reason together.

export const VERBS = ['tap', 'hold', 'drag', 'type', 'expect', 'gone', 'check', 'reload', 'open', 'address', 'back',
  'title', 'key', 'swipe', 'size', 'still', 'focusIn', 'focused', 'announced', 'offline'];

/** Each modifier and the type its value must have. */
const MODIFIERS = { starts: 'boolean', at: 'number', pauseMs: 'number', timeoutMs: 'number', ms: 'number', text: 'string',
  to: 'string', by: 'number', twice: 'boolean', in: 'string', files: 'object' };

/** The fields a scenario file may hold. Anything else is refused, so a misspelt `covers` is caught. */
const FIELDS = ['id', 'title', 'sizes', 'targets', 'covers', 'standin', 'flags', 'steps'];

const NAME = /^[a-z0-9-]+$/;
const TEST_ID = /^[A-Za-z0-9_.:-]+$/;
const DIRECTIONS = ['up', 'down', 'left', 'right'];
/** A Playwright key name with modifiers joined by +. Use Control, not Meta, so a run on a Mac and
 *  on a Linux CI runner press the same key. */
const KEY = /^(?:(?:Control|Meta|Shift|Alt)\+)*[A-Za-z0-9]+$/;
/** The verbs that may look inside one region, named by its test id. */
const SCOPED = ['tap', 'type', 'expect', 'gone'];
/** Where each restricted modifier may appear. */
const ONLY_ON = { at: ['tap', 'swipe'], twice: ['tap'], by: ['drag', 'swipe'], to: ['drag'], ms: ['hold', 'drag'], text: ['type'], files: ['tap'] };

export const CANARY_ID = 'judge-canary';

const refuse = why => ({ ok: false, why });
const isText = value => typeof value === 'string' && value.trim().length > 0;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const subset = (list, allowed) => Array.isArray(list) && list.length > 0 && list.every(v => allowed.includes(v));
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value);

/** True when `label` is a path on the app itself or a full URL on the app's origin. A path starts
 *  with one `/`: `//host` and `/\\host` are read by a browser as another site, so they are refused.
 *  `appOrigins` lists the origin of every target the scenario runs on; a full URL must be each one. */
function opensOnApp(label, appOrigins) {
  if (label.startsWith('/')) {
    if (/^\/[\\/]/.test(label)) return false;
    // The URL parser drops tabs and line breaks, so resolve the path and compare origins.
    const base = 'http://app.invalid';
    try { return new URL(label, base).origin === base; } catch { return false; }
  }
  if (appOrigins.length === 0) return false;
  try {
    const url = new URL(label);
    return ['http:', 'https:'].includes(url.protocol) && appOrigins.every(origin => url.origin === origin);
  } catch { return false; }
}

/** One step: exactly one verb, only the modifiers it may take, each of the right type.
 *  `sizes` names the windows a `size` step may ask for. `appOrigins` are the origins of the
 *  targets the step runs on, for a full URL in `open`. */
export function readStep(raw, index, { sizes = [], appOrigins = [] } = {}) {
  if (!plain(raw)) return refuse(`step ${index} is not an object`);
  const verbs = Object.keys(raw).filter(key => VERBS.includes(key));
  if (verbs.length !== 1) return refuse(`step ${index} names ${verbs.length} verbs, it needs exactly one`);
  const verb = verbs[0];
  const { [verb]: label, ...mods } = raw;
  for (const [key, value] of Object.entries(mods)) {
    if (!(key in MODIFIERS)) return refuse(`step ${index} has an unknown field ${key}`);
    if (typeof value !== MODIFIERS[key]) return refuse(`step ${index}: ${key} must be a ${MODIFIERS[key]}`);
    if (ONLY_ON[key] && !ONLY_ON[key].includes(verb)) return refuse(`step ${index}: ${key} belongs on ${ONLY_ON[key].join(' or ')}`);
  }
  if (verb === 'reload' || verb === 'back') {
    return label === true ? { ok: true, step: { verb, label: '', index, ...mods } } : refuse(`step ${index}: ${verb} must be true`);
  }
  if (verb === 'offline') {
    return typeof label === 'boolean' ? { ok: true, step: { verb, label: label ? 'on' : 'off', index, ...mods } } : refuse(`step ${index}: offline must be true or false`);
  }
  if (!isText(label)) return refuse(`step ${index}: ${verb} needs text`);
  if (verb === 'open' && !opensOnApp(label, appOrigins)) return refuse(`step ${index}: open needs a path starting with a single /, or a full URL on the app's own origin`);
  if (verb === 'address' && !label.startsWith('/')) return refuse(`step ${index}: address needs a path starting with /`);
  if (verb === 'key' && !KEY.test(label)) return refuse(`step ${index}: key needs a key name, like Control+z`);
  if (verb === 'swipe' && !DIRECTIONS.includes(label)) return refuse(`step ${index}: swipe needs a direction (${DIRECTIONS.join(', ')})`);
  if (verb === 'size' && !sizes.includes(label)) return refuse(`step ${index}: size names a window (${sizes.join(', ')})`);
  if (verb === 'focusIn' && !TEST_ID.test(label)) return refuse(`step ${index}: focusIn names a test id`);
  if (verb === 'check' && label.trim().split(/\s+/).length < 4) return refuse(`step ${index}: a check is a sentence of at least four words`);
  if (verb === 'type' && !('text' in mods)) return refuse(`step ${index}: type needs text`);
  if (verb === 'drag' && isText(mods.to) === ('by' in mods)) return refuse(`step ${index}: drag needs to or by, not both`);
  if ('in' in mods && (!SCOPED.includes(verb) || !TEST_ID.test(mods.in))) return refuse(`step ${index}: in names a test id, on ${SCOPED.join(', ')}`);
  if ('at' in mods && (mods.at < 0 || mods.at > 1)) return refuse(`step ${index}: at is between 0 and 1`);
  if ('files' in mods && !(Array.isArray(mods.files) && mods.files.length && mods.files.every(f => isText(f) && !f.startsWith('/') && !f.split(/[\\/]/).includes('..')))) {
    return refuse(`step ${index}: files lists paths inside the e2e folder`);
  }
  return { ok: true, step: { verb, label, index, ...mods } };
}

/** A scenario file's text, read. `fileName` gives its id. `sizes` and `targets` are the names the
 *  project's settings define. `origins` maps each target name to the origin of its app. */
export function readScenario(text, fileName, { sizes = [], targets = ['local'], origins = {} } = {}) {
  let raw;
  try { raw = JSON.parse(text); } catch (error) { return refuse(`not JSON: ${error.message}`); }
  if (!plain(raw)) return refuse('not a JSON object');
  const id = String(fileName).replace(/^.*[\\/]/, '').replace(/\.json$/, '');
  if (raw.id !== id || !NAME.test(id)) return refuse(`id must equal the file name, ${id}, in lower-case letters, digits and dashes`);
  if (id === CANARY_ID) return refuse(`${CANARY_ID} is the runner's own scenario`);
  const unknown = Object.keys(raw).filter(key => !FIELDS.includes(key));
  if (unknown.length) return refuse(`unknown field ${unknown[0]} (a scenario holds ${FIELDS.join(', ')})`);
  if (!isText(raw.title)) return refuse('no title');
  if (!subset(raw.sizes, sizes)) return refuse(`sizes must be among ${sizes.join(', ')}`);
  const scenarioTargets = raw.targets ?? ['local'];
  if (!subset(scenarioTargets, targets)) return refuse(`targets must be among ${targets.join(', ')}`);
  if (raw.covers !== undefined && !(Array.isArray(raw.covers) && raw.covers.length && raw.covers.every(isText))) return refuse('covers lists path globs');
  for (const key of ['standin', 'flags']) {
    if (raw[key] !== undefined && !(plain(raw[key]) && Object.values(raw[key]).every(scalar))) return refuse(`${key} is an object of plain values`);
  }
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) return refuse('no steps');
  const steps = [];
  const appOrigins = scenarioTargets.map(name => origins[name]).filter(Boolean);
  if (appOrigins.length < scenarioTargets.length) appOrigins.length = 0;
  for (let i = 0; i < raw.steps.length; i++) {
    const read = readStep(raw.steps[i], i, { sizes, appOrigins });
    if (!read.ok) return read;
    steps.push(read.step);
  }
  if (!steps.some(step => step.verb === 'check')) return refuse('no check step: a scenario needs at least one');
  return {
    ok: true,
    scenario: {
      id, title: raw.title.trim(), sizes: raw.sizes, targets: scenarioTargets, steps,
      standin: raw.standin ?? {}, flags: raw.flags ?? {}, ...(raw.covers ? { covers: raw.covers } : {}),
    },
  };
}
