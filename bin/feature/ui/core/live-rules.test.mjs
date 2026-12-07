import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeLiveRules } from './live-rules.mjs';

test('shapeLiveRules handles null payload cleanly', () => {
  const out = shapeLiveRules(null);
  assert.equal(out.kpis.violations, 0);
  assert.equal(out.kpis.blocks, 0);
  assert.equal(out.groups.length, 3);
  assert.deepEqual(out.guardRows, []);
  assert.equal(out.findingsTotal, 0);
  assert.match(out.say, /Loading/);
});

test('shapeLiveRules computes invariant levels, guard totals, and finding kinds', () => {
  const now = Date.now();
  const out = shapeLiveRules({
    win: '7d',
    now,
    invariants: {
      sessionsChecked: { lead: 4, dispatcher: 2, brainstormer: 0 },
      byInv: { L1: 1, L9: 4, D11: 2 },
      total: 7,
      prevTotal: 3,
      mergeWithoutApproval: 6,
      prevMergeWithoutApproval: 1,
      violations: [
        { inv: 'L9', role: 'lead', evidence: 1, detail: 'gh pr merge 99', session: 's-1', cli: 'claude', ts: new Date(now - 3600_000).toISOString() },
        { inv: 'L1', role: 'lead', evidence: 1, detail: 'edit other file', session: 's-2', cli: 'claude', ts: new Date(now - 7200_000).toISOString() },
      ],
    },
    guards: {
      rows: [
        { id: 'g-b', scope: 'global', effect: 'inject', runs: 50, fires: 0, block: 0, inject: 0, errors: 0 },
        { id: 'g-a', scope: 'global', effect: 'block', runs: 100, fires: 5, block: 3, inject: 2, errors: 1 },
      ],
      errors: 1,
      prev: { blocks: 2, injects: 1, errors: 0, neverFiring: 1 },
    },
    findings: {
      total: 5,
      reviews: 3,
      prevTotal: 4,
      prevReviews: 2,
      byKind: { bug: 3, test: 2 },
    },
  }, now);

  assert.equal(out.kpis.violations, 7);
  assert.equal(out.kpis.mergeWithoutApproval, 6);
  assert.equal(out.kpis.blocks, 3);
  assert.equal(out.kpis.injects, 2);
  assert.equal(out.kpis.neverFiring, 1);

  const lead = out.groups.find((g) => g.role === 'lead');
  assert.ok(lead);
  assert.equal(lead.cells.find((c) => c.id === 'L1')?.level, 2);
  assert.equal(lead.cells.find((c) => c.id === 'L9')?.level, 4);
  assert.equal(lead.cells.find((c) => c.id === 'L2')?.level, 0);
  assert.equal(out.groups.find((g) => g.role === 'brainstormer')?.rate, null);

  assert.equal(out.feed[0].level, 'act');
  assert.equal(out.feed[1].level, 'watch');
  assert.equal(out.guardRows[0].id, 'g-a');
  assert.equal(out.findingCounts.find((f) => f.key === 'bug')?.count, 3);
  assert.equal(out.findingsTotal, 5);
});
