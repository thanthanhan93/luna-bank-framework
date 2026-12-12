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
      unreliable: [],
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

test('shapeLiveRules shapes graphify shares, role order, prev shares, and empty/null states', () => {
  const base = {
    win: /** @type {'7d'} */ ('7d'),
    now: Date.now(),
    invariants: { sessionsChecked: {}, byInv: {}, unreliable: [], total: 0, prevTotal: 0, mergeWithoutApproval: 0, prevMergeWithoutApproval: 0, violations: [] },
    guards: { rows: [], errors: 0, prev: { blocks: 0, injects: 0, errors: 0, neverFiring: 0 } },
    findings: { total: 0, reviews: 0, prevTotal: 0, prevReviews: 0, byKind: {} },
  };

  const out = shapeLiveRules({
    ...base,
    graphify: {
      roles: [
        { role: 'unmapped', graphify: 1, grep: 9 },
        { role: 'user', graphify: 6, grep: 6 },
        { role: 'researcher', graphify: 2, grep: 2 },
        { role: 'reviewer', graphify: 3, grep: 1 },
        { role: 'subagent', graphify: 20, grep: 5 },
        { role: 'lead', graphify: 12, grep: 8 },
      ],
      total: { graphify: 36, grep: 23 },
      blocks: { total: 21, followed: 13 },
      prev: { graphify: 10, grep: 10, blocks: 8, followed: 2 },
      skipped: { opencode: 4 },
    },
  });

  assert.deepEqual(out.graphify.rows.map((r) => r.role), ['lead', 'reviewer', 'researcher', 'user', 'other']);
  assert.deepEqual(out.graphify.rows[4], { role: 'other', graphify: 21, grep: 14, share: 21 / 35 });
  assert.deepEqual(out.graphify.rows[3], { role: 'user', graphify: 6, grep: 6, share: 0.5 });
  assert.equal(out.graphify.rows[0].share, 12 / 20);
  assert.equal(out.graphify.kpis.graphifyShare, 36 / 59);
  assert.equal(out.graphify.kpis.prevGraphifyShare, 0.5);
  assert.equal(out.graphify.kpis.blockedUsed, 13 / 21);
  assert.equal(out.graphify.kpis.prevBlockedUsed, 0.25);
  assert.equal(out.graphify.kpis.followed, 13);
  assert.equal(out.graphify.kpis.total, 21);
  assert.equal(out.graphify.skippedOpencode, 4);
  assert.equal(out.graphify.empty, false);

  const zeroSums = shapeLiveRules({
    ...base,
    graphify: {
      roles: [],
      total: { graphify: 0, grep: 0 },
      blocks: { total: 0, followed: 0 },
      prev: { graphify: 0, grep: 0, blocks: 0, followed: 0 },
      skipped: { opencode: 0 },
    },
  });
  assert.equal(zeroSums.graphify.kpis.graphifyShare, null);
  assert.equal(zeroSums.graphify.kpis.prevGraphifyShare, null);
  assert.equal(zeroSums.graphify.kpis.blockedUsed, null);
  assert.equal(zeroSums.graphify.kpis.prevBlockedUsed, null);
  assert.equal(zeroSums.graphify.empty, true);

  const nullGraphify = shapeLiveRules({ ...base, graphify: null });
  assert.deepEqual(nullGraphify.graphify.rows, []);
  assert.equal(nullGraphify.graphify.kpis.graphifyShare, null);
  assert.equal(nullGraphify.graphify.kpis.blockedUsed, null);
  assert.equal(nullGraphify.graphify.empty, true);
});

test('shapeLiveRules marks cells and feed rows of unreliable invariants reliable:false and the rest reliable:true', () => {
  const now = Date.now();
  const out = shapeLiveRules({
    win: '7d',
    now,
    invariants: {
      sessionsChecked: {},
      byInv: { L1: 1, L2: 1 },
      unreliable: ['L2'],
      total: 2,
      prevTotal: 0,
      mergeWithoutApproval: 0,
      prevMergeWithoutApproval: 0,
      violations: [
        { inv: 'L1', role: 'lead', evidence: 1, detail: 'a', session: 's-1', cli: 'claude', ts: new Date(now).toISOString() },
        { inv: 'L2', role: 'lead', evidence: 1, detail: 'b', session: 's-2', cli: 'claude', ts: new Date(now).toISOString() },
      ],
    },
    guards: { rows: [], errors: 0, prev: { blocks: 0, injects: 0, errors: 0, neverFiring: 0 } },
    findings: { total: 0, reviews: 0, prevTotal: 0, prevReviews: 0, byKind: {} },
  });
  const cells = out.groups.flatMap((g) => g.cells);
  assert.equal(cells.find((c) => c.id === 'L1')?.reliable, true);
  assert.equal(cells.find((c) => c.id === 'L2')?.reliable, false);
  assert.deepEqual(out.feed.map((f) => [f.inv, f.reliable]), [['L1', true], ['L2', false]]);
});
