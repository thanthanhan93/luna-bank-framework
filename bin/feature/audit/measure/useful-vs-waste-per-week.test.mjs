import { test } from 'node:test';
import assert from 'node:assert/strict';
import waste, { LAYERS } from './useful-vs-waste-per-week.mjs';
import perItem from './cost-per-item.mjs';
import weekly from './session-cost-usd-per-week.mjs';
import { runMeasure } from '../measure-run.mjs';
import { periodKind, weekOfDay } from '../../../entity/period.mjs';

const FIXTURE = waste.cases[0];
const run = (/** @type {any} */ m, /** @type {any} */ c = FIXTURE) => /** @type {Array<Record<string, any>>} */ (runMeasure(m, c.rows, { now: c.now, forever: c.forever }));

test('the layers of a week sum to that week\'s session-cost-usd-per-week bill, with every layer present', () => {
  const layers = run(waste).filter(r => LAYERS.some(l => r.id === `useful-vs-waste-per-week.${l}`));
  const bill = run(weekly, { ...FIXTURE, rows: { 'session-cost': FIXTURE.rows['session-cost'] } });
  for (const week of ['2026-W48', '2026-W49']) {
    const mine = layers.filter(r => r.period === week);
    assert.deepEqual(mine.map(r => r.id.split('.').pop()), LAYERS);
    const total = mine.reduce((a, r) => a + r.value, 0);
    const expected = bill.filter(r => r.value !== null && (periodKind(r.period) === 'day' ? weekOfDay(r.period) : r.period) === week).reduce((a, r) => a + r.value, 0);
    assert.ok(Math.abs(total - expected) < 1e-9, `${week}: layers ${total} vs bill ${expected}`);
  }
});

test('a rewrite larger than its session cost is capped, so no dollar counts twice', () => {
  const rows = { ...FIXTURE.rows, 'session-idle': FIXTURE.rows['session-idle'].map((/** @type {any} */ r) => ({ ...r, rewriteUsd: 99 })) };
  const out = run(waste, { ...FIXTURE, rows });
  const week = out.filter(r => r.period === '2026-W48' && LAYERS.some(l => r.id.endsWith(`.${l}`)));
  assert.equal(week.find(r => r.id.endsWith('.cache-rewrite'))?.value, 10);
  assert.equal(week.reduce((a, r) => a + r.value, 0), 33);
});

test('an item with no merge turns abandoned only once the abandon window has passed, and a drop run abandons it at once', () => {
  const abandonedAt = (/** @type {number} */ now, /** @type {any[]} */ orca = []) => run(waste, { ...FIXTURE, now, rows: { ...FIXTURE.rows, 'orca-run': orca } })
    .find(r => r.period === '2026-W48' && r.id.endsWith('.abandoned'))?.value;
  assert.equal(abandonedAt(Date.parse('2026-12-01T00:00:00Z')), 0);
  assert.equal(abandonedAt(Date.parse('2026-12-01T00:00:00Z'), [{ v: 1, kind: 'orca-run', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', item: 'item-b', end: 'drop' }]), 3);
  assert.equal(abandonedAt(Date.parse('2026-12-20T00:00:00Z')), 3);
});

test('a subagent row joins its parent session\'s item, and a row with no item counts as unattributed', () => {
  const out = run(perItem, perItem.cases[0]);
  const get = (/** @type {string} */ id) => out.find(r => r.id === `cost-per-item.${id}`);
  assert.equal(get('item.feat.item-c')?.value, 7.5);
  assert.equal(get('item.feat.item-c')?.n, 1);
  assert.equal(get('unattributed')?.value, 4);
});
