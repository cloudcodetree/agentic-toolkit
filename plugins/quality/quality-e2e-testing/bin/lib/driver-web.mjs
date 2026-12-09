// One scenario step on a Playwright page. The only module that calls Playwright's page API, so
// another driver (a phone's) can answer the same verbs and write the same result.json.
import { join } from 'node:path';
import { choose } from './choose.mjs';

const ROLES = ['button', 'tab', 'switch', 'slider', 'textbox', 'link', 'checkbox', 'menuitem'];

/** A mistake in the scenario itself, such as a label that means two things. It becomes a note on
 *  the report, never a bug. */
export class ScenarioError extends Error {}

/** An element can unmount between the visibility read and the hit test, as a closing sheet does.
 *  Without a short timeout the locator waits for it to come back, past the step's own deadline. */
export const HIT_TEST_MS = 500;
const POLL_MS = 250;
const DEFAULT_TIMEOUT_MS = 10_000;
/** How long a drag holds before it moves: long enough for a press-and-hold drag to arm. */
const DRAG_ARM_MS = 350;
const SWIPE_SETTLE_MS = 600;
/** How far a label may move before `still` counts it as moved: browsers round half pixels. */
const PLACE_GRACE = 1;

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function hitTest(locator) {
  return locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (el === top || el.contains(top));
  }, undefined, { timeout: HIT_TEST_MS }).catch(() => false);
}

/** Every match of `label`, measured: tier 0 a control by role and name, 1 by label, 2 by text. */
async function candidates(page, label, starts, region) {
  const root = region ? page.getByTestId(region) : page;
  const name = starts ? new RegExp(`^${escapeRegExp(label)}`) : label;
  const queries = [
    ...ROLES.map(role => ({ tier: 0, locator: root.getByRole(role, { name, exact: !starts }) })),
    { tier: 1, locator: root.getByLabel(name, { exact: !starts }) },
    { tier: 2, locator: root.getByText(name, { exact: !starts }) },
  ];
  const found = [];
  for (const query of queries) {
    for (const locator of await query.locator.all()) {
      const visible = await locator.isVisible().catch(() => false);
      found.push({ locator, tier: query.tier, visible, hit: visible && await hitTest(locator) });
    }
  }
  return found;
}

/** The one element `label` means, polled until `timeoutMs`. An ambiguous label at the deadline is
 *  a ScenarioError; anything else is a failed step. */
export async function find(page, label, starts, timeoutMs, region) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const found = await candidates(page, label, starts, region);
    const chosen = choose(found);
    if ('index' in chosen) return found[chosen.index].locator;
    if (Date.now() > until) {
      throw chosen.ambiguous ? new ScenarioError(`"${label}": ${chosen.why}`) : new Error(`"${label}": ${chosen.why} after ${timeoutMs} ms`);
    }
    await page.waitForTimeout(POLL_MS);
  }
}

async function gone(page, label, starts, timeoutMs, region) {
  const until = Date.now() + timeoutMs;
  while ((await candidates(page, label, starts, region)).some(m => m.visible)) {
    if (Date.now() > until) throw new Error(`"${label}" still visible after ${timeoutMs} ms`);
    await page.waitForTimeout(POLL_MS);
  }
}

/** Polls `test` until it answers true, or throws `why()` at the deadline. */
async function waitUntil(page, test, timeoutMs, why) {
  const until = Date.now() + timeoutMs;
  while (!(await test())) {
    if (Date.now() > until) throw new Error(why());
    await page.waitForTimeout(POLL_MS);
  }
}

async function centre(locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('the element has no box on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function hold(page, locator, ms) {
  const { x, y } = await centre(locator);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** Press, hold until a drag arms, move in 12 steps to `to`'s centre or `by` pixels across, stay
 *  `ms` (a list held at its edge scrolls meanwhile), release. */
async function drag(page, from, to, by, ms = 100) {
  const a = await centre(from);
  const b = to ? await centre(to) : { x: a.x + by, y: a.y };
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.waitForTimeout(DRAG_ARM_MS);
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** A wheel over the window, half a window by default, in the direction the content moves: `up`
 *  wheels down. Half, because a whole window skips past a snapping page. `at` moves the wheel down
 *  the window, off a control at the centre that would take the wheel instead. */
async function swipe(page, direction, at = 0.5, by) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width / 2, height * at);
  const across = by ?? width / 2, down = by ?? height / 2;
  const [dx, dy] = { up: [0, down], down: [0, -down], left: [across, 0], right: [-across, 0] }[direction];
  await page.mouse.wheel(dx, dy);
  await page.waitForTimeout(SWIPE_SETTLE_MS);
}

/** A select takes the option with these words; any other field is filled. */
async function typeInto(field, text) {
  if (await field.evaluate(el => el.tagName === 'SELECT')) await field.selectOption({ label: text });
  else await field.fill(text);
}

/** Where a label comes to rest: its box read every 100 ms until two reads agree. A sheet that has
 *  just closed can still be sliding the page under it. */
async function restingBox(page, locator, timeoutMs) {
  const until = Date.now() + timeoutMs;
  let box = await locator.boundingBox({ timeout: timeoutMs });
  for (;;) {
    await page.waitForTimeout(100);
    const next = await locator.boundingBox({ timeout: timeoutMs });
    if (!box || !next || Math.abs(next.y - box.y) <= PLACE_GRACE || Date.now() > until) return next;
    box = next;
  }
}

const places = new WeakMap();
/** A label stays where it stood the first time this page asked. */
async function still(page, label, starts, timeoutMs) {
  const known = places.get(page) ?? new Map();
  places.set(page, known);
  const name = starts ? new RegExp(`^${escapeRegExp(label)}`) : label;
  const box = await restingBox(page, page.getByText(name, { exact: !starts }).first(), timeoutMs);
  if (!box) throw new Error(`"${label}" has no place on the page`);
  if (!known.has(label)) { known.set(label, box.y); return; }
  const was = known.get(label);
  if (Math.abs(box.y - was) > PLACE_GRACE) throw new Error(`"${label}" moved from ${was} to ${box.y}`);
}

/** The focused element's name (its label, else its words), tag, and the test ids around it. */
const focusNow = page => page.evaluate(() => {
  const el = document.activeElement;
  const ids = [];
  for (let at = el; at; at = at.parentElement) { const id = at.getAttribute?.('data-testid'); if (id) ids.push(id); }
  const name = el?.getAttribute?.('aria-label') || (el?.textContent ?? '').trim().slice(0, 80);
  return { name, ids, tag: el ? el.tagName.toLowerCase() : 'none' };
});

/** A path pattern where `*` stands for one segment. */
const pathPattern = pattern => new RegExp(`^${pattern.split('*').map(escapeRegExp).join('[^/]+')}/?$`);

/** Runs `step` on `page`. `shoot(step)` takes a check's screenshot. `ctx.sizes` holds the windows
 *  a `size` step may ask for; `ctx.filesDir` is where a tap's `files` are found. Throws when the
 *  step fails. */
export async function runStep(page, step, shoot, ctx = {}) {
  const t = step.timeoutMs ?? DEFAULT_TIMEOUT_MS, starts = step.starts === true;
  switch (step.verb) {
    case 'open': await page.goto(step.label); break;
    case 'back': await page.goBack(); break;
    case 'reload': await page.reload(); break;
    case 'address': {
      let last = '';
      await waitUntil(page, async () => pathPattern(step.label).test(last = await page.evaluate(() => location.pathname)), t,
        () => `the address is ${last}, not ${step.label}`);
      break;
    }
    case 'title': {
      let last = '';
      await waitUntil(page, async () => { last = await page.title(); return starts ? last.startsWith(step.label) : last === step.label; }, t,
        () => `the title is "${last}", not "${step.label}"`);
      break;
    }
    case 'tap': {
      const target = await find(page, step.label, starts, t, step.in);
      if (step.files) {
        const paths = step.files.map(file => join(ctx.filesDir ?? '.', file));
        page.once('filechooser', chooser => chooser.setFiles(paths).catch(() => {}));
      }
      if (step.at === undefined) await target.click(step.twice ? { clickCount: 2 } : undefined);
      else { const { box } = await centre(target); await page.mouse.click(box.x + box.width * step.at, box.y + box.height / 2); }
      break;
    }
    case 'hold': await hold(page, await find(page, step.label, starts, t), step.ms ?? 300); break;
    case 'drag': await drag(page, await find(page, step.label, starts, t), step.to ? await find(page, step.to, starts, t) : null, step.by, step.ms); break;
    case 'type': await typeInto(await find(page, step.label, starts, t, step.in), step.text); break;
    case 'expect': await find(page, step.label, starts, t, step.in); break;
    case 'gone': await gone(page, step.label, starts, t, step.in); break;
    case 'still': await still(page, step.label, starts, t); break;
    case 'check': await shoot(step); break;
    case 'key': await page.keyboard.press(step.label); break;
    case 'swipe': await swipe(page, step.label, step.at, step.by); break;
    case 'size': {
      const size = ctx.sizes?.[step.label];
      if (!size) throw new ScenarioError(`no size named ${step.label}`);
      await page.setViewportSize({ width: size.width, height: size.height });
      break;
    }
    case 'offline': await page.context().setOffline(step.label === 'on'); break;
    case 'focusIn': {
      let last = null;
      await waitUntil(page, async () => (last = await focusNow(page)).ids.includes(step.label), t,
        () => `focus is on ${last?.tag} "${last?.name}", outside "${step.label}" (inside: ${last?.ids.join(', ') || 'nothing marked'})`);
      break;
    }
    case 'focused': {
      let last = null;
      await waitUntil(page, async () => { last = await focusNow(page); return starts ? last.name.startsWith(step.label) : last.name === step.label; }, t,
        () => `focus is on ${last?.tag} "${last?.name}", not "${step.label}"`);
      break;
    }
    case 'announced': {
      let heard = [];
      await waitUntil(page, async () => {
        heard = await page.evaluate(() => [...document.querySelectorAll('[aria-live]:not([aria-live="off"])')]
          .map(el => (el.textContent ?? '').trim()).filter(Boolean));
        return heard.some(said => said.includes(step.label));
      }, t, () => `no live region holds "${step.label}" (they hold: ${heard.map(said => `"${said.slice(0, 60)}"`).join(', ') || 'nothing'})`);
      break;
    }
    default: throw new ScenarioError(`unknown verb ${step.verb}`);
  }
  if (step.pauseMs) await page.waitForTimeout(step.pauseMs);
}
