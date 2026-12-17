// The run's report: report.html and summary.md in the run folder, every video played in the page,
// traces kept only where something was found, and the run's verdict as the exit code.
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadConfig } from './config.mjs';
import { findingsOf } from './findings.mjs';
import { trusted } from './judge.mjs';
import { readRun } from './run-dir.mjs';
import { linkOnPath, refuseLinks, safeWrite, trustedPlace } from './safe-write.mjs';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = value => String(value).replace(/[&<>"']/g, c => ESCAPES[c]);

function row({ dir, result, verdicts }) {
  const { certain, notes } = findingsOf(result);
  const byId = new Map((verdicts?.verdicts ?? []).map(v => [v.id, v]));
  const checks = result.checks.map(c => ({
    ...c, verdict: byId.get(c.id)?.verdict ?? 'not judged', why: byId.get(c.id)?.why ?? '', rule: byId.get(c.id)?.rule ?? '',
  }));
  const judged = checks.length === 0 || verdicts?.judged === true;
  return { dir, result, certain, notes, checks, judged, why: verdicts?.why ?? (verdicts ? '' : 'the judge has not run') };
}

/** What the report says, and the exit code: 1 when anything is certain, a scenario erred, a row
 *  went unjudged, or the canary is not trusted. Doubts alone exit 0: a person reads them. */
export function summarize(entries) {
  const rows = [], counts = { certain: 0, doubts: 0, passed: 0, notJudged: 0, scenarioErrors: 0 };
  let canary = 'missing', canaryDir = null;
  for (const entry of entries) {
    const r = row(entry);
    if (entry.result.skipped) { rows.push({ ...r, skipped: entry.result.skipped }); continue; }
    if (entry.result.canary) {
      canary = r.judged && r.checks.length === 2 && trusted(r.checks) ? 'trusted' : 'untrusted';
      canaryDir = entry.dir;
      continue;
    }
    counts.certain += r.certain.length;
    counts.scenarioErrors += r.notes.filter(n => n.kind === 'scenario-error').length;
    counts.passed += r.checks.filter(c => c.verdict === 'pass').length;
    counts.doubts += r.checks.filter(c => c.verdict === 'doubt').length;
    if (!r.judged) counts.notJudged += 1;
    rows.push(r);
  }
  const failed = counts.certain + counts.scenarioErrors + counts.notJudged > 0 || canary !== 'trusted';
  return { rows, counts, canary, canaryDir, exitCode: failed ? 1 : 0 };
}

/** A row found something worth a trace: a finding, a note, or a check that did not pass. */
const foundSomething = r => r.certain.length > 0 || r.notes.length > 0 || r.checks.some(c => c.verdict !== 'pass');

/** The traces a finished run deletes: those of rows that found nothing, and a trusted canary's.
 *  Videos always stay: the runs are meant to be watched, not only read. */
export function mediaToDrop(summary) {
  const dirs = summary.rows.filter(r => !r.skipped && !foundSomething(r)).map(r => r.dir);
  if (summary.canary === 'trusted' && summary.canaryDir) dirs.push(summary.canaryDir);
  return dirs.map(dir => join(dir, 'trace.zip'));
}

/** A checkpoint's picture: small in its row, opened whole in a popover by a click. No script, so
 *  it works the same from a file and as a published page. */
function shotHtml(src, id) {
  const img = `<img src="${src}" loading="lazy" alt="">`;
  return `<button class="shot" popovertarget="${id}" aria-label="Open this picture whole">${img}</button>`
    + `<div class="view" id="${id}" popover><button class="shot" popovertarget="${id}" popovertargetaction="hide" aria-label="Close this picture">${img}</button></div>`;
}

function rowHtml(r) {
  const base = `${r.result.scenario}/${basename(r.dir)}`;
  const where = `${esc(r.result.scenario)} @${esc(r.result.size)} · ${esc(r.result.target ?? 'web')}`;
  if (r.skipped) return `<section><h2>${esc(r.result.title)} <small>${where}</small></h2><p class="note">Skipped: ${esc(r.skipped)}</p></section>`;
  const findings = [...r.certain.map(f => ['bug', f]), ...r.notes.map(f => ['note', f])]
    .map(([kind, f]) => `<li class="${kind}"><b>${esc(f.kind)}</b> at step ${f.step}: <pre>${esc(f.detail)}</pre></li>`).join('');
  const viewId = c => `view-${`${base}-${c.id}`.replace(/[^A-Za-z0-9_-]/g, '-')}`;
  const checks = r.checks.map(c => `<figure class="${esc(c.verdict.replace(' ', '-'))}">${shotHtml(`${esc(base)}/${esc(c.screenshot)}`, viewId(c))}`
    + `<figcaption><b>${esc(c.verdict)}</b> ${esc(c.sentence)}${c.why ? `<br><i>${esc(c.why)}</i>` : ''}`
    + `${c.rule ? ` <span class="rule">${esc(c.rule)}</span>` : ''}</figcaption></figure>`).join('');
  const steps = r.result.steps.map(s => `<li>${(s.at / 1000).toFixed(1)} s: ${esc(s.verb)} ${esc(s.label)}${s.ok ? '' : ' <b>failed</b>'}</li>`).join('');
  const video = r.result.video ? `<video controls preload="metadata" src="${esc(base)}/${esc(r.result.video)}"></video>` : '';
  const trace = foundSomething(r) && r.result.traced !== false ? `<p><a href="${esc(base)}/trace.zip">trace</a></p>` : '';
  return `<section><h2>${esc(r.result.title)} <small>${where}</small></h2>`
    + `${r.judged ? '' : `<p class="bug">Not judged: ${esc(r.why)}</p>`}<ul>${findings}</ul>${video}<div class="checks">${checks}</div>`
    + `${trace}<details><summary>steps</summary><ol>${steps}</ol></details></section>`;
}

const STYLE = ':root{--bg:#fff;--ink:#1a1a1a;--line:#ccc;--bug:#b00;--note:#850;--doubt:#b60;--pass:#070;--rule:#fde}'
  + '@media (prefers-color-scheme: dark){:root{--bg:#111;--ink:#eee;--line:#444;--bug:#f66;--note:#db4;--doubt:#fa4;--pass:#5c5;--rule:#523}}'
  + 'body{font:14px system-ui;margin:16px;max-width:1200px;background:var(--bg);color:var(--ink);overflow-wrap:anywhere}'
  + 'video{display:block;width:100%;max-width:520px;max-height:70vh;margin:8px 0;border:1px solid var(--line);background:#000}'
  + 'figure{display:inline-block;width:240px;max-width:100%;margin:6px;vertical-align:top}img{width:100%;border:1px solid var(--line)}'
  + '.bug{color:var(--bug)}.note{color:var(--note)}.doubt figcaption b{color:var(--doubt)}.pass figcaption b{color:var(--pass)}'
  + '.not-judged figcaption b{color:var(--bug)}.rule{background:var(--rule);padding:0 4px}pre{white-space:pre-wrap}a{color:inherit}'
  + '.shot{all:unset;display:block;cursor:zoom-in}.shot:focus-visible{outline:2px solid var(--pass);outline-offset:2px}'
  + '.view{padding:0;border:1px solid var(--line);background:var(--bg)}.view::backdrop{background:rgba(0,0,0,.8)}'
  + '.view .shot{cursor:zoom-out}.view img{display:block;width:auto;max-width:94vw;max-height:92vh;border:0}';

export const headline = c => `e2e run: ${c.certain} certain bugs, ${c.doubts} doubts, ${c.passed} passed, ${c.notJudged} not judged, ${c.scenarioErrors} scenario errors`;

export function html(summary) {
  const judgeLine = summary.canary === 'trusted'
    ? 'The judge doubted both canaries: its verdicts count.'
    : `The judge cannot be trusted this run (canary ${summary.canary}): its verdicts do not count.`;
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<title>E2E Run Report</title><style>${STYLE}</style>`
    + `<h1>${esc(headline(summary.counts))}</h1>`
    + `<p class="${summary.canary === 'trusted' ? 'pass' : 'bug'}">${esc(judgeLine)}</p>${summary.rows.map(rowHtml).join('')}</html>\n`;
}

export function markdown(summary) {
  const c = summary.counts;
  return ['| e2e | count |', '|---|---|', `| certain bugs | ${c.certain} |`, `| doubts | ${c.doubts} |`, `| passed | ${c.passed} |`,
    `| not judged | ${c.notJudged} |`, `| scenario errors | ${c.scenarioErrors} |`, `| judge | ${summary.canary} |`, '',
    'Open `report.html` in the run folder for the videos, screenshots and verdicts.', ''].join('\n');
}

/** Removes each file, skipping any with a link between `root` and it. Returns the skipped paths. */
export function dropMedia(paths, root) {
  const skipped = [];
  for (const path of paths) {
    if (linkOnPath(path, root)) skipped.push(path);
    else rmSync(path, { force: true });
  }
  return skipped;
}

/** e2e-report [run folder] */
export function main(argv, env = process.env) {
  const config = loadConfig(undefined, env);
  const named = argv.find(arg => !arg.startsWith('--')) ?? config.outDir;
  const { dir: runDir, root } = trustedPlace(config.root, named);
  refuseLinks(runDir, root);
  const entries = readRun(runDir);
  if (!entries.length) {
    console.log(`e2e-report: no result.json under ${named}. Run e2e-run first.`);
    process.exitCode = 1;
    return;
  }
  const summary = summarize(entries);
  safeWrite(join(runDir, 'report.html'), html(summary), { root });
  safeWrite(join(runDir, 'summary.md'), markdown(summary), { root });
  for (const path of dropMedia(mediaToDrop(summary), root)) console.log(`report: kept ${path}: a link is on its path`);
  console.log(markdown(summary));
  console.log(`report: ${join(runDir, 'report.html')}`);
  process.exitCode = summary.exitCode;
}
