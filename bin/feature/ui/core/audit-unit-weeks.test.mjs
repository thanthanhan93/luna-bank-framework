import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeUnitWeeks } from './audit-unit-weeks.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, buildKpiItem, renderCatalogPanel } from './audit-catalog.mjs';
import { createShellState } from './dashboard-shell.mjs';
import { withKinds } from './testkit.mjs';

const ID = 'unit-minutes-by-role';
/** @param {string} cli @param {string} role @param {string} week @param {number} p50 @param {number} p95 @param {number} n */
const wk = (cli, role, week, p50, p95, n) => [
  { id: `${ID}.${cli}.${role}.p50`, period: week, value: p50, n },
  { id: `${ID}.${cli}.${role}.p95`, period: week, value: p95, n },
];
/** @param {any[]} rows @param {string} role */
const mini = (rows, role) => /** @type {import('./audit-unit-weeks.mjs').UnitMini} */ (shapeUnitWeeks(withKinds(rows), ID).find((m) => m.role === role));
/** @param {import('./audit-unit-weeks.mjs').UnitMini} m @param {string} cli */
const pts = (m, cli) => /** @type {import('./audit-unit-weeks.mjs').UnitCliBars} */ (m.clis.find((c) => c.cli === cli)).points;
/** @param {import('./audit-unit-weeks.mjs').UnitMini[]} minis @param {string} role */
const byRole = (minis, role) => /** @type {import('./audit-unit-weeks.mjs').UnitMini} */ (minis.find((m) => m.role === role));

test('weeks with fewer than 5 units are low, 5 or more are not', () => {
  const m = mini([...wk('claude', 'lead', '2026-W47', 10, 20, 4), ...wk('claude', 'lead', '2026-W48', 10, 20, 5)], 'lead');
  assert.deepEqual(pts(m, 'claude').map((p) => p?.low), [true, false]);
});

test('a p95 above 4x the top p50 is clipped and does not set the scale; low-n outliers neither set it nor get clipped', () => {
  const m = mini([
    ...wk('claude', 'lead', '2026-W46', 10, 15, 9),
    ...wk('claude', 'lead', '2026-W47', 8, 400, 9),
    ...wk('opencode', 'lead', '2026-W47', 5, 9000, 2),
  ], 'lead');
  assert.ok(Math.abs(m.max - 44) < 1e-9);
  assert.deepEqual(pts(m, 'claude').map((p) => p?.clipped), [false, true]);
  assert.equal(/** @type {any} */ (pts(m, 'opencode')[1]).clipped, false);
  assert.equal(/** @type {any} */ (pts(m, 'opencode')[1]).low, true);
});

test('clipping threshold is strictly above 4x the top p50, and never applies to low-n points', () => {
  const clip = (/** @type {number} */ p95, /** @type {number} */ n) => /** @type {any} */ (pts(mini([...wk('claude', 'lead', '2026-W47', 10, p95, n)], 'lead'), 'claude')[0]).clipped;
  assert.equal(clip(42, 9), true);
  assert.equal(clip(40, 9), false);
  assert.equal(clip(9000, 2), false);
});

test('role ? and unknown roles fold into other; researcher has its own mini', () => {
  const rows = [...wk('claude', '?', '2026-W48', 3, 6, 6), ...wk('claude', 'brainstormer', '2026-W48', 4, 8, 6), ...wk('agy', 'researcher', '2026-W48', 2, 5, 6)];
  const minis = shapeUnitWeeks(withKinds(rows), ID);
  assert.equal(pts(byRole(minis, 'other'), 'claude').length, 1);
  assert.equal(/** @type {any} */ (pts(byRole(minis, 'researcher'), 'agy')[0]).p50, 2);
  assert.equal(byRole(minis, 'lead').clis.length, 0);
});

test('a skipped week stays an empty slot and a half-row week is dropped', () => {
  const m = mini([
    ...wk('claude', 'lead', '2026-W46', 10, 20, 9),
    ...wk('claude', 'lead', '2026-W48', 10, 20, 9),
    ...wk('agy', 'lead', '2026-W47', 1, 2, 9).slice(0, 1),
  ], 'lead');
  assert.deepEqual(m.weeks, ['2026-W46', '2026-W48']);
  assert.equal(m.clis.some((c) => c.cli === 'agy'), false);
  const skip = mini([...wk('claude', 'lead', '2026-W46', 10, 20, 9), ...wk('claude', 'lead', '2026-W48', 10, 20, 9), ...wk('agy', 'lead', '2026-W47', 1, 2, 9)], 'lead');
  assert.deepEqual(pts(skip, 'claude').map((p) => p && p.week), ['2026-W46', null, '2026-W48']);
});

test('the rendered panel draws range bars with a clipped arrow label, a faded dashed low-n bar and no filled area', () => {
  const rows = withKinds([
    ...wk('claude-code', 'lead', '2026-W47', 10, 18, 9),
    ...wk('claude-code', 'lead', '2026-W48', 9, 500, 9),
    ...wk('opencode', 'lead', '2026-W48', 4, 6, 2),
  ]);
  const state = createShellState();
  state.lens = 'audit';
  /** @type {any[]} */
  const queue = [];
  const def = /** @type {any} */ (AUDIT_PANELS.find((p) => p.id === 'a-unit'));
  const html = renderCatalogPanel(rows, def, state, queue);
  assert.match(html, /fewer than 5 units/);
  assert.match(html, /class="minis" style="display:grid;/);
  const svg = queue.find((q) => q.id === 'um-lead').draw(600);
  assert.match(svg, /p95 500m ↑/);
  assert.match(svg, /stroke-dasharray="2 2"[^>]*opacity=".4"|opacity=".4"[^>]*stroke-dasharray="2 2"/);
  assert.doesNotMatch(svg, /<path d="M[^"]*Z" fill="var\(--c\d\)" fill-opacity="\.16"/);
  assert.match(html, /2 \(low\)/);
});

test('Lead unit p95 KPI reads the weekly rows', () => {
  const rows = withKinds([...wk('claude', 'lead', '2026-W47', 10, 20, 9), ...wk('claude', 'lead', '2026-W48', 10, 25, 9)]);
  const def = /** @type {any} */ (AUDIT_KPIS.workers.find((k) => k.label === 'Lead unit p95'));
  assert.equal(buildKpiItem(rows, def, 'week').cur, 25);
});
