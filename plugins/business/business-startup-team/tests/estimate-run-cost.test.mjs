// Runs the estimate-run-cost script through its command line on throwaway run files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(PLUGIN, 'skills', 'estimate-run-cost', 'scripts', 'estimate.py');
const NO_PYTHON = spawnSync('python3', ['--version']).status !== 0 && 'python3 is not installed';

function estimate(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estimate-'));
  try {
    const file = path.join(dir, 'run.json');
    fs.writeFileSync(file, typeof run === 'string' ? run : JSON.stringify(run));
    return runScript([file]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runScript(args) {
  const r = spawnSync('python3', ['-I', '-B', SCRIPT, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// Stage name -> est. $ column, from the markdown table.
function rows(out) {
  return Object.fromEntries(
    out.split('\n').filter((l) => /^\| (?!stage |---)/.test(l)).map((l) => {
      const cells = l.split('|').map((c) => c.trim());
      return [cells[1], cells[6]];
    }),
  );
}

test('the example run gives the hand-computed totals', { skip: NO_PYTHON }, () => {
  const example = runScript(['--example']);
  assert.equal(example.code, 0);
  const r = estimate(example.out);
  assert.equal(r.code, 0, r.err);
  // parse: 200 calls x (1500 x 1 + 300 x 5) / 1e6 = 0.60
  // inspect: 40 x (6000 x 5 + 800 x 25) / 1e6 = 2.00, less cache 40 x 4000 x 5 x 0.9 / 1e6 = 0.72, so 1.28
  // summarize: 40 x (2000 x 3 + 400 x 15) / 1e6 = 0.48, batch half off, so 0.24
  assert.deepEqual(rows(r.out), { parse: '0.6000', inspect: '1.2800', summarize: '0.2400' });
  assert.match(r.out, /^Total: \$2\.1200$/m);
  assert.match(r.out, /^Per item: \$0\.010600$/m);
  assert.match(r.out, /^Flag: NO CEILING/m);
  assert.doesNotMatch(r.out, /UNBOUNDED/);
});

test('the batch discount applies only to stages marked batch', { skip: NO_PYTHON }, () => {
  const stage = { model: 'm', in_tokens: 1000, out_tokens: 500, in_price: 2, out_price: 10 };
  const r = estimate({
    items: 1000,
    batch_discount: 0.5,
    spend_ceiling: 100,
    stages: [{ ...stage, name: 'live' }, { ...stage, name: 'queued', batch: true }],
  });
  assert.equal(r.code, 0, r.err);
  // 1000 calls x (1000 x 2 + 500 x 10) / 1e6 = 7.00; half off for the batch stage.
  assert.deepEqual(rows(r.out), { live: '7.0000', queued: '3.5000' });
  assert.match(r.out, /^Total: \$10\.5000$/m);
  assert.doesNotMatch(r.out, /Flag:/);
});

test('fraction, calls per item and per-call price multiply out; a low ceiling is flagged', { skip: NO_PYTHON }, () => {
  const run = (ceiling) => estimate({
    items: 100,
    spend_ceiling: ceiling,
    stages: [{ name: 'lookup', model: 'api', fraction: 0.5, calls_per_item: 3, call_price: 0.01 }],
  });
  // 100 x 0.5 x 3 = 150 calls x 0.01 = 1.50
  const over = run(1);
  assert.equal(over.code, 0, over.err);
  assert.match(over.out, /^\| lookup \| api \| 150 \|/m);
  assert.deepEqual(rows(over.out), { lookup: '1.5000' });
  assert.match(over.out, /^Flag: OVER CEILING: estimate exceeds spend_ceiling 1$/m);
  assert.doesNotMatch(run(2).out, /Flag:/);
});

test('a run with no item count is flagged unbounded and priced for one item', { skip: NO_PYTHON }, () => {
  const r = estimate({ spend_ceiling: 5, stages: [{ name: 's', in_tokens: 1000000, in_price: 3 }] });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(rows(r.out), { s: '3.0000' });
  assert.match(r.out, /^Flag: UNBOUNDED/m);
});

test('no argument prints the usage and exits 2', { skip: NO_PYTHON }, () => {
  const r = runScript([]);
  assert.equal(r.code, 2);
  assert.match(r.err, /Usage:/);
});

const BAD = {
  'a missing file': null,
  'invalid JSON': '{"items": 10,',
  'a non-numeric item count': { items: 'lots', stages: [] },
  'a non-numeric price': { items: 10, stages: [{ name: 's', in_tokens: 10, in_price: 'cheap' }] },
  'a run that is not an object': '[1, 2]',
};

for (const [name, run] of Object.entries(BAD)) {
  test(`${name} exits 1 with a one-line error and no table`, { skip: NO_PYTHON }, () => {
    const r = run === null ? runScript([path.join(os.tmpdir(), 'no-such-estimate-run.json')]) : estimate(run);
    assert.equal(r.code, 1);
    assert.match(r.err, /^error: bad input: .+\n$/);
    assert.equal(r.out, '');
  });
}
