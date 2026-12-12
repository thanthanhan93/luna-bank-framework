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

test('aggregateLiveCost counts a subagent row under its parent session for session and running counts while charging its spend to its own role', () => {
  const now = 1_700_000_000_000;
  /** @param {string} session @param {string} role @param {number} usd @param {boolean} running @param {string} [parent] @returns {import('./dashboard.mjs').LiveCostRow} */
  const row = (session, role, usd, running, parent) => ({
    session,
    cli: 'claude',
    role,
    item: 'lbf-200',
    model: 'claude-sonnet-4-5',
    tokens: { in: 10, out: 0, cacheRead: 0, cacheWrite: 0, total: 10 },
    usd,
    startedMs: now - 60000,
    updatedMs: now - 1000,
    running,
    ...(parent ? { parent } : {}),
  });

  const agg = aggregateLiveCost({
    now,
    rows: [
      row('lead-1', 'lead', 1.0, false),
      row('sub-a', 'implementer', 2.0, true, 'lead-1'),
      row('sub-b', 'reviewer', 0.5, true, 'lead-1'),
    ],
  }, 'today', 'usd');

  assert.equal(agg.sessionCount, 1);
  assert.equal(agg.byCli.claude.sessions, 1);
  assert.equal(agg.runningCount, 1);
  assert.equal(agg.totalUsd, 3.5);
  assert.deepEqual(agg.costPerTask[0].byRole, { lead: 1.0, implementer: 2.0, reviewer: 0.5, curate: 0, researcher: 0, user: 0, other: 0 });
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
      row('unassigned', 'user', 10.0, 1000),
    ],
  }, 'today', 'usd');

  assert.deepEqual(agg.costPerTask, [
    { item: 'lbf-102', total: 5.0, byRole: { lead: 0, implementer: 5.0, reviewer: 0, curate: 0, researcher: 0, user: 0, other: 0 } },
    { item: 'lbf-101', total: 3.75, byRole: { lead: 1.0, implementer: 2.0, reviewer: 0.5, curate: 0, researcher: 0, user: 0, other: 0.25 } },
    { item: 'unassigned', total: 10.0, byRole: { lead: 0, implementer: 0, reviewer: 0, curate: 0, researcher: 0, user: 10.0, other: 0 } },
  ]);

  const aggTok = aggregateLiveCost({
    now,
    rows: [row('lbf-101', 'lead', 1.0, 1200)],
  }, 'today', 'tok');
  assert.deepEqual(aggTok.costPerTask, [
    { item: 'lbf-101', total: 1200, byRole: { lead: 1200, implementer: 0, reviewer: 0, curate: 0, researcher: 0, user: 0, other: 0 } },
    { item: 'unassigned', total: 0, byRole: { lead: 0, implementer: 0, reviewer: 0, curate: 0, researcher: 0, user: 0, other: 0 } },
  ]);

  const emptyAgg = aggregateLiveCost({ now, rows: [] }, 'today', 'usd');
  assert.deepEqual(emptyAgg.costPerTask, [
    { item: 'unassigned', total: 0, byRole: { lead: 0, implementer: 0, reviewer: 0, curate: 0, researcher: 0, user: 0, other: 0 } },
  ]);
});

test('aggregateLiveCost gives researcher, curate and the owner session (user) their own segment', () => {
  const now = 1_700_000_000_000;
  /** @param {string} role @param {number} usd @returns {import('./dashboard.mjs').LiveCostRow} */
  const row = (role, usd) => ({
    session: role,
    cli: 'claude',
    role,
    item: 'lbf-7',
    model: 'claude-sonnet-4-5',
    tokens: { in: 10, out: 0, cacheRead: 0, cacheWrite: 0, total: 10 },
    usd,
    startedMs: now - 60000,
    updatedMs: now - 1000,
    running: false,
  });
  const agg = aggregateLiveCost({
    now,
    rows: [row('researcher', 2), row('curate-writer', 3), row('user', 7), row('thinker', 1)],
  }, 'today', 'usd');
  const task = agg.costPerTask.find((t) => t.item === 'lbf-7');
  assert.deepEqual(task, { item: 'lbf-7', total: 13, byRole: { lead: 0, implementer: 0, reviewer: 0, curate: 3, researcher: 2, user: 7, other: 1 } });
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

  const agg2w = aggregateLiveCost({ now, rows }, '2w', 'usd');
  assert.equal(agg2w.series.labels.length, 14);
  assert.equal(agg2w.series.values.length, 14);
  assert.equal(agg2w.series.values[3], 2.5);
  assert.equal(agg2w.series.values[13], 1.0);
  assert.equal(agg2w.series.run[13], true);
  assert.equal(agg2w.series.run[12], false);

  const agg1m = aggregateLiveCost({ now, rows }, '1m', 'usd');
  assert.equal(agg1m.series.labels.length, 30);
  assert.equal(agg1m.series.values.length, 30);
  assert.equal(agg1m.series.values[9], 4.0);
  assert.equal(agg1m.series.values[19], 2.5);
  assert.equal(agg1m.series.values[29], 1.0);
  assert.equal(agg1m.series.run[29], true);
});

test('aggregateLiveCost burn rate sums each running session over its own active span, not one global span', () => {
  const hour = 3_600_000;
  const now = 1_700_000_000_000;
  /** @param {string} session @param {number} usd @param {number} tokens @param {number} startedMs @param {boolean} running @returns {import('./dashboard.mjs').LiveCostRow} */
  const row = (session, usd, tokens, startedMs, running) => ({
    session,
    cli: 'claude',
    role: 'lead',
    item: 'lbf-190',
    model: 'claude-sonnet-4-5',
    tokens: { in: tokens, out: 0, cacheRead: 0, cacheWrite: 0, total: tokens },
    usd,
    startedMs,
    updatedMs: now - 1000,
    running,
  });
  const rows = [
    row('old', 10, 1000, now - 10 * hour, true),
    row('young', 3, 300, now - hour / 2, true),
    row('idle', 99, 9900, now - 5 * hour, false),
  ];
  const usd = aggregateLiveCost({ now, rows }, 'today', 'usd');
  assert.ok(Math.abs(Number(usd.burnRate) - (10 / 10 + 3 / 0.5)) < 1e-9);
  const tok = aggregateLiveCost({ now, rows }, 'today', 'tok');
  assert.ok(Math.abs(Number(tok.burnRate) - (1000 / 10 + 300 / 0.5)) < 1e-9);
  assert.equal(aggregateLiveCost({ now, rows: [rows[2]] }, 'today', 'usd').burnRate, 0);
});

test('aggregateLiveCost buckets a row across the hours and days of its per-call buckets, not at its last update', () => {
  const hour = 3_600_000;
  const day = 86_400_000;
  const now = new Date().setHours(14, 30, 0, 0);
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const row = /** @type {import('./dashboard.mjs').LiveCostRow} */ ({
    session: 'long',
    cli: 'agy',
    role: 'lead',
    item: 'lbf-190',
    model: 'gemini',
    tokens: { in: 60, out: 0, cacheRead: 0, cacheWrite: 0, total: 60 },
    usd: 6,
    buckets: [
      [startOfToday - day + 22 * hour, 1, 10],
      [startOfToday + 9 * hour, 2, 20],
      [startOfToday + 13 * hour, 3, 30],
    ],
    startedMs: startOfToday - day + 22 * hour,
    updatedMs: now,
    running: true,
  });

  const today = aggregateLiveCost({ now, rows: [row] }, 'today', 'usd');
  assert.equal(today.series.values[9], 2);
  assert.equal(today.series.values[13], 3);
  assert.equal(today.series.values[14], 0);
  assert.equal(today.series.values.reduce((a, b) => a + b, 0), 5);

  const week = aggregateLiveCost({ now, rows: [row] }, '7d', 'tok');
  assert.equal(week.series.values[6], 50);
  assert.equal(week.series.values[5], 10);
});
