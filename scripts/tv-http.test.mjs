// Tests for the time-bounded fetching (scripts/tv-http.mjs), on a fake clock.
// Nothing is fetched from the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGetter, TimeBudgetError } from './tv-http.mjs';

// A fake clock: sleeping and each request advance it instead of real time.
function clock() {
  const c = { t: 0, slept: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => { c.slept.push(ms); c.t += ms; };
  return c;
}
const resp = (status, h = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => h[k.toLowerCase()] ?? null } });
// fetchImpl that answers from a list and costs `cost` ms per request.
function server(c, answers, cost = 200) {
  const s = { calls: 0 };
  s.fetch = async () => { c.t += cost; const a = answers[Math.min(s.calls, answers.length - 1)]; s.calls++; if (a instanceof Error) throw a; return a; };
  return s;
}
const make = (c, s, opts = {}) => createGetter({ budgetMs: 10 * 60_000, fetchImpl: s.fetch, now: c.now, sleep: c.sleep, random: () => 0, ...opts });

test('a long Retry-After is capped at 30 seconds', async () => {
  const c = clock();
  const s = server(c, [resp(429, { 'retry-after': '3600' }), resp(200)]);
  const r = await make(c, s).get('u');
  assert.equal(r.status, 200);
  assert.ok(Math.max(...c.slept) <= 30_000, `slept ${c.slept}`);
  assert.ok(c.t < 60_000);
});

test('retries network errors and 5xx, then succeeds', async () => {
  const c = clock();
  const s = server(c, [new Error('ECONNRESET'), resp(503), resp(200)]);
  assert.equal((await make(c, s).get('u')).status, 200);
  assert.equal(s.calls, 3);
});

test('gives up after the set number of attempts with the last error', async () => {
  const c = clock();
  const s = server(c, [resp(503)]);
  await assert.rejects(make(c, s).get('u'), /HTTP 503/);
  assert.equal(s.calls, 4);
});

test('does not retry a 404, and okStatuses are returned', async () => {
  const c = clock();
  const s = server(c, [resp(404)]);
  await assert.rejects(make(c, s).get('u'), /HTTP 404/);
  assert.equal(s.calls, 1);
  const s2 = server(c, [resp(404)]);
  assert.equal((await make(c, s2).get('u', { okStatuses: [404] })).status, 404);
});

test('constant throttling never runs past the time budget', async () => {
  const c = clock();
  const budgetMs = 10 * 60_000;
  const s = server(c, [resp(429, { 'retry-after': '600' })], 2_000);
  const http = make(c, s, { budgetMs });
  let failed = 0;
  // Far more requests than a real run makes (about 50).
  for (let i = 0; i < 500; i++) await http.get(`u${i}`).catch(() => failed++);
  assert.equal(failed, 500);
  // One request may still be in flight at the deadline; each is capped at 20 s.
  assert.ok(c.t <= budgetMs + 20_000, `ran for ${c.t / 1000} s`);
  assert.equal(http.budgetUsedUp(), true);
});

test('after the budget is used up, requests fail at once without calling YouTube', async () => {
  const c = clock();
  const s = server(c, [resp(200)]);
  const http = make(c, s, { budgetMs: 1_000 });
  c.t += 5_000;
  await assert.rejects(http.get('u'), TimeBudgetError);
  assert.equal(s.calls, 0);
  assert.equal(http.budgetUsedUp(), true);
});

test('a normal run does not report the budget as used up', async () => {
  const c = clock();
  const s = server(c, [resp(200)]);
  const http = make(c, s);
  for (let i = 0; i < 60; i++) { await http.get('u'); await http.wait(400); }
  assert.equal(http.budgetUsedUp(), false);
});
