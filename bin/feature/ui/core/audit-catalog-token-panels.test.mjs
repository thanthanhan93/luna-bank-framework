import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_KPIS, AUDIT_PANELS, buildKpiItem, renderCatalogTopic } from './audit-catalog.mjs';
import { createShellState } from './dashboard-shell.mjs';
import { isoWeek, shiftPeriod } from '../../../entity/period.mjs';
import { withKinds } from './testkit.mjs';

const TYPES = ['in', 'cache-write', 'cache-read', 'out'];
const MIX = 'token-mix-by-type-week';
const DIST = 'session-cost-distribution-week';
const BUCKETS = ['lt-0p10', '0p10-0p50', '0p50-1', '1-2', '2-5', '5-10', '10-20', '20-50', 'ge-50'];

/** @param {'week' | 'day' | 'month'} per */
function costState(per = 'week') {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'cost';
  state.per = per;
  return state;
}

/** @param {string} week @param {number[]} tokens in, cache write, cache read, out @param {number[]} shares */
const mixRows = (week, tokens, shares) => TYPES.flatMap((t, i) => [
  { id: `${MIX}.tokens.${t}`, period: week, value: tokens[i], n: 2, unit: 'tokens', missing: [] },
  { id: `${MIX}.share.${t}`, period: week, value: shares[i], n: 2, num: shares[i] * 100, den: 100, unit: 'share', missing: [] },
]);

/** @param {string} week @param {Record<string, [number, number]>} perBucket sessions and USD by bucket key @param {Array<[string, string, string, number, string?]>} top */
const distRows = (week, perBucket, top = []) => [
  ...BUCKETS.flatMap(b => [
    { id: `${DIST}.n.${b}`, period: week, value: perBucket[b]?.[0] ?? 0, n: perBucket[b]?.[0] ?? 0, unit: 'sessions', missing: [] },
    { id: `${DIST}.usd.${b}`, period: week, value: perBucket[b]?.[1] ?? 0, n: perBucket[b]?.[0] ?? 0, unit: 'usd', missing: [] },
  ]),
  ...top.map(([platform, session, project, usd, role], i) => ({ id: `${DIST}.top.${i + 1}`, period: week, value: usd, n: 1, unit: 'usd', missing: [], covers: { platform, session, project, role } })),
];

test('Token mix: default est. cost share with four-type legend, toggle, and Table view columns', () => {
  const results = withKinds([...mixRows('2026-W44', [100, 20, 800, 10], [0.2, 0.1, 0.1, 0.6]), ...mixRows('2026-W45', [90, 10, 900, 20], [0.1, 0.1, 0.2, 0.6])]);
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const queue = [];
  const html = renderCatalogTopic('cost', results, costState(), queue).html;
  assert.ok(html.includes('id="p-a-tokmix"'));
  for (const name of ['Fresh input', 'Cache write', 'Cache read', 'Output']) assert.ok(html.includes(name), name);
  assert.ok(html.includes('data-mix="share" aria-pressed="true"'));
  assert.ok(html.includes('data-mix="tok" aria-pressed="false"'));
  assert.ok(html.includes('Fresh input %') && html.includes('Fresh input tok'));
  assert.ok(html.includes('60.0%'));
  const draw = queue.find(d => d.id === 'a-tokmix')?.draw;
  assert.ok(draw);
  const svg = draw(600);
  assert.ok(svg.includes('100%'), 'share mode axis tops at 100%');
  for (const c of ['--c1', '--c2', '--c3', '--c4']) assert.ok(svg.includes(`var(${c})`), c);
});

test('Token mix: the Tokens toggle draws token counts, not shares', () => {
  const results = withKinds(mixRows('2026-W44', [100, 20, 800, 10], [0.2, 0.1, 0.1, 0.6]));
  const state = costState();
  state.mixMode = 'tok';
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const queue = [];
  const html = renderCatalogTopic('cost', results, state, queue).html;
  assert.ok(html.includes('data-mix="tok" aria-pressed="true"'));
  const svg = queue.find(d => d.id === 'a-tokmix')?.draw?.(600) ?? '';
  assert.ok(!svg.includes('100%'));
  assert.ok(svg.includes('Cache read 800'));
});

test('Token mix: with no rows the panel says so and offers no toggle', () => {
  const html = renderCatalogTopic('cost', [], costState(), []).html;
  assert.ok(html.includes('id="p-a-tokmix"'));
  assert.ok(!html.includes('data-mix='));
});

test('Session cost distribution: sums the last 4 ended weeks, draws two aligned charts, and lists the top 10 by USD', () => {
  const weeks = ['2026-W40', '2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45'];
  const results = withKinds(weeks.flatMap((w, i) => distRows(
    w,
    { 'lt-0p10': [10, 0.5], 'ge-50': [i === 0 ? 5 : 1, i === 0 ? 500 : 60] },
    [['claude-code', `sess-${w}`, 'proj', 60 + i]],
  )));
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const queue = [];
  const html = renderCatalogTopic('cost', results, costState(), queue).html;
  assert.ok(html.includes('Session cost distribution, last 4 weeks'));
  const ids = queue.map(d => d.id);
  assert.ok(ids.includes('a-dist-n') && ids.includes('a-dist-usd'));
  assert.ok(html.includes('Sessions per bucket') && html.includes('USD per bucket'));
  const nSvg = queue.find(d => d.id === 'a-dist-n')?.draw?.(500) ?? '';
  const usdSvg = queue.find(d => d.id === 'a-dist-usd')?.draw?.(500) ?? '';
  assert.ok(nSvg.includes('50+: Sessions 4'), 'W42..W45 hold one ≥$50 session each');
  assert.ok(usdSvg.includes('50+: USD $240'));
  assert.ok(nSvg.includes('&lt;0.1: Sessions 40'));
  assert.ok(html.includes('Top 4 sessions, last 4 weeks'));
  assert.ok(html.indexOf('sess-2026-W45') < html.indexOf('sess-2026-W44'), 'sorted by USD, highest first');
  assert.ok(!html.includes('sess-2026-W41'), 'weeks outside the window are left out');
  assert.ok(html.includes('data-tbl="a-dist"'), 'Table view is offered');
});

test('Session cost distribution: the top table has a role column, so a parent and its subagent of one session id read as two units', () => {
  const results = withKinds(distRows('2026-W44', { 'ge-50': [2, 90] }, [
    ['claude-code', 'shared-id', 'proj', 60, 'lead'],
    ['claude-code', 'shared-id', 'proj', 30, 'implementer'],
  ]));
  const html = renderCatalogTopic('cost', results, costState(), []).html;
  assert.ok(html.includes('<th>role</th>'), 'header names the role column');
  assert.match(html, /shared-id[\s\S]*?lead[\s\S]*?shared-id[\s\S]*?implementer/);
});

test('Session cost distribution: the running week is left out of the window', () => {
  const running = isoWeek();
  const ended = /** @type {string} */ (shiftPeriod(running, -1));
  const results = withKinds([...distRows(ended, { '1-2': [3, 4.5] }), ...distRows(running, { '1-2': [9, 13] })]);
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const queue = [];
  const html = renderCatalogTopic('cost', results, costState(), queue).html;
  const nSvg = queue.find(d => d.id === 'a-dist-n')?.draw?.(500) ?? '';
  assert.ok(nSvg.includes('1–2: Sessions 3"'));
  assert.ok(html.includes('last week'));
});

test('Cost KPIs: Cache read share of input and Top 5% sessions share of bill are graded against the previous period', () => {
  const labels = AUDIT_KPIS.cost.map(k => k.label);
  assert.ok(labels.includes('Cache read share of input'));
  assert.ok(labels.includes('Top 5% sessions share of bill'));
  const def = AUDIT_KPIS.cost.find(k => k.label === 'Top 5% sessions share of bill');
  assert.ok(def && !def.nograde && def.good === 'down');
  const results = withKinds([
    { id: `${DIST}.top5-share`, period: '2026-W43', value: 0.5, n: 20, num: 50, den: 100, unit: 'share', missing: [] },
    { id: `${DIST}.top5-share`, period: '2026-W44', value: 0.6, n: 20, num: 60, den: 100, unit: 'share', missing: [] },
  ]);
  const item = buildKpiItem(results, def, 'week');
  assert.equal(item.cur, 0.6);
  assert.equal(item.prev, 0.5);
});

test('the Token mix and Session cost distribution panels join topic Cost', () => {
  for (const id of ['a-tokmix', 'a-dist']) assert.equal(AUDIT_PANELS.find(p => p.id === id)?.topic, 'cost', id);
});
