import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fmt,
  CTX_LIMIT,
  CTX_SUB,
  freshnessState,
  freshnessChipText,
  needsYouLines,
  PARTS,
  partChars,
  scopeRow,
  sumParts,
  aggregateLiveCost,
} from './dashboard.mjs';

test('fmt formats numbers with en-US grouping and CTX_LIMIT/CTX_SUB keep expected defaults', () => {
  assert.equal(fmt(0), '0');
  assert.equal(fmt(45000), '45,000');
  assert.equal(CTX_LIMIT, 45000);
  assert.deepEqual(CTX_SUB, {
    rules: 'project rules',
    index: 'knowledge note summaries',
    skills: 'project skill index',
  });
});

test('partChars and sumParts read always-loaded shared sizes and switchable scope parts', () => {
  const sh = { glossary: 100, protocol: 200, globalRules: 300, globalSkills: 400 };
  const z = {
    scope: 'p',
    rules: 500,
    index: 600,
    lines: 10,
    skills: 700,
    parts: { rules: 500, index: 0, skills: 700 },
    session: 2200,
  };
  const always = PARTS.filter((p) => p.group === 'always');
  const sw = PARTS.filter((p) => p.group === 'switch');

  assert.equal(partChars(always[0], sh, z), 200);
  assert.equal(partChars(sw[0], sh, z), 500);
  assert.equal(partChars(sw[1], sh, z), 0);
  assert.equal(sumParts(always, sh, z), 1000);
  assert.equal(sumParts(sw, sh, z), 1200);
  assert.equal(sumParts(PARTS, sh, z), 2200);
});

test('scopeRow returns matching scope row or undefined when absent', () => {
  const rowA = { scope: 'global', rules: 0, index: 10, lines: 1, skills: 20, parts: { rules: 0, index: 0, skills: 20 }, session: 30 };
  const rowB = { scope: 'p', rules: 50, index: 20, lines: 2, skills: 30, parts: { rules: 50, index: 0, skills: 30 }, session: 90 };
  const check = { bad: [], warn: [], sizes: [rowA, rowB], shared: { glossary: 1, protocol: 2, globalRules: 3, globalSkills: 4 }, scope: 'p' };

  assert.equal(scopeRow(check, 'p'), rowB);
  assert.equal(scopeRow(check, 'missing'), undefined);
});

test('freshnessState, freshnessChipText, and needsYouLines reflect fresh, stale, never, and running states', () => {
  const now = 1_700_000_000_000;
  const day = 86_400_000;

  const fresh = freshnessState({
    snapshot: { lastAt: now - 3_600_000, periodMs: day, running: false },
    curate: { lastAt: now - 2 * day, periodMs: 7 * day, running: false },
  }, now);
  assert.ok(fresh);
  assert.deepEqual(fresh.staleKinds, []);
  assert.equal(freshnessChipText(fresh), 'snap 1h ago · curate 2d ago');
  assert.deepEqual(needsYouLines(fresh), []);

  const stale = freshnessState({
    snapshot: { lastAt: now - 2 * day, periodMs: day, running: false },
    curate: { lastAt: null, periodMs: 7 * day, running: false },
  }, now);
  assert.ok(stale);
  assert.deepEqual(stale.staleKinds, ['snapshot', 'curate']);
  assert.equal(freshnessChipText(stale), '⚠ snap 2d ago · ⚠ curate never');
  const lines = needsYouLines(stale);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].kind, 'snapshot');
  assert.match(lines[0].text, /Audit snapshot is 2d old/);
  assert.equal(lines[0].command, 'bank audit snapshot --due');
  assert.equal(lines[1].kind, 'curate');
  assert.match(lines[1].text, /Background curate has never run/);
  assert.equal(lines[1].command, 'bank curate-bg');

  const running = freshnessState({
    snapshot: { lastAt: null, periodMs: day, running: true },
    curate: { lastAt: now - 10 * day, periodMs: 7 * day, running: true },
  }, now);
  assert.ok(running);
  assert.deepEqual(running.staleKinds, []);
  assert.equal(freshnessChipText(running), 'snap running · curate running');
  assert.deepEqual(needsYouLines(running), []);
});

test('aggregateLiveCost computes costPerTask excluding dispatcher, bucketing other roles, sorting by total desc with unassigned pinned last', () => {
  const now = 1_700_000_000_000;
  /** @param {string} item @param {string} role @param {number} usd @param {number} totalTok @returns {import('./dashboard.mjs').LiveCostRow} */
  const row = (item, role, usd, totalTok) => ({
    session: `${item}-${role}`,
    cli: 'claude',
    role,
    item,
    model: 'claude-sonnet-4-5',
    tokens: { in: totalTok, out: 0, cacheRead: 0, cacheWrite: 0, total: totalTok },
    usd,
    startedMs: now - 60000,
    updatedMs: now - 1000,
    running: false,
  });

  const agg = aggregateLiveCost({
    now,
    rows: [
      row('lbf-101', 'lead', 1.0, 100),
      row('lbf-101', 'implementer', 2.0, 200),
      row('lbf-101', 'reviewer', 0.5, 50),
      row('lbf-101', 'dumbee', 0.25, 25),
      row('lbf-101', 'dispatcher', 9.0, 900),
      row('lbf-102', 'implementer', 5.0, 500),
      row('lbf-103', 'dispatcher', 4.0, 400),
      row('unassigned', 'unassigned', 10.0, 1000),
    ],
  }, 'today', 'usd');

  assert.deepEqual(agg.costPerTask, [
    { item: 'lbf-102', total: 5.0, byRole: { lead: 0, implementer: 5.0, reviewer: 0, other: 0 } },
    { item: 'lbf-101', total: 3.75, byRole: { lead: 1.0, implementer: 2.0, reviewer: 0.5, other: 0.25 } },
    { item: 'unassigned', total: 10.0, byRole: { lead: 0, implementer: 0, reviewer: 0, other: 10.0 } },
  ]);

  const aggTok = aggregateLiveCost({
    now,
    rows: [row('lbf-101', 'lead', 1.0, 1200)],
  }, 'today', 'tok');
  assert.deepEqual(aggTok.costPerTask, [
    { item: 'lbf-101', total: 1200, byRole: { lead: 1200, implementer: 0, reviewer: 0, other: 0 } },
    { item: 'unassigned', total: 0, byRole: { lead: 0, implementer: 0, reviewer: 0, other: 0 } },
  ]);

  const emptyAgg = aggregateLiveCost({ now, rows: [] }, 'today', 'usd');
  assert.deepEqual(emptyAgg.costPerTask, [
    { item: 'unassigned', total: 0, byRole: { lead: 0, implementer: 0, reviewer: 0, other: 0 } },
  ]);
});

test('aggregateLiveCost builds daily series for 7d, 2w, and 1m windows', () => {
  const day = 86_400_000;
  const now = new Date().setHours(14, 0, 0, 0);
  /** @param {string} session @param {number} daysAgo @param {number} usd @returns {import('./dashboard.mjs').LiveCostRow} */
  const row = (session, daysAgo, usd) => ({
    session,
    cli: 'claude',
    role: 'lead',
    item: 'lbf-184',
    model: 'claude-sonnet-4-5',
    tokens: { in: 100, out: 50, cacheRead: 0, cacheWrite: 0, total: 150 },
    usd,
    startedMs: now - daysAgo * day,
    updatedMs: now - daysAgo * day,
    running: false,
  });

  const rows = [
    row('s-today', 0, 1.0),
    row('s-10d', 10, 2.5),
    row('s-20d', 20, 4.0),
  ];

  const agg2w = aggregateLiveCost({ now, rows }, /** @type {any} */ ('2w'), 'usd');
  assert.equal(agg2w.series.labels.length, 14);
  assert.equal(agg2w.series.values.length, 14);
  assert.equal(agg2w.series.values[3], 2.5);
  assert.equal(agg2w.series.values[13], 1.0);
  assert.equal(agg2w.series.run[13], true);
  assert.equal(agg2w.series.run[12], false);

  const agg1m = aggregateLiveCost({ now, rows }, /** @type {any} */ ('1m'), 'usd');
  assert.equal(agg1m.series.labels.length, 30);
  assert.equal(agg1m.series.values.length, 30);
  assert.equal(agg1m.series.values[9], 4.0);
  assert.equal(agg1m.series.values[19], 2.5);
  assert.equal(agg1m.series.values[29], 1.0);
  assert.equal(agg1m.series.run[29], true);
});
