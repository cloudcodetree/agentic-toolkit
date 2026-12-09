// A recorded request URL never carries a query, a fragment, userinfo or a credential-looking path
// segment: findings reach a report and a GitHub issue.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan } from '../bin/lib/issues.mjs';
import { findingsOf } from '../bin/lib/findings.mjs';
import { guard } from '../bin/lib/runner.mjs';
import { redactUrlsIn, safeUrl } from '../bin/lib/redact.mjs';

// Built from parts so no scanner reads a literal key. A made-up value.
const SECRET = ['sk', 'live', 'Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2'].join('_');

test('safeUrl keeps origin and path and drops query, fragment and userinfo', () => {
  assert.equal(safeUrl(`https://track.example.test/pixel?api_key=${SECRET}&x=1#frag`), 'https://track.example.test/pixel');
  assert.equal(safeUrl('https://user:pass@track.example.test:8443/a/b?q=1'), 'https://track.example.test:8443/a/b');
  assert.equal(safeUrl('https://track.example.test'), 'https://track.example.test/');
});

test('safeUrl redacts path segments that look like credentials and keeps ordinary ones', () => {
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJ4In0', 'c2lnbmF0dXJlLXZhbHVlLWZvci10ZXN0'].join('.');
  const out = safeUrl(`https://api.example.test/v1/accounts/${SECRET}/keys/${jwt}/a1b2c3d4e5f60718293a4b5c6d7e8f90/ghp_abcdefghijklmnop`);
  assert.equal(out, 'https://api.example.test/v1/accounts/[redacted]/keys/[redacted]/[redacted]/[redacted]');
  assert.equal(safeUrl('https://example.test/blog/a-long-readable-article-slug-about-testing'), 'https://example.test/blog/a-long-readable-article-slug-about-testing');
  assert.equal(safeUrl('https://example.test/v1/price'), 'https://example.test/v1/price');
});

test('safeUrl does not echo data: or blob: payloads', () => {
  assert.equal(safeUrl(`data:text/plain,${SECRET}`), 'data:');
  assert.ok(!safeUrl(`blob:https://x.test/${SECRET}`).includes(SECRET));
});

test('redactUrlsIn cleans every URL inside free text', () => {
  const out = redactUrlsIn(`GET https://a.test/p?token=${SECRET} failed, then http://b.test/q#${SECRET}`);
  assert.equal(out, 'GET https://a.test/p failed, then http://b.test/q');
});

function fakeContext() {
  let handler;
  return { route: async (_pattern, fn) => { handler = fn; }, fire: (href) => handler({ request: () => ({ url: () => href, method: () => 'GET', postData: () => null }), abort: async () => {}, continue: async () => {}, fulfill: async () => {} }) };
}

test('the guard records an outside request without its query, but still recognises the full URL as blocked', async () => {
  const context = fakeContext();
  const state = { current: { outside: [], gaps: [] }, blocked: new Set() };
  await guard(context, { appOrigin: 'http://localhost:4000', allow: [], standin: null, switches: {}, state });
  const href = `https://track.example.test/pixel?api_key=${SECRET}#x`;
  await context.fire(href);
  assert.deepEqual(state.current.outside, ['https://track.example.test/pixel']);
  assert.ok(!JSON.stringify(state).includes(SECRET) || state.blocked.has(href), 'the secret lives only in the in-memory blocked set');
  assert.ok(!JSON.stringify(state.current).includes(SECRET));
});

test('the guard records a stand-in gap URL without its query', async () => {
  const context = fakeContext();
  const state = { current: { outside: [], gaps: [] }, blocked: new Set() };
  const standin = { hosts: ['api.shop.test'], answer: async ({ url }) => ({ gap: url }) };
  await guard(context, { appOrigin: 'http://localhost:4000', allow: [], standin, switches: {}, state });
  await context.fire(`https://api.shop.test/v1/x?api_key=${SECRET}`);
  assert.ok(!JSON.stringify(state.current).includes(SECRET));
  assert.deepEqual(state.current.gaps, ['https://api.shop.test/v1/x']);
});

test('findings and the GitHub issue body carry no query from an older result.json', () => {
  const result = { scenario: 'buy', size: 'phone', steps: [{ index: 1, ok: true, outside: [`https://t.test/p?api_key=${SECRET}`], gaps: [`https://t.test/g?k=${SECRET}`] }] };
  const { certain, notes } = findingsOf(result);
  assert.ok(!JSON.stringify([certain, notes]).includes(SECRET));
  const [action] = plan(certain, [], new Set(['buy/phone']), 'run 1');
  assert.ok(!action.create.body.includes(SECRET));
  assert.match(action.create.body, /https:\/\/t\.test\/p/);
});
