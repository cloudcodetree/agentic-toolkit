// The whole path in a real browser: a tiny app served from its build, three scenarios and the
// canary run headless, a stand-in judge, then the report. Needs Playwright and its Chromium: set
// E2E_PLAYWRIGHT_ROOT to a folder whose node_modules has Playwright, or run from one.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { PACKAGES } from '../bin/lib/playwright.mjs';
import { fakeClaude, runBin, tempDir, writeTree } from './helpers.mjs';

function findPlaywright() {
  for (const root of [process.env.E2E_PLAYWRIGHT_ROOT, process.cwd()].filter(Boolean)) {
    const req = createRequire(join(resolve(root), 'package.json'));
    for (const name of PACKAGES) {
      try {
        const { chromium } = req(name);
        if (!chromium) continue;
        if (!existsSync(chromium.executablePath())) return { why: `Playwright found in ${root}, but its Chromium is not downloaded` };
        return { root: resolve(root) };
      } catch { /* try the next */ }
    }
  }
  return { why: 'Playwright not found: set E2E_PLAYWRIGHT_ROOT to a folder whose node_modules has it' };
}

const found = findPlaywright();

const APP = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Shop</title>
<h1>Shop</h1><p id="price">Loading</p><button id="buy">Buy</button><button>Add</button><button>Add</button>
<script>
fetch('https://api.shop.test/v1/price').then(r => r.json()).then(b => { document.getElementById('price').textContent = 'Price ' + b.price; });
document.getElementById('buy').addEventListener('click', () => {
  fetch('https://tracker.outside.test/pixel').catch(() => {});
  console.error('cart broke');
});
</script></html>`;

const STANDIN = `export const HOSTS = ['api.shop.test'];
export function answer({ url }) {
  if (new URL(url).pathname === '/v1/price') return { status: 200, headers: { 'content-type': 'application/json' }, body: '{"price":"4.00"}' };
  return { gap: url };
}`;

const scenario = (id, steps) => ({ id, title: `${id} title`, sizes: ['phone'], covers: ['src/**'], steps });

test('a run records every scenario as data, then the judge and the report read it', { skip: found.why ?? false, timeout: 180_000 }, () => {
  const project = writeTree(tempDir(), {
    'package.json': '{"name":"shop","private":true}',
    'dist/index.html': APP,
    '.claude/quality-e2e-testing.json': { appName: 'Shop', port: 41000 + Math.floor(Math.random() * 2000), standin: 'standin.mjs',
      sizes: { phone: { width: 390, height: 844, touch: true } }, canary: { steps: [{ expect: 'Shop' }] } },
    'e2e/standin.mjs': STANDIN,
    'e2e/scenarios/buy.json': scenario('buy', [{ expect: 'Price 4.00' }, { tap: 'Buy' }, { check: 'The shop shows its price of 4.00 under the heading' }]),
    'e2e/scenarios/missing-label.json': scenario('missing-label', [{ tap: 'Sell', timeoutMs: 300 }, { check: 'The shop shows a sold message' }]),
    'e2e/scenarios/two-adds.json': scenario('two-adds', [{ expect: 'Add', timeoutMs: 300 }, { check: 'The shop shows one Add button' }]),
  });
  // The project's node_modules points at the real packages, one link each.
  for (const name of PACKAGES) {
    const from = join(found.root, 'node_modules', name), to = join(project, 'node_modules', name);
    if (!existsSync(from)) continue;
    mkdirSync(dirname(to), { recursive: true });
    symlinkSync(from, to, 'dir');
  }

  const run = runBin('e2e-run', [], { cwd: project, env: { E2E_ALL: '1', E2E_HEADLESS: '1' }, timeout: 150_000 });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /e2e: buy @phone: open \| expect \| tap \| check/);
  assert.match(run.stdout, /missing-label @phone: open \| tap FAILED: "Sell": no visible match/);

  const out = join(project, 'e2e/out/run');
  const buy = JSON.parse(readFileSync(join(out, 'buy/phone/result.json'), 'utf8'));
  const tap = buy.steps.find(s => s.verb === 'tap');
  assert.deepEqual(tap.outside, ['https://tracker.outside.test/pixel']);
  assert.deepEqual(tap.consoleErrors, ['cart broke'], 'the refused request adds no console error of its own');
  assert.ok(buy.video && existsSync(join(out, 'buy/phone', buy.video)), 'the video is kept');
  assert.ok(existsSync(join(out, 'buy/phone/check-03.png')));
  assert.equal(buy.checks[0].id, 'c03');
  const canary = JSON.parse(readFileSync(join(out, 'judge-canary/phone/result.json'), 'utf8'));
  assert.equal(canary.checks.length, 2);

  const judged = runBin('e2e-judge', [], { cwd: project, env: { E2E_CLAUDE: fakeClaude(project) } });
  assert.equal(judged.status, 0, judged.stderr);
  const report = runBin('e2e-report', [], { cwd: project });
  assert.equal(report.status, 1, 'certain bugs fail the run');
  assert.match(report.stdout, /\| certain bugs \| 3 \|/);
  assert.match(report.stdout, /\| scenario errors \| 1 \|/);
  assert.match(report.stdout, /\| judge \| trusted \|/);
  const page = readFileSync(join(out, 'report.html'), 'utf8');
  assert.match(page, /<b>outside-request<\/b>/);
  assert.match(page, /<video controls preload="metadata" src="buy\/phone\//);
});
