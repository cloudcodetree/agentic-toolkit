// Fake answers for the third-party hosts the app calls. The run's network guard sends every
// request for a host in HOSTS here; any other host outside the app is refused and reported.
// List every third-party host the app calls, and answer each path a scenario needs.
//
// answer({ method, url, body }, switches, seen) returns one of:
//   { status, headers, body }   the answer
//   { gap: url }                no fake for this request: it gets a 404 and a note on the report
//   { hang: true }              never answered, so the app's own deadline has to end it
// Add delayMs to any answer to slow it. `switches` is the scenario's "standin" object, for
// failure paths such as { "fail": "status" }. `seen` lasts one scenario, for once-only failures.

export const HOSTS = ['api.example.test'];

const json = (body, status = 200) => ({ status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function answer({ method, url }, switches = {}, seen = new Set()) {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'api.example.test' && method === 'GET' && pathname === '/v1/status') {
    if (switches.fail === 'status') return json({ error: 'stand-in failure switch' }, 500);
    if (switches.fail === 'status-once' && !seen.has('status')) { seen.add('status'); return json({ error: 'failed once' }, 500); }
    return json({ ok: true, message: 'All systems normal' });
  }
  return { gap: url };
}
