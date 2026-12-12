import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindBands, renderItemBarsPanel, renderKindBandsPanel, topItems } from './audit-catalog-items.mjs';
import { createShellState } from './dashboard-shell.mjs';
import { withKinds } from './testkit.mjs';

/** @param {string} id @param {string} period @param {number} value @param {number} [n] */
const r = (id, period, value, n = 1) => ({ id: `cost-per-item.${id}`, period, value, n, unit: 'usd' });

const ROWS = withKinds([
  r('item.feat.old-item', '2026-W40', 99),
  r('item.feat.big', '2026-W46', 10), r('item.feat.big', '2026-W47', 15), r('merged.big', '2026-W46', 1), r('merged.big', '2026-W47', 1),
  r('item.fix.small', '2026-W47', 3), r('merged.small', '2026-W47', 0),
  r('item.chore.mid', '2026-W48', 2), r('merged.mid', '2026-W48', 1),
  r('item.weird.tiny', '2026-W49', 1), r('merged.tiny', '2026-W49', 0),
  r('kind.feat.p50', '2026-W46', 2, 1), r('kind.feat.p95', '2026-W46', 4, 1),
  r('kind.feat.p50', '2026-W47', 6, 3), r('kind.feat.p95', '2026-W47', 12, 3),
  r('kind.fix.p50', '2026-W47', 1, 2), r('kind.fix.p95', '2026-W47', 2, 2),
]);

test('topItems sums an item over the last four weeks, keeps its merged PR count, and ranks by USD', () => {
  assert.deepEqual(topItems(ROWS), [
    { id: 'big', kind: 'feat', usd: 25, prs: 1 },
    { id: 'small', kind: 'fix', usd: 3, prs: 0 },
    { id: 'mid', kind: 'chore', usd: 2, prs: 1 },
    { id: 'tiny', kind: 'weird', usd: 1, prs: 0 },
  ]);
});

test('topItems keeps ten items at most', () => {
  const many = withKinds(Array.from({ length: 12 }, (_, i) => r(`item.chore.i${i}`, '2026-W47', i + 1)));
  assert.equal(topItems(many).length, 10);
  assert.equal(topItems(many)[0].id, 'i11');
});

test('kindBands weights each week\'s p50 and p95 by its item count and lists kinds in legend order', () => {
  assert.deepEqual(kindBands(ROWS), [
    { kind: 'feat', p50: 5, p95: 10, items: 4 },
    { kind: 'fix', p50: 1, p95: 2, items: 2 },
  ]);
});

test('the items panel draws one bar per item labelled with USD and PRs, and a table view', () => {
  const queue = /** @type {any[]} */ ([]);
  const html = renderItemBarsPanel(ROWS, { id: 'a-items', title: 'Most expensive items', span: 7, help: 'x' }, createShellState(), queue);
  assert.match(html, /p-a-items/);
  assert.match(html, /Feature/);
  assert.match(html, /No kind/);
  const drawn = queue[0].draw(600);
  assert.match(drawn, /\$25 /);
  assert.match(drawn, /· 1 PR/);
  assert.match(drawn, /· no merge/);
  assert.equal(queue[0].table[1][0], 'big');
});

test('the kind panel draws each band from p50 to p95 with its range as text', () => {
  const queue = /** @type {any[]} */ ([]);
  renderKindBandsPanel(ROWS, { id: 'a-kind', title: 'Item total cost, by kind', span: 5, help: 'x' }, createShellState(), queue);
  const drawn = queue[0].draw(400);
  assert.match(drawn, /\$5\.00 – \$10</);
  assert.match(drawn, /left:50%/);
});

test('both panels say there is no data when the measure has no rows', () => {
  for (const render of [renderItemBarsPanel, renderKindBandsPanel]) {
    assert.match(render([], { id: 'a-x', title: 'T', span: 6, help: 'x' }, createShellState(), []), /No recorded periods yet/);
  }
});
