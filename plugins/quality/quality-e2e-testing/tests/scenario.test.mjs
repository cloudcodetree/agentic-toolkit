import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readScenario, readStep } from '../bin/lib/scenario.mjs';

const KNOWN = { sizes: ['phone', 'wide'], targets: ['local', 'staging'] };
const base = { id: 'save-note', title: 'A note is saved', sizes: ['phone'], steps: [{ tap: 'Save' }, { check: 'The note shows in the list' }] };
const read = (over, file = 'save-note.json') => readScenario(JSON.stringify({ ...base, ...over }), file, KNOWN);
const refused = (over, pattern, file) => {
  const r = read(over, file);
  assert.equal(r.ok, false, `expected a refusal matching ${pattern}`);
  assert.match(r.why, pattern);
};

test('a good scenario reads, with targets defaulting to local', () => {
  const r = read({ covers: ['src/**'], flags: { linksFail: true }, standin: { fail: 'status' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.scenario.targets, ['local']);
  assert.deepEqual(r.scenario.steps[0], { verb: 'tap', label: 'Save', index: 0 });
  assert.deepEqual(r.scenario.flags, { linksFail: true });
});

test('the file and the scenario are refused for each documented reason', () => {
  assert.match(readScenario('{', 'x.json', KNOWN).why, /not JSON/);
  assert.match(readScenario('[]', 'x.json', KNOWN).why, /not a JSON object/);
  refused({}, /id must equal the file name/, 'other.json');
  refused({ id: 'Save_Note' }, /id must equal/, 'Save_Note.json');
  refused({ id: 'judge-canary' }, /runner's own/, 'judge-canary.json');
  refused({ cover: ['src/**'] }, /unknown field cover/);
  refused({ title: '  ' }, /no title/);
  refused({ sizes: ['tablet'] }, /sizes must be among phone, wide/);
  refused({ sizes: [] }, /sizes/);
  refused({ targets: ['prod'] }, /targets must be among/);
  refused({ covers: [] }, /covers lists path globs/);
  refused({ flags: { deep: { a: 1 } } }, /flags is an object of plain values/);
  refused({ standin: 'fail' }, /standin is an object/);
  refused({ steps: [] }, /no steps/);
  refused({ steps: [{ tap: 'Save' }] }, /no check step/);
});

const step = (raw, index = 0) => readStep(raw, index, { sizes: KNOWN.sizes });
const stepRefused = (raw, pattern) => {
  const r = step(raw);
  assert.equal(r.ok, false, `expected ${JSON.stringify(raw)} refused`);
  assert.match(r.why, pattern);
};

test('a step has exactly one verb and only its own modifiers', () => {
  stepRefused('tap', /not an object/);
  stepRefused({}, /names 0 verbs/);
  stepRefused({ tap: 'A', expect: 'B' }, /names 2 verbs/);
  stepRefused({ tap: 'A', colour: 'red' }, /unknown field colour/);
  stepRefused({ tap: 'A', starts: 'yes' }, /starts must be a boolean/);
  stepRefused({ expect: 'A', twice: true }, /twice belongs on tap/);
  stepRefused({ tap: 'A', by: 10 }, /by belongs on drag or swipe/);
  stepRefused({ expect: 'A', at: 0.5 }, /at belongs on tap or swipe/);
  stepRefused({ tap: 'A', ms: 100 }, /ms belongs on hold or drag/);
  stepRefused({ expect: 'A', files: ['a.txt'] }, /files belongs on tap/);
});

test('each verb checks its own value', () => {
  stepRefused({ reload: false }, /reload must be true/);
  stepRefused({ back: 'yes' }, /back must be true/);
  stepRefused({ offline: 'on' }, /offline must be true or false/);
  stepRefused({ tap: '' }, /tap needs text/);
  stepRefused({ open: 'about' }, /open needs a path/);
  stepRefused({ address: 'notes/1' }, /address needs a path/);
  stepRefused({ key: 'Cmd z' }, /key needs a key name/);
  stepRefused({ swipe: 'sideways' }, /swipe needs a direction/);
  stepRefused({ size: 'tablet' }, /size names a window \(phone, wide\)/);
  stepRefused({ check: 'Saved shows' }, /a check is a sentence/);
  stepRefused({ type: 'Name' }, /type needs text/);
  stepRefused({ drag: 'Row 1' }, /drag needs to or by/);
  stepRefused({ drag: 'Row 1', to: 'Row 2', by: 40 }, /drag needs to or by/);
  stepRefused({ tap: 'A', in: 'sheet body' }, /in names a test id/);
  stepRefused({ check: 'The list shows three rows', in: 'sheet' }, /in names a test id, on tap/);
  stepRefused({ tap: 'A', at: 1.5 }, /at is between 0 and 1/);
  stepRefused({ tap: 'Upload', files: ['../secret.txt'] }, /files lists paths inside/);
  stepRefused({ tap: 'Upload', files: ['/etc/hosts'] }, /files lists paths inside/);
  stepRefused({ focusIn: 'a dialog' }, /focusIn names a test id/);
});

test('good steps of every verb read', () => {
  const good = [
    { tap: 'Save', starts: true, twice: true, at: 0.2, in: 'sheet', pauseMs: 100, timeoutMs: 5000 },
    { hold: 'Row', ms: 450 }, { drag: 'Row 1', to: 'Row 3', ms: 200 }, { drag: 'Seam', by: -40 },
    { type: 'Name', text: '' }, { expect: 'Saved', starts: true }, { gone: 'Saving', in: 'sheet' },
    { check: 'The list shows three rows' }, { reload: true }, { open: '/notes' }, { address: '/notes/*' }, { back: true },
    { title: 'Notes', starts: true }, { key: 'Control+z' }, { swipe: 'up', at: 0.8, by: 200 }, { size: 'wide' },
    { still: 'Input 1' }, { focusIn: 'dialog' }, { focused: 'Close' }, { announced: 'Saved' }, { offline: true },
    { tap: 'Upload', files: ['files/notes.csv'] },
  ];
  for (const raw of good) assert.equal(step(raw).ok, true, JSON.stringify(raw));
  assert.equal(step({ offline: false }).step.label, 'off');
  assert.equal(step({ reload: true }).step.label, '');
});

test('open takes a single-slash path or a full URL on the app origin, nothing else', () => {
  const origin = 'http://127.0.0.1:4173';
  const open = (label, appOrigins = [origin]) => readStep({ open: label }, 0, { sizes: KNOWN.sizes, appOrigins });
  for (const bad of ['//evil.tld', '//evil.tld/notes', '/\\evil.tld', '/\t/evil.tld', 'https://evil.tld/', 'http://127.0.0.1:4173.evil.tld/', 'http://127.0.0.1:9999/', 'javascript:alert(1)']) {
    const r = open(bad);
    assert.equal(r.ok, false, `expected ${JSON.stringify(bad)} refused`);
    assert.match(r.why, /open needs a path starting with a single \/, or a full URL on the app's own origin/);
  }
  for (const good of ['/', '/notes', '/notes?id=1#top', `${origin}/notes`, origin]) assert.equal(open(good).ok, true, good);
  assert.equal(open(`${origin}/notes`, []).ok, false, 'with no app origin known a full URL is refused');
  assert.equal(open(`${origin}/notes`, [origin, 'https://staging.example']).ok, false, 'a URL must fit every target');
});

test('a scenario with an off-origin open is refused at load, naming the step', () => {
  const origins = { local: 'http://127.0.0.1:4173', staging: 'https://staging.example' };
  const load = (steps, targets) => readScenario(JSON.stringify({ ...base, targets, steps: [...steps, { check: 'The note shows in the list' }] }), 'save-note.json', { ...KNOWN, origins });
  assert.match(load([{ open: '//evil.tld' }], ['local']).why, /step 0: open needs a path starting with a single \//);
  assert.equal(load([{ open: 'http://127.0.0.1:4173/notes' }], ['local']).ok, true);
  assert.equal(load([{ open: 'http://127.0.0.1:4173/notes' }], ['local', 'staging']).ok, false);
  assert.equal(load([{ open: '/notes' }], ['local', 'staging']).ok, true);
});
