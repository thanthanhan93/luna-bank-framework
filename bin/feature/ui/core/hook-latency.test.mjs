import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveHookLatencyRows, drawHookLatency, liveHookLatencyTable, shapeAuditHookLatency, auditHookLatencyTable } from './hook-latency.mjs';

const rows = () => [
  { cli: 'claude', event: 'SessionStart', p50: 5100, p95: 5400, n: 40 },
  { cli: 'opencode', event: 'PostToolUse', p50: 120, p95: 1500, n: 9 },
];

test('liveHookLatencyRows adds a ghost row for each CLI with no rows', () => {
  const out = liveHookLatencyRows({ rows: rows() });
  assert.deepEqual(out.map((r) => r.cli), ['claude', 'opencode', 'agy']);
  assert.equal('ghost' in out[2], true);
  assert.equal(liveHookLatencyRows(null).length, 3);
});

test('drawHookLatency labels rows, formats values and never says needs collector', () => {
  const svg = drawHookLatency(640, liveHookLatencyRows({ rows: rows() }));
  assert.match(svg, />claude SessionStart</);
  assert.match(svg, />5\.1 s</);
  assert.match(svg, />120 ms</);
  assert.match(svg, /p50 120 ms, p95 1\.5 s, n 9/);
  assert.match(svg, /no hook timing in this window/);
  assert.doesNotMatch(svg, /needs collector/);
});

test('liveHookLatencyTable lists cli, hook, p50, p95, n', () => {
  const t = liveHookLatencyTable(liveHookLatencyRows({ rows: rows() }));
  assert.deepEqual(t[0], ['cli', 'hook', 'p50 ms', 'p95 ms', 'n']);
  assert.deepEqual(t[1], ['claude', 'SessionStart', '5100', '5400', '40']);
  assert.deepEqual(t[3], ['agy', 'no hook timing in this window', '–', '–', '–']);
});

/** @param {string} id @param {string} period @param {number | null} value */
const m = (id, period, value) => ({ id: `hook-latency-by-event.${id}`, period, value, n: 3, unit: 'ms', combine: /** @type {const} */ ('recompute') });

test('shapeAuditHookLatency builds per-CLI week series in seconds and omits absent CLIs', () => {
  const s = shapeAuditHookLatency([
    m('claude.SessionStart.p50', '2026-W48', 4000), m('claude.SessionStart.p95', '2026-W48', 5000),
    m('claude.SessionStart.p50', '2026-W49', 5100), m('claude.SessionStart.p95', '2026-W49', 5400),
    m('opencode.SessionStart.p50', '2026-W49', 800),
    m('claude.PostToolUse.p50', '2026-W49', 100),
    { ...m('agy.SessionStart.p50', '2026-W49', null), missing: true },
  ], { nowWeek: '2026-W49' });
  assert.deepEqual(s.weeks, ['2026-W48', '2026-W49']);
  assert.deepEqual(s.run, [false, true]);
  assert.deepEqual(s.series.map((x) => x.cli), ['claude', 'opencode']);
  assert.deepEqual(s.series[0].v, [4, 5.1]);
  assert.deepEqual(s.series[0].hi, [5, 5.4]);
  assert.deepEqual(s.series[1].v, [null, 0.8]);
  assert.deepEqual(s.absent, ['agy']);
  const t = auditHookLatencyTable(s);
  assert.deepEqual(t[0], ['week', 'cli', 'p50 s', 'p95 s']);
  assert.deepEqual(t[2], ['2026-W49', 'claude', '5.1', '5.4']);
  assert.deepEqual(t[3], ['2026-W49', 'opencode', '0.8', '–']);
});

test('shapeAuditHookLatency tolerates empty input', () => {
  const s = shapeAuditHookLatency(undefined);
  assert.deepEqual(s.weeks, []);
  assert.deepEqual(s.absent, ['claude', 'opencode', 'agy']);
});

test('shapeAuditHookLatency keeps rows the measure emits with an empty missing list', () => {
  const s = shapeAuditHookLatency([{ ...m('agy.SessionStart.p50', '2026-W49', 900), missing: [] }], { nowWeek: '2026-W49' });
  assert.deepEqual(s.series.map((x) => x.cli), ['agy']);
});

test('shapeAuditHookLatency accepts day periods for per=day and leaves a week of two days without a value', () => {
  const rows = [
    m('claude.SessionStart.p50', '2026-12-08', 2000),
    m('claude.SessionStart.p95', '2026-12-08', 4000),
    m('claude.SessionStart.p50', '2026-12-10', 4000),
  ];
  const daily = shapeAuditHookLatency(rows, { per: 'day', nowDay: '2026-12-10' });
  assert.deepEqual(daily.weeks, ['2026-12-08', '2026-12-10']);
  assert.deepEqual(daily.run, [false, true]);
  assert.deepEqual(daily.series[0].v, [2, 4]);

  const weekly = shapeAuditHookLatency(rows, { per: 'week', nowWeek: '2026-W51' });
  assert.deepEqual(weekly.weeks, ['2026-W50']);
  assert.deepEqual(weekly.series[0].v, [null]);
  assert.deepEqual(weekly.series[0].hi, [4]);
});

test('shapeAuditHookLatency gives a month of two recorded weeks no percentile and passes a month of one week through', () => {
  const rows = [
    m('claude.SessionStart.p50', '2026-W47', 1000), m('claude.SessionStart.p95', '2026-W47', 2000),
    m('claude.SessionStart.p50', '2026-W48', 3000), m('claude.SessionStart.p95', '2026-W48', 6000),
    m('claude.SessionStart.p50', '2026-W50', 500), m('claude.SessionStart.p95', '2026-W50', 900),
  ];
  const monthly = shapeAuditHookLatency(rows, { per: 'month', nowMonth: '2026-12' });
  assert.deepEqual(monthly.weeks, ['2026-11', '2026-12']);
  assert.deepEqual(monthly.series[0].v, [null, 0.5]);
  assert.deepEqual(monthly.series[0].hi, [null, 0.9]);
});

test('shapeAuditHookLatency per=month shows the engine month row over the weeks of that month', () => {
  const rows = [
    m('claude.SessionStart.p50', '2026-11', 300), m('claude.SessionStart.p95', '2026-11', 5000),
    m('claude.SessionStart.p50', '2026-W45', 200), m('claude.SessionStart.p95', '2026-W45', 300),
    m('claude.SessionStart.p50', '2026-W46', 1100), m('claude.SessionStart.p95', '2026-W46', 1200),
    m('claude.SessionStart.p50', '2026-W47', 20), m('claude.SessionStart.p95', '2026-W47', 5000),
    m('claude.SessionStart.p50', '2026-W50', 500), m('claude.SessionStart.p95', '2026-W50', 900),
  ];
  const monthly = shapeAuditHookLatency(rows, { per: 'month', nowMonth: '2026-12' });
  assert.deepEqual(monthly.weeks, ['2026-11', '2026-12']);
  assert.deepEqual(monthly.series[0].v, [0.3, 0.5]);
  assert.deepEqual(monthly.series[0].hi, [5, 0.9]);
});

test('shapeAuditHookLatency per=week and per=day ignore month rows', () => {
  const rows = [
    m('claude.SessionStart.p50', '2026-11', 300), m('claude.SessionStart.p95', '2026-11', 5000),
    m('claude.SessionStart.p50', '2026-W49', 5100), m('claude.SessionStart.p95', '2026-W49', 5400),
  ];
  const weekly = shapeAuditHookLatency(rows, { per: 'week', nowWeek: '2026-W49' });
  assert.deepEqual(weekly.weeks, ['2026-W49']);
  assert.deepEqual(weekly.series[0].v, [5.1]);
  const daily = shapeAuditHookLatency([...rows, m('claude.SessionStart.p50', '2026-12-08', 2000)], { per: 'day', nowDay: '2026-12-08' });
  assert.deepEqual(daily.weeks, ['2026-12-08']);
});
