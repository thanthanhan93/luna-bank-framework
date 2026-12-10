import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMeasures } from './reconcile-session-cost.mjs';

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
const row = (platform, session, cost, extra = {}) => ({
  week: '2026-W48',
  platform,
  session,
  parent: null,
  agent: 'main',
  model: 'claude/sonnet',
  project: 'repo',
  cost,
  costEstimated: false,
  tokens: tok,
  unmatched: 0,
  ...extra,
});

test('computeMeasures sums non-null costs per platform and returns null only when all costs are null', () => {
  const res = computeMeasures([
    row('claude-code', 's1', null),
    row('claude-code', 's2', 3),
    row('agy', 'a1', null, { costEstimated: true }),
    row('agy', 'a2', 2.5, { costEstimated: true }),
  ], '2026-W48');

  const byId = new Map(res['session-cost-usd-per-week'].map(r => [r.id, r]));
  assert.equal(byId.get('session-cost-usd-per-week.claude-code')?.value, 3);
  assert.deepEqual(byId.get('session-cost-usd-per-week.claude-code')?.missing, ['router-db']);
  assert.equal(byId.get('session-cost-usd-per-week.agy')?.value, 2.5);
  assert.deepEqual(byId.get('session-cost-usd-per-week.agy')?.missing, ['cost', 'cost-estimated']);

  const allNull = computeMeasures([
    row('agy', 'a1', null, { costEstimated: true }),
  ], '2026-W48');
  const agyOnly = allNull['session-cost-usd-per-week'].find(r => r.id === 'session-cost-usd-per-week.agy');
  assert.equal(agyOnly?.value, null);
});
