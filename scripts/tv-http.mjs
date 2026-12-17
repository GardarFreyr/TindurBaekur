// Time-bounded HTTP for the TindurTV sync.
//
// YouTube sometimes throttles GitHub's servers (HTTP 429) and may ask us to
// wait for a long time. Unbounded waits once ran the job into its 20-minute
// timeout. Here every wait is capped, and the whole run has a time budget:
// once it is used up, requests fail at once. The sync then keeps the existing
// videos (a failed fetch never removes anything) and the run finishes cleanly.

export class TimeBudgetError extends Error {}

export function createGetter({
  budgetMs, headers = {}, fetchImpl = fetch, now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random,
  attempts = 4, timeoutMs = 20000, maxWaitMs = 30000,
}) {
  const deadline = now() + budgetMs;
  const remaining = () => deadline - now();
  let budgetHit = false;
  const outOfTime = () => {
    if (remaining() > 0) return false;
    budgetHit = true;
    return true;
  };
  // Sleep, but never longer than maxWaitMs or past the deadline.
  const wait = async (ms) => { const w = Math.min(ms, maxWaitMs, Math.max(remaining(), 0)); if (w > 0) await sleep(w); };

  // fetch with a per-request timeout, retries and backoff on network errors, 429 and 5xx.
  async function get(url, { okStatuses = [] } = {}) {
    let last = null;
    for (let i = 0; i < attempts; i++) {
      if (i) await wait(1500 * 2 ** (i - 1) + random() * 500);
      if (outOfTime()) throw last ?? new TimeBudgetError(`time budget used up before ${url}`);
      try {
        const r = await fetchImpl(url, { headers, signal: AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, remaining()))) });
        if (r.ok || okStatuses.includes(r.status)) return r;
        last = new Error(`HTTP ${r.status}`);
        if (r.status === 429) await wait((Number(r.headers.get('retry-after')) || 10) * 1000);
        else if (r.status < 500) break; // other 4xx will not get better
      } catch (e) { last = e; }
    }
    throw last;
  }

  return { get, wait, remaining, outOfTime, budgetUsedUp: () => budgetHit || remaining() <= 0 };
}
