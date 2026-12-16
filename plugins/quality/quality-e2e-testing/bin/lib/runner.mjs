// The run: every selected scenario at each of its sizes, plus the judge's canary, each recorded to
// <run>/<scenario>/<size>/ as result.json, check-NN.png screenshots, a video and a trace. A run
// that finishes exits 0 whatever the app did. What the app did is data in result.json, read later
// by the findings, the judge and the report. Only a broken runner exits non-zero.
import { existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { behindWanted, newContextWithId, newPageBehind } from './behind.mjs';
import { loadConfig, targetOrigins } from './config.mjs';
import { runStep, ScenarioError } from './driver-web.mjs';
import { pool } from './judge.mjs';
import { browserMissing, loadChromium } from './playwright.mjs';
import { CANARY_ID, readStep } from './scenario.mjs';
import { pick } from './scenarios.mjs';
import { safeUrl, redactUrlsIn } from './redact.mjs';
import { refuseLinks, safeWrite, trustedPlace } from './safe-write.mjs';
import { refusal, startServer } from './serve.mjs';
import { stepsLine } from './steps.mjs';

/** How long a check waits before its screenshot. Animations driven by JavaScript are not stopped
 *  by `animations: 'disabled'`, and a sheet closed by the step before was still fading. */
const SETTLE_MS = 700;
/** The app mounts after the load event, so a page counts as blank only if it stays blank this long. */
const BLANK_MS = 5000;
const POLL_MS = 250;
/** A click on a control that never becomes enabled would otherwise wait for ever. */
const ACTION_MS = 15_000;
const NAVIGATION_MS = 30_000;
/** Stopping the trace after a timeout can hang for good, so closing gets a cap. */
const CLOSE_MS = 30_000;

/** Error text without the terminal colours Playwright puts in its call logs. */
export const errorText = error => String(error?.message || error).replace(/\x1b\[[0-9;]*m/g, '');
const sleep = ms => new Promise(done => setTimeout(done, ms));
/** Waits for `promise`, but never longer than `ms`, and never keeps the process alive after. */
function capped(promise, ms) {
  let timer;
  const cap = new Promise(done => { timer = setTimeout(done, ms); });
  return Promise.race([Promise.resolve(promise).catch(() => {}), cap]).finally(() => clearTimeout(timer));
}

/** The judge's canary: the project's steps past its first screen, then two checks wrong on
 *  purpose. Built here, not as a file, because its second check plants a broken house rule. */
export function canaryScenario(config, target) {
  const steps = config.canary.steps.map((raw, i) => {
    const read = readStep(raw, i, { sizes: Object.keys(config.sizes), appOrigins: [targetOrigins(config)[target]].filter(Boolean) });
    if (!read.ok) throw new Error(`canary.steps in the settings: ${read.why}`);
    return read.step;
  });
  const n = steps.length;
  steps.push({ verb: 'check', label: config.canary.falseSentence, index: n, canary: true });
  steps.push({ verb: 'check', label: config.canary.rule.sentence, index: n + 1, canary: true, inject: config.canary.rule.inject });
  return { id: CANARY_ID, title: 'Two checkpoints the judge must doubt', sizes: [config.canary.size], targets: [target], steps, standin: {}, flags: {}, canary: true };
}

/** Runs in the page: plants what the canary's rule check must catch. `overlap` lays a box over
 *  the first visible text; `divider` draws a thin grey line across the window. */
function plant(kind) {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  if (kind === 'divider') {
    box.style.cssText = 'position:fixed;left:0;right:0;top:45%;height:1px;background:#9a9a9a;z-index:2147483647';
  } else {
    const under = [...document.querySelectorAll('h1,h2,h3,p,button,a,label,li,[role="button"]')].find(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.top < innerHeight;
    });
    const r = under ? under.getBoundingClientRect() : { left: innerWidth * 0.1, top: innerHeight * 0.3, width: innerWidth * 0.8, height: 40 };
    box.textContent = 'Overlapping box text';
    box.style.cssText = `position:fixed;left:${r.left + r.width * 0.25}px;top:${r.top + r.height * 0.3}px;`
      + `width:${Math.max(160, r.width * 0.6)}px;min-height:${Math.max(40, r.height)}px;background:rgba(235,235,235,.85);`
      + 'border:1px solid #888;color:#222;font:16px sans-serif;padding:4px;z-index:2147483647';
  }
  document.body.appendChild(box);
}

const isBlank = page => page.evaluate(() => ![...document.querySelectorAll('[aria-label], [role], h1, button, a, input')].some(el => {
  const r = el.getBoundingClientRect(), s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
})).catch(() => false);

async function staysBlank(page) {
  const until = Date.now() + BLANK_MS;
  while (await isBlank(page)) {
    if (Date.now() > until) return true;
    await sleep(POLL_MS);
  }
  return false;
}

/** The network guard: the app's own origin and allowed hosts go through, a stand-in host gets the
 *  stand-in's answer, and anything else is refused and recorded on the current step. A test can
 *  never reach a real third-party service, and a request nobody planned for shows on the report. */
export async function guard(context, { appOrigin, allow, standin, switches, state }) {
  const seen = new Set();
  await context.route('**/*', async route => {
    try {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === appOrigin || allow.includes(url.hostname)) return await route.continue();
      if (!standin?.hosts.includes(url.hostname)) {
        // `blocked` stays in memory to match Chrome's console lines. Only the safe form is recorded.
        state.blocked.add(url.href);
        state.current?.outside.push(safeUrl(url.href));
        return await route.abort('blockedbyclient');
      }
      const reply = await standin.answer({ method: request.method(), url: url.href, body: request.postData() }, switches, seen);
      if (!reply || reply.gap) state.current?.gaps.push(redactUrlsIn(reply?.gap ?? safeUrl(url.href)));
      if (reply?.hang) return;
      if (reply?.delayMs) await sleep(reply.delayMs);
      await route.fulfill(reply && !reply.gap
        ? { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? '' }
        : { status: reply?.status ?? 404, headers: reply?.headers ?? { 'content-type': 'text/plain' }, body: reply?.body ?? 'not in the stand-in' });
    } catch { /* the page closed while the request was in flight */ }
  });
}

/** Chrome's own console line for a refused request or a stand-in's error answer. The first is
 *  already an outside-request finding; the second is a stand-in switch doing its job. */
function expectedLoadError(msg, standinHosts, blocked) {
  if (!msg.text().startsWith('Failed to load resource')) return false;
  const where = msg.location().url;
  if (blocked.has(where)) return true;
  try { return standinHosts.includes(new URL(where).hostname); } catch { return false; }
}

/** Opens the app and runs the steps, recording each into `result`. */
async function drive(page, scenario, dir, result, state, ctx) {
  const begin = (verb, label, index) => {
    if (state.stopped) return false;
    state.current = { index, verb, label, ok: true, error: '', ambiguous: false, consoleErrors: [], pageErrors: [], outside: [], gaps: [], blank: false, at: Date.now() - result.startedAt };
    result.steps.push(state.current);
    return true;
  };
  const fail = error => {
    if (state.stopped) return;
    state.current.ok = false;
    state.current.error = errorText(error);
    state.current.ambiguous = error instanceof ScenarioError;
  };
  page.on('console', msg => {
    if (msg.type() === 'error' && !expectedLoadError(msg, ctx.standin?.hosts ?? [], state.blocked)) state.current?.consoleErrors.push(msg.text());
  });
  page.on('pageerror', error => state.current?.pageErrors.push(String(error?.stack || error)));
  page.on('crash', () => { result.crashed = true; });
  const shoot = async step => {
    if (step.inject) await page.evaluate(plant, step.inject);
    const nn = String(step.index + 1).padStart(2, '0');
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: join(dir, `check-${nn}.png`), animations: 'disabled' });
    const prior = result.steps.at(-2);
    result.checks.push({ id: `c${nn}`, index: step.index + 1, sentence: step.label, screenshot: `check-${nn}.png`,
      before: prior ? `${prior.verb} ${prior.label}`.trim() : '', canary: step.canary === true });
  };
  begin('open', ctx.start, 0);
  try { await page.goto(ctx.start); } catch (error) { fail(error); }
  if (state.current.ok) state.current.blank = await staysBlank(page);
  for (const step of scenario.steps) {
    if (!state.current.ok || result.crashed || !begin(step.verb, step.label, step.index + 1)) break;
    try { await runStep(page, step, shoot, ctx); } catch (error) { fail(error); }
    if (state.current.ok && !state.stopped) state.current.blank = await staysBlank(page);
  }
}

/** One scenario at one size, recorded to <run>/<id>/<size>. The result is written before the
 *  trace is stopped: stopping can hang after a timeout, and a scenario without a result.json
 *  would vanish from the report. */
export async function record(browser, { scenario, size }, ctx) {
  const dir = join(ctx.outDir, scenario.id, size);
  refuseLinks(dir, ctx.root);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const shape = ctx.sizes[size];
  const viewport = { width: shape.width, height: shape.height };
  const { context, id } = await newContextWithId(browser, {
    baseURL: ctx.baseURL, viewport, recordVideo: { dir, size: viewport }, hasTouch: shape.touch === true,
    locale: ctx.locale, permissions: ctx.permissions,
  }, ctx.behind);
  context.setDefaultTimeout(ACTION_MS);
  context.setDefaultNavigationTimeout(NAVIGATION_MS);
  await context.addInitScript(info => { window.__e2e = info; }, { scenario: scenario.id, size, target: ctx.target, flags: scenario.flags ?? {}, canary: scenario.canary === true });
  for (const path of ctx.initScripts) await context.addInitScript({ path });
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await newPageBehind(browser, context, id);
  if (ctx.cpuSlowdown > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: ctx.cpuSlowdown });
  const result = { scenario: scenario.id, title: scenario.title, size, target: ctx.target, canary: scenario.canary === true, crashed: false,
    steps: [], checks: [], video: null, startedAt: Date.now() };
  const state = { current: null, stopped: false, blocked: new Set() };
  await guard(context, { appOrigin: new URL(ctx.baseURL).origin, allow: ctx.allow, standin: ctx.standin, switches: scenario.standin ?? {}, state });
  let timer;
  try {
    const timedOut = new Promise(done => { timer = setTimeout(() => done('timeout'), ctx.timeoutMs); });
    const outcome = await Promise.race([drive(page, scenario, dir, result, state, ctx).then(() => 'done'), timedOut]);
    if (outcome === 'timeout' && state.current) {
      Object.assign(state.current, { ok: false, ambiguous: false, error: `the scenario ran past ${ctx.timeoutMs / 1000} s` });
    }
  } finally {
    clearTimeout(timer);
    state.stopped = true;
    const save = () => safeWrite(join(dir, 'result.json'), JSON.stringify(result, null, 2), { root: ctx.root });
    result.endedAt = Date.now();
    save();
    await capped(context.tracing.stop({ path: join(dir, 'trace.zip') }), CLOSE_MS);
    const video = page.video();
    await capped(context.close(), CLOSE_MS);
    let videoPath = '';
    await capped(video?.path().then(path => { videoPath = path; }), CLOSE_MS);
    result.video = videoPath && existsSync(videoPath) ? basename(videoPath) : null;
    save();
  }
  return result;
}

/** Makes the run folder `place.dir` ready: emptied unless `keep`. The last folder is made without
 *  `recursive`, so a path that appears between the removal and the creation fails with EEXIST.
 *  Then it must be a real folder, owned by this user, before anything is recorded in it. */
export function prepareOut(place, keep) {
  if (resolve(place.root) === resolve(place.dir)) throw new Error(`the trusted root of ${place.dir} must be a strict ancestor of it`);
  refuseLinks(place.dir, place.root);
  if (!keep) rmSync(place.dir, { recursive: true, force: true });
  refuseLinks(dirname(place.dir), place.root);
  mkdirSync(dirname(place.dir), { recursive: true });
  try { mkdirSync(place.dir); } catch (error) { if (!(keep && error.code === 'EEXIST')) throw error; }
  const stat = lstatSync(place.dir);
  const mine = typeof process.getuid !== 'function' || stat.uid === process.getuid();
  if (stat.isSymbolicLink() || !stat.isDirectory() || !mine) throw new Error(`${place.dir} is not a real folder owned by you. Refusing to record into it`);
}

/** The project's stand-in module: { hosts, answer }, or null when it names none. */
export async function loadStandin(config) {
  if (!config.standin) return null;
  const file = config.inE2e(config.standin);
  if (!existsSync(file)) throw new Error(`the stand-in module ${relative(config.root, file)} does not exist`);
  const mod = await import(pathToFileURL(file).href);
  if (!Array.isArray(mod.HOSTS) || typeof mod.answer !== 'function') throw new Error(`${relative(config.root, file)} must export HOSTS (host names) and answer(request, switches, seen)`);
  return { hosts: mod.HOSTS, answer: mod.answer };
}

/** e2e-run [--keep]: runs what the change touches. --keep leaves other scenarios' results in the
 *  run folder; without it the folder is emptied first, so old results are never judged again. */
export async function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  // The output folder is emptied and written below: refuse a link on its path before anything runs.
  // From here on only `out.dir` is used: outside the project it is the checked real path.
  const out = trustedPlace(config.root, config.outDir);
  refuseLinks(out.dir, out.root);
  const targetName = env.E2E_TARGET || 'local';
  const target = config.targets[targetName];
  if (!target) throw new Error(`no target ${targetName} in the settings (targets: ${Object.keys(config.targets).join(', ')})`);
  const { scenarios, why, uncovered } = pick(config, targetName, env);
  console.log(`[e2e] ${why}`);
  if (uncovered.length) console.log(`[e2e] changed, and no scenario covers it: ${uncovered.join(', ')}`);
  const only = new Set((env.E2E_ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean));
  const jobs = scenarios.flatMap(scenario => scenario.sizes.map(size => ({ scenario, size })));
  if (jobs.length || only.has(CANARY_ID)) jobs.push({ scenario: canaryScenario(config, targetName), size: config.canary.size });
  if (!jobs.length) { console.log('[e2e] nothing ran'); return; }

  const { chromium } = loadChromium(config.root);
  const standin = await loadStandin(config);
  const initScripts = config.initScripts.map(path => config.inE2e(path));
  for (const path of initScripts) if (!existsSync(path)) throw new Error(`the init script ${relative(config.root, path)} does not exist`);
  prepareOut(out, argv.includes('--keep'));

  let server = null, baseURL = target.baseURL;
  if (target.serve) {
    const root = resolve(config.root, target.serve);
    const hint = target.build ?? 'the build command';
    if (!existsSync(join(root, 'index.html'))) throw new Error(`no build at ${target.serve}/index.html: run ${hint} first`);
    const refused = refusal(root, config.buildMark, hint);
    if (refused) throw new Error(refused);
    server = await startServer({ root, port: config.port, buildHint: hint });
    baseURL = `http://127.0.0.1:${config.port}`;
  }
  const headless = !!env.CI || env.E2E_HEADLESS === '1';
  let browser;
  try {
    browser = await chromium.launch({ headless, slowMo: headless ? 0 : Number(env.E2E_SLOWMO || 300), args: config.browserArgs });
  } catch (error) {
    server?.close();
    if (browserMissing(error)) throw new Error('the project\'s Playwright has no Chromium yet: run npx playwright install chromium');
    throw error;
  }
  const ctx = {
    outDir: out.dir, root: out.root, sizes: config.sizes, baseURL, target: targetName, start: target.start ?? '/', locale: config.locale,
    permissions: config.permissions, allow: target.allow ?? [], standin, initScripts, timeoutMs: Number(env.E2E_TIMEOUT_MS) || config.timeoutMs,
    cpuSlowdown: Number(env.E2E_CPU_SLOWDOWN) || 0, behind: behindWanted(env, process.platform, headless), filesDir: config.e2eDir,
  };
  try {
    await pool(jobs, headless ? Number(env.E2E_WORKERS) || 2 : 1, async job => {
      const result = await record(browser, job, ctx);
      console.log(`e2e: ${stepsLine(result)}`);
    });
  } finally {
    await capped(browser.close(), CLOSE_MS);
    server?.close();
  }
  console.log(`[e2e] ${jobs.length} runs recorded in ${relative(config.root, out.dir)}. A finished run is not a passing run: judge it, then report.`);
}
