import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../bin/lib/choose.mjs';
import { findingsOf } from '../bin/lib/findings.mjs';

test('choose: the lowest tier with a visible match decides', () => {
  assert.deepEqual(choose([{ tier: 2, visible: true, hit: true }, { tier: 0, visible: true, hit: false }]), { index: 1 });
  assert.deepEqual(choose([{ tier: 0, visible: false, hit: false }, { tier: 1, visible: true, hit: true }]), { index: 1 });
});

test('choose: one visible match wins over hidden ones, and a hit breaks a tie', () => {
  assert.deepEqual(choose([{ tier: 0, visible: false }, { tier: 0, visible: true, hit: false }]), { index: 1 });
  assert.deepEqual(choose([{ tier: 0, visible: true, hit: false }, { tier: 0, visible: true, hit: true }]), { index: 1 });
});

test('choose: two hittable or none hittable is ambiguous; nothing visible is no match', () => {
  assert.deepEqual(choose([{ tier: 1, visible: true, hit: true }, { tier: 1, visible: true, hit: true }]), { why: '2 matches a finger could hit', ambiguous: true });
  assert.deepEqual(choose([{ tier: 1, visible: true, hit: false }, { tier: 1, visible: true, hit: false }]), { why: '2 matches, none on top', ambiguous: true });
  assert.deepEqual(choose([{ tier: 0, visible: false }]), { why: 'no visible match' });
  assert.deepEqual(choose([]), { why: 'no visible match' });
});

const stepOf = (index, over = {}) => ({ index, verb: 'tap', label: 'X', ok: true, error: '', ambiguous: false, consoleErrors: [], pageErrors: [], outside: [], gaps: [], blank: false, at: 0, ...over });
const resultOf = (steps, over = {}) => ({ scenario: 'save', size: 'phone', steps, crashed: false, ...over });

test('findings: each certain kind, with its signature', () => {
  const { certain, notes } = findingsOf(resultOf([
    stepOf(0, { pageErrors: ['TypeError: x', 'second'], consoleErrors: ['boom'] }),
    stepOf(1, { outside: ['https://a.test/x', 'https://b.test/y'], blank: true }),
  ]));
  assert.deepEqual(certain.map(f => f.kind), ['page-error', 'console-error', 'outside-request', 'blank']);
  assert.equal(certain[0].detail, 'TypeError: x');
  assert.equal(certain[2].detail, 'https://a.test/x\nhttps://b.test/y');
  assert.equal(certain[0].signature, 'save/phone/0/page-error');
  assert.deepEqual(notes, []);
});

test('findings: a failed step is certain and nothing after it counts', () => {
  const { certain } = findingsOf(resultOf([stepOf(0), stepOf(1, { ok: false, error: 'no visible match' }), stepOf(2, { consoleErrors: ['later'] })]));
  assert.deepEqual(certain.map(f => [f.kind, f.step]), [['step-failed', 1]]);
});

test('findings: an ambiguous label is a scenario-error note, and gaps are notes', () => {
  const { certain, notes } = findingsOf(resultOf([stepOf(0, { gaps: ['https://api.test/v1/x'] }), stepOf(1, { ok: false, ambiguous: true, error: 'two matches' })]));
  assert.deepEqual(certain, []);
  assert.deepEqual(notes.map(n => n.kind), ['standin-gap', 'scenario-error']);
});

test('findings: a crash is certain at the last step', () => {
  const { certain } = findingsOf(resultOf([stepOf(0), stepOf(1)], { crashed: true }));
  assert.deepEqual(certain.map(f => [f.kind, f.step]), [['crash', 1]]);
});
