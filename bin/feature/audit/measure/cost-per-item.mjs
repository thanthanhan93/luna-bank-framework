// Measure cost-per-item, "item total cost": weekly USD of every session tied to a backlog item by directory or claim, not only its first Orca run (that is `orchestrate-usd-per-run`, "first-run cost"): (top 10 items, merged PR count) and p50/p95 USD per item kind.
import { hasPreRemovalPiWeek, percentile } from '../measure-kit.mjs';
import { resolveItem } from './role-model-cost-week.mjs';

const TOP_ITEMS = 10;
export const NO_KIND = 'other';

/** @typedef {{ cost: number | null, costEstimated?: boolean, session: string, parent?: string | null, project?: string, directory?: string }} CostRow */
/** @typedef {Record<string, Record<string, { kind: string, pr: number | null }>>} ItemFacts */

/**
 * The backlog item a session-cost row belongs to, with its kind and merged PR number.
 * @param {{ project?: string, directory?: string }} r
 * @param {{ branches?: Record<string, string>, claims?: Record<string, Record<string, string>> }} claims
 * @param {ItemFacts} facts
 */
export function itemOfRow(r, claims, facts) {
  const id = resolveItem(r, claims);
  if (!id) return null;
  const f = (r.project && facts[r.project]?.[id]) || Object.values(facts).map(p => p[id]).find(Boolean);
  return { id, kind: f?.kind || NO_KIND, pr: f?.pr ?? null };
}

/** @param {{ costEstimated?: boolean }[]} rs @param {number} known @param {string} period */
export const costMissing = (rs, known, period) => [
  ...(hasPreRemovalPiWeek(period) ? ['pi'] : []),
  ...(known < rs.length ? ['cost'] : []),
  ...(rs.some(r => r.costEstimated) ? ['cost-estimated'] : []),
];

/** @param {Record<string, any>} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = /** @type {CostRow[]} */ (rows['session-cost']);
  if (!all.length) return [];
  const claims = forever?.['backlog-claims'] ?? {};
  const facts = forever?.['backlog-items'] ?? {};
  const known = all.filter(r => r.cost !== null);
  const missing = costMissing(all, known.length, period);

  const items = /** @type {Map<string, { kind: string, pr: number | null, usd: number, sessions: Set<string> }>} */ (new Map());
  const other = { usd: 0, sessions: new Set() };
  for (const r of known) {
    const hit = itemOfRow(r, claims, facts);
    const g = hit ? items.get(hit.id) ?? items.set(hit.id, { kind: hit.kind, pr: hit.pr, usd: 0, sessions: new Set() }).get(hit.id) : other;
    if (!g) continue;
    g.usd += /** @type {number} */ (r.cost);
    g.sessions.add(r.parent ?? r.session);
  }

  const ranked = [...items].sort((a, b) => b[1].usd - a[1].usd || a[0].localeCompare(b[0]));
  const out = [];
  for (const [id, g] of ranked.slice(0, TOP_ITEMS)) {
    out.push(
      { suffix: `item.${g.kind}.${id}`, value: g.usd, n: g.sessions.size, unit: 'usd', missing },
      { suffix: `merged.${id}`, value: g.pr === null ? 0 : 1, n: 1, unit: 'prs', missing },
    );
  }
  const byKind = /** @type {Map<string, number[]>} */ (new Map());
  for (const [, g] of ranked) byKind.set(g.kind, [...byKind.get(g.kind) ?? [], g.usd]);
  for (const [kind, usd] of [...byKind].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push(
      { suffix: `kind.${kind}.p50`, value: percentile(usd, 0.5), n: usd.length, unit: 'usd', missing },
      { suffix: `kind.${kind}.p95`, value: percentile(usd, 0.95), n: usd.length, unit: 'usd', missing },
    );
  }
  out.push({ suffix: 'unattributed', value: other.usd, n: other.sessions.size, unit: 'usd', missing });
  return out;
}

/** @param {string} session @param {number | null} cost @param {string} directory @param {Record<string, unknown>} [extra] */
const row = (session, cost, directory, extra = {}) => ({
  v: 2, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', day: '2026-11-26',
  platform: 'claude-code', session, parent: null, agent: 'main', model: 'sonnet', project: 'demo', directory, cost,
  tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});
const WT = '/repo/.worktrees/';

const FOREVER = {
  'backlog-claims': { claims: { demo: { 'feat-a': 'item-a', 'fix-b': 'item-b', 'feat-c': 'item-c' } }, branches: {} },
  'backlog-items': { demo: { 'item-a': { kind: 'feat', pr: 41 }, 'item-b': { kind: 'fix', pr: null }, 'item-c': { kind: 'feat', pr: null } } },
};

const ROLLUP = { now: 0, rows: { 'session-cost': [
  row('s1', 2, `${WT}feat-a`, { week: '2026-W47', day: '2026-11-19' }),
  row('s2', 3, `${WT}feat-a`, { week: '2026-W48' }),
  row('s3', 1, `${WT}fix-b`, { week: '2026-W47', day: '2026-11-19' }),
  row('s4', 4, '/repo', { week: '2026-W48' }),
] }, forever: FOREVER };

export default {
  id: 'cost-per-item',
  combine: /** @param {string} s */ s => (s.startsWith('merged.') ? 'max' : s.startsWith('kind.') ? 'recompute' : 'sum'),
  rollupCase: ROLLUP,
  row: 'orchestrate / Lower cost at kept quality',
  inputs: {
    kinds: { 'session-cost': ['session', 'parent', 'cost', 'costEstimated', 'project', 'directory'] },
    forever: ['backlog-claims', 'backlog-items'],
  },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('s1', 2, `${WT}feat-a`),
        row('s1', 0.5, `${WT}feat-a`, { agent: 'luna-bank:reviewer' }),
        row('s2', 1, `${WT}fix-b`, { session: 's2' }),
        row('s3', 6, `${WT}feat-c`),
        row('s3', 1.5, `${WT}feat-c`, { agent: 'general-purpose', parent: 's3', session: 's3-sub' }),
        row('s4', 4, '/repo'),
        row('s5', null, `${WT}feat-a`),
      ],
    },
    forever: FOREVER,
    expected: [
      { id: 'cost-per-item.item.feat.item-c', period: '2026-W48', value: 7.5, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.merged.item-c', period: '2026-W48', value: 0, n: 1, unit: 'prs', missing: ['cost'] },
      { id: 'cost-per-item.item.feat.item-a', period: '2026-W48', value: 2.5, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.merged.item-a', period: '2026-W48', value: 1, n: 1, unit: 'prs', missing: ['cost'] },
      { id: 'cost-per-item.item.fix.item-b', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.merged.item-b', period: '2026-W48', value: 0, n: 1, unit: 'prs', missing: ['cost'] },
      { id: 'cost-per-item.kind.feat.p50', period: '2026-W48', value: 2.5, n: 2, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.kind.feat.p95', period: '2026-W48', value: 7.5, n: 2, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.kind.fix.p50', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.kind.fix.p95', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'cost-per-item.unattributed', period: '2026-W48', value: 4, n: 1, unit: 'usd', missing: ['cost'] },
    ],
  }],
};
