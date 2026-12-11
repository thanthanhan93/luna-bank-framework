// Audit cost panels drawn per backlog item: most expensive items and cost per item by kind. Used by: bin/feature/ui/core/audit-catalog.mjs.
import { F, hbars, legend, panel } from './charts.mjs';
import { comparePeriods, periodKind } from '../../../entity/period.mjs';

const MEASURE = 'cost-per-item';
const WEEKS = 4;

/** Backlog item kinds in legend order, with the colour each keeps on every panel. */
export const ITEM_KINDS = /** @type {ReadonlyArray<readonly [string, string, string]>} */ ([
  ['feat', 'Feature', 'var(--c1)'],
  ['fix', 'Fix', 'var(--c2)'],
  ['chore', 'Chore', 'var(--c3)'],
  ['decision', 'Decision', 'var(--c4)'],
  ['other', 'No kind', 'var(--c-other)'],
]);

/** @param {string} kind */
const kindOf = (kind) => ITEM_KINDS.find((k) => k[0] === kind) ?? ITEM_KINDS[ITEM_KINDS.length - 1];

/** @param {import('./audit-data.mjs').MeasureRow[]} results @param {string} part Weekly rows of one id family, newest four weeks. */
function recentRows(results, part) {
  const prefix = `${MEASURE}.${part}.`;
  const rows = (results || []).filter((r) => r && !r.error && typeof r.id === 'string' && r.id.startsWith(prefix) && r.value != null && periodKind(r.period) === 'week');
  const weeks = [...new Set(rows.map((r) => /** @type {string} */ (r.period)))].sort(comparePeriods).slice(-WEEKS);
  return rows.filter((r) => weeks.includes(/** @type {string} */ (r.period))).map((r) => ({ rest: String(r.id).slice(prefix.length), value: Number(r.value), n: r.n ?? 0 }));
}

/** @param {import('./audit-data.mjs').MeasureRow[]} results @returns {Array<{ id: string, kind: string, usd: number, prs: number }>} The ten costliest items of the last four weeks. */
export function topItems(results) {
  const prs = new Map();
  for (const { rest, value } of recentRows(results, 'merged')) prs.set(rest, Math.max(prs.get(rest) ?? 0, value));
  const byId = /** @type {Map<string, { id: string, kind: string, usd: number, prs: number }>} */ (new Map());
  for (const { rest, value } of recentRows(results, 'item')) {
    const dot = rest.indexOf('.');
    const id = rest.slice(dot + 1);
    const g = byId.get(id) ?? { id, kind: rest.slice(0, dot), usd: 0, prs: prs.get(id) ?? 0 };
    g.usd += value;
    byId.set(id, g);
  }
  return [...byId.values()].sort((a, b) => b.usd - a.usd || a.id.localeCompare(b.id)).slice(0, 10);
}

/** @param {import('./audit-data.mjs').MeasureRow[]} results @returns {Array<{ kind: string, p50: number, p95: number, items: number }>} Per kind, the item-weighted mean of the weekly p50 and p95 of the last four weeks. */
export function kindBands(results) {
  /** @type {Map<string, { p50: number, p95: number, w50: number, w95: number, items: number }>} */
  const byKind = new Map();
  for (const { rest, value, n } of recentRows(results, 'kind')) {
    const dot = rest.lastIndexOf('.');
    const kind = rest.slice(0, dot);
    const stat = rest.slice(dot + 1);
    if (stat !== 'p50' && stat !== 'p95') continue;
    const g = byKind.get(kind) ?? { p50: 0, p95: 0, w50: 0, w95: 0, items: 0 };
    const w = n || 1;
    if (stat === 'p50') { g.p50 += value * w; g.w50 += w; g.items += n; } else { g.p95 += value * w; g.w95 += w; }
    byKind.set(kind, g);
  }
  return ITEM_KINDS.flatMap(([kind]) => {
    const g = byKind.get(kind);
    return g && g.w50 && g.w95 ? [{ kind, p50: g.p50 / g.w50, p95: g.p95 / g.w95, items: g.items }] : [];
  });
}

/** @param {{ id: string, title: string, span: number, help: string }} def @param {import('./dashboard-shell.mjs').DashShellState} state @param {import('./charts.mjs').PanelSpec[]} drawQueue @param {string} html @param {{ leg?: string, draw?: (w: number) => string, table?: unknown[][] }} [body] */
function shell(def, state, drawQueue, html, body = {}) {
  return panel({ id: def.id, t: def.title, span: def.span, help: def.help, html, ...body }, drawQueue, { lens: state.lens });
}

const EMPTY = '<div class="row"><span class="grow mute">No recorded periods yet.</span></div>';

/** @param {import('./audit-data.mjs').MeasureRow[]} results @param {{ id: string, title: string, span: number, help: string }} def @param {import('./dashboard-shell.mjs').DashShellState} state @param {import('./charts.mjs').PanelSpec[]} drawQueue */
export function renderItemBarsPanel(results, def, state, drawQueue) {
  const items = topItems(results);
  if (!items.length) return shell(def, state, drawQueue, EMPTY);
  const prText = (/** @type {number} */ n) => (n ? `· ${n} PR${n > 1 ? 's' : ''}` : '· no merge');
  const kinds = ITEM_KINDS.filter(([k]) => items.some((i) => i.kind === k));
  return shell(def, state, drawQueue, '', {
    leg: legend(kinds.map(([, name, c]) => [name, c])),
    draw: () => hbars(items.map((i) => ({ l: i.id, v: i.usd, c: kindOf(i.kind)[2], sub: prText(i.prs), tip: `${i.id}: ${F.usd(i.usd)}, ${kindOf(i.kind)[1]}, ${i.prs ? `${i.prs} merged PR${i.prs > 1 ? 's' : ''}` : 'no merged PR'}` })), { f: F.usd, lw: 230, vw: 130 }),
    table: [['item', 'kind', 'usd', 'merged PRs'], ...items.map((i) => [i.id, kindOf(i.kind)[1], F.usd(i.usd), String(i.prs)])],
  });
}

/** @param {import('./audit-data.mjs').MeasureRow[]} results @param {{ id: string, title: string, span: number, help: string }} def @param {import('./dashboard-shell.mjs').DashShellState} state @param {import('./charts.mjs').PanelSpec[]} drawQueue */
export function renderKindBandsPanel(results, def, state, drawQueue) {
  const bands = kindBands(results);
  if (!bands.length) return shell(def, state, drawQueue, EMPTY);
  const mx = Math.max(...bands.map((b) => b.p95));
  return shell(def, state, drawQueue, '', {
    leg: legend(bands.map((b) => [kindOf(b.kind)[1], kindOf(b.kind)[2]])),
    draw: () => hbars(bands.map((b) => ({ l: kindOf(b.kind)[1], v: b.p95, lo: b.p50, c: kindOf(b.kind)[2], text: `${F.usd(b.p50)} – ${F.usd(b.p95)}`, tip: `${kindOf(b.kind)[1]}: p50 ${F.usd(b.p50)}, p95 ${F.usd(b.p95)}` })), { f: F.usd, max: mx, lw: 90, vw: 130 }),
    table: [['kind', 'p50', 'p95', 'item-weeks'], ...bands.map((b) => [kindOf(b.kind)[1], F.usd(b.p50), F.usd(b.p95), String(b.items)])],
  });
}
