import { test } from 'node:test';
import assert from 'node:assert/strict';
import measure from './session-cost-distribution-week.mjs';
import { runMeasure } from '../measure-run.mjs';

const unit = /** @type {Parameters<typeof runMeasure>[0]} */ (/** @type {unknown} */ (measure));

/** @param {string} platform @param {string} session @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-25T00:00:00.000Z',
  platform, session, agent: 'main', parent: null, project: 'demo', cost, ...extra,
});

/** @param {Array<Record<string, unknown>>} rows */
function run(rows) {
  /** @type {Map<string, Record<string, any>>} */
  const out = new Map();
  for (const r of /** @type {Array<Record<string, any>>} */ (runMeasure(unit, { 'session-cost': rows }, { now: 0, forever: {} }))) out.set(r.id, r);
  return out;
}
const ID = 'session-cost-distribution-week';

test('session-cost-distribution-week: bucket edges are lower-inclusive', () => {
  const edges = [[0.1, '0p10-0p50'], [0.5, '0p50-1'], [1, '1-2'], [2, '2-5'], [5, '5-10'], [10, '10-20'], [20, '20-50'], [50, 'ge-50']];
  const below = [[0.09, 'lt-0p10'], [0.49, '0p10-0p50'], [0.99, '0p50-1'], [1.99, '1-2'], [4.99, '2-5'], [9.99, '5-10'], [19.99, '10-20'], [49.99, '20-50']];
  for (const [usd, bucket] of [...edges, ...below]) {
    const out = run([row('claude-code', 's1', /** @type {number} */ (usd))]);
    assert.equal(out.get(`${ID}.n.${bucket}`)?.value, 1, `${usd} falls in ${bucket}`);
    assert.equal(out.get(`${ID}.usd.${bucket}`)?.value, usd);
  }
});

test('session-cost-distribution-week: rows of one unit sum to an edge and land on the edge bucket, not below it', () => {
  const out = run([row('claude-code', 's1', 0.06, { day: '2026-11-25' }), row('claude-code', 's1', 0.04, { day: '2026-11-26' })]);
  assert.equal(out.get(`${ID}.n.0p10-0p50`)?.value, 1);
  assert.equal(out.get(`${ID}.n.lt-0p10`)?.value, 0);
});

test('session-cost-distribution-week: a subagent or child session is its own unit in every CLI', () => {
  const out = run([
    row('claude-code', 'c1', 3), row('claude-code', 'c1', 4, { agent: 'luna-bank:implementer' }),
    row('opencode', 'ses_p', 8, { agent: 'build' }), row('opencode', 'ses_c', 6, { parent: 'ses_p', agent: 'explore' }),
    row('agy', 'a_p', 0.4, { costEstimated: true }), row('agy', 'a_c', 0.2, { parent: 'a_p', costEstimated: true }),
  ]);
  assert.equal(out.get(`${ID}.n.2-5`)?.value, 2);
  assert.equal(out.get(`${ID}.usd.2-5`)?.value, 7);
  assert.equal(out.get(`${ID}.n.5-10`)?.value, 2);
  assert.equal(out.get(`${ID}.usd.5-10`)?.value, 14);
  assert.equal(out.get(`${ID}.n.0p10-0p50`)?.value, 2);
  const total = [...out.keys()].filter(k => k.startsWith(`${ID}.n.`)).reduce((a, k) => a + /** @type {number} */ (out.get(k)?.value), 0);
  assert.equal(total, 6);
});

test('session-cost-distribution-week: top.N covers name each unit\'s role: a child by its agent type, a registered root by its role, an untracked root as user', () => {
  const rows = [row('claude-code', 'c1', 9, { agent: 'luna-bank:reviewer' }), row('claude-code', 'c1', 8), row('claude-code', 'c2', 7), row('claude-code', 'c3', 6, { agent: 'Explore' })];
  const out = /** @type {Map<string, Record<string, any>>} */ (new Map(runMeasure(unit, { 'session-cost': rows }, { now: 0, forever: { 'session-roles': { c2: 'lead' } } }).map(r => [r.id, r])));
  assert.deepEqual([1, 2, 3, 4].map(i => out.get(`${ID}.top.${i}`)?.covers?.role), ['reviewer', 'user', 'lead', 'generic']);
});

test('session-cost-distribution-week: top 5% takes ceil(units / 20) units and the top 10 list is sorted by USD', () => {
  const rows = Array.from({ length: 21 }, (_, i) => row('claude-code', `s${String(i).padStart(2, '0')}`, i === 20 ? 100 : 1));
  const out = run(rows);
  assert.equal(out.get(`${ID}.top5-share`)?.num, 101);
  assert.equal(out.get(`${ID}.top5-share`)?.den, 120);
  assert.equal(out.get(`${ID}.top.1`)?.value, 100);
  assert.deepEqual(out.get(`${ID}.top.1`)?.covers, { platform: 'claude-code', session: 's20', role: 'user', project: 'demo' });
  assert.equal(out.get(`${ID}.top.10`)?.value, 1);
  assert.equal(out.has(`${ID}.top.11`), false);
});

test('session-cost-distribution-week: an unpriced unit is left out and flagged, its priced siblings stay', () => {
  const out = run([row('claude-code', 's1', 2), row('claude-code', 's2', 5), row('claude-code', 's2', null, { agent: 'sub' })]);
  assert.equal(out.get(`${ID}.n.2-5`)?.value, 1);
  assert.equal(out.get(`${ID}.n.5-10`)?.value, 1);
  assert.deepEqual(out.get(`${ID}.n.2-5`)?.missing, ['cost']);
  assert.equal(out.get(`${ID}.top5-share`)?.n, 2);
});

test('session-cost-distribution-week: a week with no priced session has no value', () => {
  const out = run([row('claude-code', 's1', null)]);
  assert.equal(out.get(`${ID}.n.lt-0p10`)?.value, null);
  assert.equal(out.get(`${ID}.top5-share`)?.value, null);
  assert.equal(out.has(`${ID}.top.1`), false);
});

test('session-cost-distribution-week: top5-share and top.N are not rolled up from weeks, buckets are summed', () => {
  assert.equal(measure.combine('top5-share'), 'recompute');
  assert.equal(measure.combine('top.3'), 'recompute');
  assert.equal(measure.combine('usd.ge-50'), 'sum');
  assert.equal(measure.combine('n.1-2'), 'sum');
});
