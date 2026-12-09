// The web driver against a stand-in page that answers like Playwright: a locator whose element
// has gone waits for it to come back, 15 s unless the call names a timeout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIT_TEST_MS, hitTest, runStep, ScenarioError } from '../bin/lib/driver-web.mjs';

const PLAYWRIGHT_WAIT_MS = 15_000;

/** A locator for one element; `gone` makes evaluate wait as Playwright does for a detached one. */
function locator({ visible = true, hit = true, gone = false } = {}) {
  const state = { clicks: 0, filled: null };
  return {
    state,
    async isVisible() { return visible; },
    evaluate(_fn, _arg, options) {
      if (!gone) return Promise.resolve(hit);
      // A ref'd timer, as Playwright's open connection holds the process: on Node 22 an unref'd one
      // leaves the loop empty, and the runner cancels the test.
      return new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout exceeded')), options?.timeout ?? PLAYWRIGHT_WAIT_MS));
    },
    async boundingBox() { return { x: 0, y: 0, width: 10, height: 10 }; },
    async click(options) { state.clicks += options?.clickCount ?? 1; },
    async fill(text) { state.filled = text; },
  };
}

/** A page where `byRole` (buttons only), `byLabel` and `byText` map a name to its locators. */
function page({ byRole = {}, byLabel = {}, byText = {} } = {}) {
  const query = map => name => ({ all: async () => (typeof name === 'string' ? map[name] ?? [] : []) });
  const self = {
    waits: 0,
    getByRole: (role, { name }) => query(role === 'button' ? byRole : {})(name),
    getByLabel: query(byLabel),
    getByText: query(byText),
    getByTestId: () => self,
    async waitForTimeout() { self.waits++; },
    viewportSize: () => ({ width: 390, height: 844 }),
    async setViewportSize(size) { self.size = size; },
  };
  return self;
}

test('the hit test gives up quickly on an element that unmounted', async () => {
  const started = Date.now();
  assert.equal(await hitTest(locator({ gone: true })), false);
  assert.ok(Date.now() - started < HIT_TEST_MS + 1000, 'it must not wait Playwright\'s default');
});

test('a tap clicks the one control the label means, twice for a double tap', async () => {
  const button = locator(), text = locator();
  const p = page({ byRole: { Save: [button] }, byText: { Save: [text] } });
  await runStep(p, { verb: 'tap', label: 'Save', index: 0, twice: true }, null);
  assert.equal(button.state.clicks, 2);
  assert.equal(text.state.clicks, 0);
});

test('an ambiguous label at the deadline is the scenario\'s error; no match is a failed step', async () => {
  const p = page({ byRole: { Save: [locator(), locator()] } });
  await assert.rejects(runStep(p, { verb: 'expect', label: 'Save', index: 0, timeoutMs: 0 }, null), error => error instanceof ScenarioError && /2 matches a finger could hit/.test(error.message));
  await assert.rejects(runStep(page(), { verb: 'expect', label: 'Gone', index: 0, timeoutMs: 0 }, null), error => !(error instanceof ScenarioError) && /no visible match after 0 ms/.test(error.message));
});

test('type fills the field, size reshapes the window, a check calls shoot', async () => {
  const field = locator();
  field.evaluate = async () => false;
  const p = page({ byLabel: { Name: [field] } });
  await runStep(p, { verb: 'type', label: 'Name', text: 'Ada', index: 0 }, null);
  assert.equal(field.state.filled, 'Ada');
  await runStep(p, { verb: 'size', label: 'wide', index: 1 }, null, { sizes: { wide: { width: 1440, height: 900, touch: false } } });
  assert.deepEqual(p.size, { width: 1440, height: 900 });
  await assert.rejects(runStep(p, { verb: 'size', label: 'tv', index: 2 }, null, { sizes: {} }), ScenarioError);
  let shot = null;
  await runStep(p, { verb: 'check', label: 'The form shows Ada', index: 3 }, async step => { shot = step.label; });
  assert.equal(shot, 'The form shows Ada');
  await assert.rejects(runStep(p, { verb: 'fly', label: 'x', index: 4 }, null), ScenarioError);
});
