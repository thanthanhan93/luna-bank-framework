import { test } from 'node:test';
import assert from 'node:assert/strict';
import measure from './token-mix-by-type-week.mjs';
import { runMeasure } from '../measure-run.mjs';

const unit = /** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ (measure));

/** @param {string} platform @param {string} session @param {Record<string, unknown> | null} tokens @param {Record<string, unknown>} [extra] */
const row = (platform, session, tokens, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent: null, agent: 'main', cost: 1, tokens, ...extra,
});

const ROWS = {
  'session-cost': [
    row('claude-code', 'c1', { in: 100, out: 10, cacheRead: 800, cacheWrite: 80 }),
    row('opencode', 'o1', { in: 40, out: 7, cacheRead: 0, cacheWrite: 0 }),
    row('agy', 'a1', { in: 5, out: 3, cacheRead: 90, cacheWrite: 0 }),
  ],
};

/** @param {Array<Record<string, any>>} out */
const byId = out => new Map(out.map(r => [/** @type {string} */ (r.id), r]));

test('token-mix-by-type-week: the est. cost shares of one week sum to 100%', () => {
  const out = byId(runMeasure(unit, ROWS, { now: 0, forever: {} }));
  const shares = ['in', 'cache-write', 'cache-read', 'out'].map(k => /** @type {number} */ (out.get(`token-mix-by-type-week.share.${k}`)?.value));
  assert.ok(shares.every(v => v > 0 && v < 1));
  assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 1e-12);
});

test('token-mix-by-type-week: shares weight tokens by list price', () => {
  const out = byId(runMeasure(unit, ROWS, { now: 0, forever: {} }));
  const est = 145 * 1 + 80 * 1.25 + 890 * 0.1 + 20 * 5;
  assert.equal(out.get('token-mix-by-type-week.tokens.cache-read')?.value, 890);
  assert.ok(Math.abs(/** @type {number} */ (out.get('token-mix-by-type-week.share.out')?.value) - 100 / est) < 1e-12);
});

test('token-mix-by-type-week: a row with no tokens goes to missing and adds nothing, not a zero session', () => {
  const rows = { 'session-cost': [...ROWS['session-cost'], row('claude-code', 'c2', null), row('opencode', 'o2', { in: 1, out: 1 })] };
  const out = byId(runMeasure(unit, rows, { now: 0, forever: {} }));
  for (const r of out.values()) assert.deepEqual(r.missing, ['tokens'], r.id);
  assert.equal(out.get('token-mix-by-type-week.tokens.in')?.value, 145);
  assert.equal(out.get('token-mix-by-type-week.tokens.in')?.n, 3);
});

test('token-mix-by-type-week: a week whose rows all lack tokens has no value', () => {
  const out = byId(runMeasure(unit, { 'session-cost': [row('agy', 'a1', null)] }, { now: 0, forever: {} }));
  for (const r of out.values()) assert.equal(r.value, null, r.id);
  assert.deepEqual(out.get('token-mix-by-type-week.share.in')?.missing, ['tokens']);
});
