import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cfg } from '../infra/config.mjs';
import { join9 } from './router.mjs';

/** The scan join9 replaced: every unused row with equal output tokens, nearest in time wins, first in row order on a tie. */
function naiveJoin(calls, rows) {
  const joinMs = cfg('timeouts.router_join_ms');
  const res = { cost: 0, served: {}, matched: 0, unmatched: 0, prompt: 0, cached: 0 };
  for (const c of calls) {
    const t = Date.parse(c.ts), out = c.usage.output_tokens || 0;
    let best = null;
    for (const r of rows) {
      if (r.used || r.out !== out) continue;
      const d = Math.abs(r.t - t);
      if (d <= joinMs && (!best || d < best.d)) best = { r, d };
    }
    if (!best) { res.unmatched++; continue; }
    best.r.used = true;
    res.matched++;
    res.cost += best.r.cost || 0;
    res.served[best.r.served] = (res.served[best.r.served] || 0) + 1;
    res.prompt += best.r.prompt || 0;
    res.cached += best.r.cached || 0;
  }
  return res;
}

const mkRows = () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const base = Date.parse('2026-12-07T08:00:00Z');
  return Array.from({ length: 300 }, (_, i) => ({ t: base + i * 400 + Math.floor(rnd() * 300), served: `p/m${i % 3}`, out: 1 + Math.floor(rnd() * 12), cost: rnd(), prompt: 10 + i, cached: i % 5, used: false }));
};
const mkCalls = () => Array.from({ length: 200 }, (_, i) => ({ ts: new Date(Date.parse('2026-12-07T08:00:00Z') + i * 600).toISOString(), usage: { output_tokens: 1 + (i * 7) % 14 } }));

test('join9: an output-token index returns what the full scan returned, row by row', () => {
  const calls = mkCalls();
  const rowsA = mkRows(), rowsB = mkRows();
  const got = join9(calls, rowsA);
  const want = naiveJoin(calls, rowsB);
  assert.equal(got.matched + got.unmatched, calls.length);
  assert.ok(got.matched > 20 && got.unmatched > 0);
  assert.deepEqual({ cost: got.cost, served: got.served, matched: got.matched, unmatched: got.unmatched, prompt: got.prompt, cached: got.cached }, want);
  assert.deepEqual(rowsA.map(r => r.used), rowsB.map(r => r.used));
});

test('join9: per-call joins over one rows array consume each row once, and rows added later are seen', () => {
  const rows = mkRows();
  const calls = mkCalls();
  const one = calls.reduce((n, c) => n + join9([c], rows).matched, 0);
  assert.equal(one, join9(calls, mkRows()).matched);
  assert.equal(join9(calls, null).unmatched, calls.length);
  const fresh = [{ t: Date.parse(calls[0].ts), served: 'p/new', out: calls[0].usage.output_tokens, cost: 1, prompt: 0, cached: 0, used: false }];
  assert.equal(join9([calls[0]], fresh).matched, 1);
  fresh.push({ t: Date.parse(calls[0].ts), served: 'p/new2', out: calls[0].usage.output_tokens, cost: 2, prompt: 0, cached: 0, used: false });
  assert.equal(join9([calls[0]], fresh).served['p/new2'], 1);
});
