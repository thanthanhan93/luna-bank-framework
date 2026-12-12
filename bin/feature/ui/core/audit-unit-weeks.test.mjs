import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shapeUnitWeeks, drawUnitWeeks } from './audit-unit-weeks.mjs';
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

test('a p95 above 4x the top p50 is clipped and does not set the scale; low-n outliers do not set it but are clipped', () => {
  const m = mini([
    ...wk('claude', 'lead', '2026-W46', 10, 15, 9),
    ...wk('claude', 'lead', '2026-W47', 8, 400, 9),
    ...wk('opencode', 'lead', '2026-W47', 5, 9000, 2),
  ], 'lead');
  assert.ok(Math.abs(m.max - 44) < 1e-9);
  assert.deepEqual(pts(m, 'claude').map((p) => p?.clipped), [false, true]);
  assert.equal(/** @type {any} */ (pts(m, 'opencode')[1]).clipped, true);
  assert.equal(/** @type {any} */ (pts(m, 'opencode')[1]).low, true);
});

test('clipping: strictly above 4x top p50 or above the drawn axis, for any n', () => {
  const clip = (/** @type {number} */ p95, /** @type {number} */ n) => /** @type {any} */ (pts(mini([...wk('claude', 'lead', '2026-W47', 10, p95, n)], 'lead'), 'claude')[0]).clipped;
  assert.equal(clip(42, 9), true);
  assert.equal(clip(40, 9), false);
  assert.equal(clip(42, 9) && clip(9000, 2), true);
  const m = mini([...wk('claude', 'lead', '2026-W47', 10, 12, 9), ...wk('opencode', 'lead', '2026-W47', 10, 35, 2)], 'lead');
  assert.equal(/** @type {any} */ (pts(m, 'opencode')[0]).clipped, true);
  assert.equal(/** @type {any} */ (pts(m, 'claude')[0]).clipped, false);
});

test('a clipped low-n point draws its arrow and label with the bar fade', () => {
  const m = mini([...wk('claude', 'lead', '2026-W47', 10, 12, 9), ...wk('opencode', 'lead', '2026-W47', 10, 35, 2)], 'lead');
  const svg = drawUnitWeeks(600, m);
  assert.match(svg, /<path d="M[^"]*Z" fill="[^"]*" opacity="\.4"\/><text class="labb"[^>]*opacity="\.4"[^>]*>p95 35m ↑/);
});

test('running is the current ISO week, not the latest week with data', () => {
  const rows = withKinds(wk('claude', 'lead', '2026-W47', 10, 20, 9));
  const run = (/** @type {string} */ nowWeek) => /** @type {any} */ (pts(/** @type {any} */ (shapeUnitWeeks(rows, ID, { nowWeek }).find((x) => x.role === 'lead')), 'claude')[0]).running;
  assert.equal(run('2026-W48'), false);
  assert.equal(run('2026-W47'), true);
});

test('roles folded into other keep the largest-n row and disclose the fold count', () => {
  const rows = [...wk('claude', '?', '2026-W48', 3, 6, 4), ...wk('claude', 'brainstormer', '2026-W48', 4, 8, 7), ...wk('claude', 'lead', '2026-W48', 1, 2, 9)];
  const m = mini(rows, 'other');
  const p = /** @type {any} */ (pts(m, 'claude')[0]);
  assert.equal(pts(m, 'claude').length, 1);
  assert.equal(p.folded, 2);
  assert.equal(p.p50, 4);
  assert.equal(p.n, 7);
  assert.equal(/** @type {any} */ (pts(mini(rows, 'lead'), 'claude')[0]).folded, 1);
  assert.match(drawUnitWeeks(600, m), /shows the largest of 2 roles folded into other/);
});

test('every folded row is carried with its original role and the drawn row is the larger n', () => {
  const rows = [...wk('agy', '?', '2026-W50', 3, 6, 1), ...wk('agy', 'thinker', '2026-W50', 5, 9, 3)];
  const p = /** @type {any} */ (pts(mini(rows, 'other'), 'agy')[0]);
  assert.equal(p.n, 3);
  assert.equal(p.folded, 2);
  assert.deepEqual(p.foldedRows, [{ role: '?', cli: 'agy', week: '2026-W50', p50: 3, p95: 6, n: 1 }]);
});

test('a tie in n still lists the row that is not drawn', () => {
  const rows = [...wk('opencode', '?', '2026-W48', 3, 6, 1), ...wk('opencode', 'thinker', '2026-W48', 5, 9, 1)];
  const p = /** @type {any} */ (pts(mini(rows, 'other'), 'opencode')[0]);
  assert.equal(p.foldedRows.length, 1);
  assert.notEqual(p.foldedRows[0].p50, p.p50);
});

test('CLI aliases of one role are not a role fold', () => {
  const rows = [...wk('claude', 'lead', '2026-W48', 3, 6, 4), ...wk('claude-code', 'lead', '2026-W48', 4, 8, 7)];
  const m = mini(rows, 'lead');
  const p = /** @type {any} */ (pts(m, 'claude')[0]);
  assert.equal(p.folded, 1);
  assert.doesNotMatch(drawUnitWeeks(600, m), /folded/);
});

test('the unit-minutes data table lists folded rows under their original role', () => {
  const rows = withKinds([...wk('agy', '?', '2026-W50', 3, 6, 1), ...wk('agy', 'thinker', '2026-W50', 5, 9, 3)]);
  const def = /** @type {any} */ (AUDIT_PANELS.find((p) => p.id === 'a-unit'));
  const html = renderCatalogPanel(rows, def, createShellState(), []);
  assert.match(html, /<td[^>]*>\?<\/td>/);
  assert.match(html, /<td[^>]*>other \(thinker\)<\/td>/);
  assert.doesNotMatch(html, /<td[^>]*>other<\/td>/);
});

test('the drawn row in other keeps its original role on the point and in the tooltip', () => {
  const rows = [...wk('agy', '?', '2026-W50', 3, 6, 1), ...wk('agy', 'thinker', '2026-W50', 5, 9, 3)];
  const m = mini(rows, 'other');
  assert.equal(/** @type {any} */ (pts(m, 'agy')[0]).orig, 'thinker');
  assert.match(drawUnitWeeks(600, m), /data-tip="agy 2026-W50 \(thinker\):/);
  const q = mini([...wk('claude', '?', '2026-W50', 3, 6, 4)], 'other');
  assert.match(drawUnitWeeks(600, q), /data-tip="claude 2026-W50 \(\?\):/);
  assert.doesNotMatch(drawUnitWeeks(600, mini([...wk('claude', 'lead', '2026-W50', 3, 6, 4)], 'lead')), /data-tip="claude 2026-W50 \(/);
});

test('a user row appears in no mini and is not counted in other', () => {
  const rows = [...wk('claude', 'user', '2026-W48', 3, 6, 9), ...wk('claude', 'thinker', '2026-W48', 4, 8, 2)];
  const minis = shapeUnitWeeks(withKinds(rows), ID);
  const drawn = minis.flatMap((m) => m.clis.flatMap((c) => c.points.filter(Boolean)));
  assert.equal(drawn.length, 1);
  const p = /** @type {any} */ (pts(byRole(minis, 'other'), 'claude')[0]);
  assert.equal(p.folded, 1);
  assert.deepEqual(p.foldedRows, []);
  assert.equal(p.orig, 'thinker');
});

test('curate-* roles land in the curate mini with the original role kept', () => {
  const rows = [...wk('claude', 'curate-writer', '2026-W48', 3, 6, 9), ...wk('claude', 'curate-dedup', '2026-W48', 1, 2, 4)];
  const minis = shapeUnitWeeks(withKinds(rows), ID);
  const p = /** @type {any} */ (pts(byRole(minis, 'curate'), 'claude')[0]);
  assert.equal(p.orig, 'curate-writer');
  assert.equal(p.folded, 2);
  assert.equal(p.foldedRows[0].role, 'curate-dedup');
  assert.equal(byRole(minis, 'other').clis.length, 0);
});

test('thinker still folds into other', () => {
  const p = /** @type {any} */ (pts(mini(wk('claude', 'thinker', '2026-W48', 3, 6, 9), 'other'), 'claude')[0]);
  assert.equal(p.orig, 'thinker');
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
