// Measure useful-vs-waste-per-week: weekly session USD split into merged work, abandoned item, failed run, cache re-write, review rework and unattributed, plus the waste share of attributed spend.
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { periodBounds } from '../../../entity/period.mjs';
import { cfg, DAY_MS } from '../../../infra/config.mjs';
import { latestPer } from '../measure-kit.mjs';
import { costMissing, itemOfRow } from './cost-per-item.mjs';
import { reworkReviewSessions } from './review-first-pass-and-rounds.mjs';

export const LAYERS = ['merged', 'abandoned', 'failed', 'cache-rewrite', 'review-rework', 'unattributed'];
const WASTE = ['abandoned', 'failed', 'cache-rewrite', 'review-rework'];
const CURATE_RUN_DIR = /\/\.cache\/curate\/([^/]+)/;

/** @typedef {{ week: string, cost: number | null, costEstimated?: boolean, platform: string, session: string, parent?: string | null, agent?: string | null, project?: string, directory?: string }} CostRow */

/** @param {Record<string, any>[]} idle @returns {Map<string, number>} rewrite USD per session-cost key */
function rewriteByKey(idle) {
  const key = /** @type {(r: Record<string, unknown>) => string} */ (KIND_TABLE['session-cost'].key);
  const out = /** @type {Map<string, number>} */ (new Map());
  for (const r of idle) {
    if (typeof r.rewriteUsd !== 'number' || !Number.isFinite(r.rewriteUsd)) continue;
    out.set(key(r), (out.get(key(r)) ?? 0) + r.rewriteUsd);
  }
  return out;
}

/** @param {Record<string, any>} rows @param {{ now: number, forever?: Record<string, any> }} ctx */
function compute(rows, { now, forever }) {
  const all = /** @type {CostRow[]} */ (rows['session-cost']);
  if (!all.length) return [];
  const claims = forever?.['backlog-claims'] ?? {};
  const facts = forever?.['backlog-items'] ?? {};
  const rewrite = rewriteByKey(rows['session-idle']);
  const costKey = /** @type {(r: Record<string, unknown>) => string} */ (KIND_TABLE['session-cost'].key);
  const newestRuns = /** @type {Array<{ run: string, state: string }>} */ (latestPer(rows['curate-run'], 'run'));
  const failedRuns = new Set(newestRuns.filter(r => r.state === 'failed').map(r => r.run));
  const rework = reworkReviewSessions(forever?.['action-ledger'] ?? [], claims.claims ?? {});
  const orcaRuns = /** @type {Array<{ item: string, end: string }>} */ (rows['orca-run']);
  const dropped = new Set(orcaRuns.filter(r => r.end === 'drop').map(r => r.item));
  const abandonAfterMs = cfg('windows.abandoned_item_days') * DAY_MS;

  const known = all.filter(r => r.cost !== null);
  const hits = known.map(r => ({ r, item: itemOfRow(r, claims, facts) }));
  const lastSessionEnd = /** @type {Map<string, number>} */ (new Map());
  for (const { r, item } of hits) {
    if (!item) continue;
    const end = periodBounds(r.week)?.endMs ?? 0;
    lastSessionEnd.set(item.id, Math.max(lastSessionEnd.get(item.id) ?? 0, end));
  }
  /** @param {{ id: string, pr: number | null }} item */
  const isAbandoned = item => item.pr === null && (dropped.has(item.id) || now - (lastSessionEnd.get(item.id) ?? 0) >= abandonAfterMs);

  const weeks = /** @type {Map<string, Map<string, { usd: number, sessions: Set<string> }>>} */ (new Map());
  /** @param {string} week @param {string} layer @param {number} usd @param {string} root */
  const add = (week, layer, usd, root) => {
    if (!weeks.has(week)) weeks.set(week, new Map());
    const layers = /** @type {Map<string, { usd: number, sessions: Set<string> }>} */ (weeks.get(week));
    if (!layers.has(layer)) layers.set(layer, { usd: 0, sessions: new Set() });
    const g = /** @type {{ usd: number, sessions: Set<string> }} */ (layers.get(layer));
    g.usd += usd;
    g.sessions.add(root);
  };
  for (const { r, item } of hits) {
    const week = r.week;
    const root = r.parent ?? r.session;
    const total = /** @type {number} */ (r.cost);
    const cache = Math.min(total, rewrite.get(costKey(r)) ?? 0);
    const rest = total - cache;
    if (cache > 0) add(week, 'cache-rewrite', cache, root);
    if (rest <= 0) continue;
    const run = CURATE_RUN_DIR.exec(r.directory ?? '')?.[1];
    const layer = run && failedRuns.has(run) ? 'failed'
      : rework.has(r.session) || (r.parent && rework.has(r.parent)) ? 'review-rework'
        : !item ? 'unattributed'
          : isAbandoned(item) ? 'abandoned' : 'merged';
    add(week, layer, rest, root);
  }

  const out = [];
  for (const week of [...weeks.keys()].sort()) {
    const mine = all.filter(r => r.week === week);
    const missing = costMissing(mine, mine.filter(r => r.cost !== null).length, week);
    const layers = /** @type {Map<string, { usd: number, sessions: Set<string> }>} */ (weeks.get(week));
    const usd = (/** @type {string} */ l) => layers.get(l)?.usd ?? 0;
    for (const layer of LAYERS) out.push({ period: week, suffix: layer, value: usd(layer), n: layers.get(layer)?.sessions.size ?? 0, unit: 'usd', missing });
    const waste = WASTE.reduce((a, l) => a + usd(l), 0), den = waste + usd('merged');
    const attributed = new Set([...WASTE, 'merged'].flatMap(l => [...layers.get(l)?.sessions ?? []]));
    out.push({ period: week, suffix: 'waste-share', value: den > 0 ? waste / den : null, n: attributed.size, num: waste, den, unit: 'share', missing });
  }
  return out;
}

/** @param {string} session @param {number | null} cost @param {string} directory @param {Record<string, unknown>} [extra] */
const row = (session, cost, directory, extra = {}) => ({
  v: 2, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', day: '2026-11-26',
  platform: 'claude-code', session, parent: null, agent: 'main', model: 'sonnet', project: 'demo', directory, cost,
  tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});
/** @param {string} session @param {number} rewriteUsd */
const idle = (session, rewriteUsd) => ({
  v: 1, kind: 'session-idle', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', key: '', platform: 'claude-code', session, agent: 'main',
  model: 'sonnet', project: 'demo', directory: '/repo', turns: 1, idleGaps: 1, idleMs: 1, rewriteTokens: 1, rewriteUsd, totalCacheWrite: 1,
});
/** @param {string} run @param {string} state @param {string} at */
const curate = (run, state, at) => ({ v: 3, kind: 'curate-run', week: '2026-W48', at, run, state, source: 'dir', costUsd: null, costUnknown: null });
const WT = '/repo/.worktrees/';
const BANK_RUN = '/bank/.cache/curate/';
const EMPTY = { 'session-idle': [], 'curate-run': [], 'orca-run': [] };

const FOREVER = {
  'backlog-claims': { claims: { demo: { 'feat-a': 'item-a', 'feat-b': 'item-b', 'feat-c': 'item-c', 'feat-d': 'item-d' } }, branches: {} },
  'backlog-items': { demo: {
    'item-a': { kind: 'feat', pr: 41 }, 'item-b': { kind: 'feat', pr: null }, 'item-c': { kind: 'fix', pr: null }, 'item-d': { kind: 'feat', pr: 42 },
  } },
  'action-ledger': [
    { project: 'demo', t: '2026-11-25T10:00:00.000Z', action: 'review', item: 'item-d', meta: { verdict: 'CHANGES', child_session: 'rv1' } },
    { project: 'demo', t: '2026-11-25T12:00:00.000Z', action: 'review', item: 'item-d', meta: { verdict: 'APPROVE', child_session: 'rv2' } },
  ],
};
const NOW = Date.parse('2026-12-20T00:00:00Z');
const COST_ROWS = [
  row('m1', 5, `${WT}feat-a`),
  row('a1', 3, `${WT}feat-b`),
  row('y1', 2, `${WT}feat-c`, { week: '2026-W49', day: '2026-12-03' }),
  row('f1', 4, `${BANK_RUN}r-fail`),
  row('f2', 1, `${BANK_RUN}r-ok`),
  row('rv1', 1.5, `${WT}feat-d`),
  row('rv2', 2.5, `${WT}feat-d`),
  row('u1', 6, '/repo'),
  row('c1', 10, `${WT}feat-a`),
  row('n1', null, '/repo'),
];

export default {
  id: 'useful-vs-waste-per-week',
  combine: /** @param {string} s */ s => (s === 'waste-share' ? 'ratio' : 'sum'),
  row: 'orchestrate / Lower cost at kept quality',
  inputs: {
    kinds: {
      'session-cost': ['platform', 'session', 'parent', 'agent', 'cost', 'costEstimated', 'project', 'directory'],
      'session-idle': ['platform', 'session', 'agent', 'rewriteUsd'],
      'curate-run': ['run', 'state'],
      'orca-run': ['item', 'end'],
    },
    forever: ['backlog-claims', 'backlog-items', 'action-ledger'],
  },
  window: 'all',
  unit: 'usd',
  compute,
  cases: [{
    now: NOW,
    rows: {
      ...EMPTY,
      'session-cost': COST_ROWS,
      'session-idle': [idle('c1', 4)],
      'curate-run': [curate('r-fail', 'ready', '2026-11-25T00:00:00.000Z'), curate('r-fail', 'failed', '2026-11-25T01:00:00.000Z'), curate('r-ok', 'ready', '2026-11-25T00:00:00.000Z')],
    },
    forever: FOREVER,
    expected: [
      { id: 'useful-vs-waste-per-week.merged', period: '2026-W48', value: 12.5, n: 3, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.abandoned', period: '2026-W48', value: 3, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.failed', period: '2026-W48', value: 4, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.cache-rewrite', period: '2026-W48', value: 4, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.review-rework', period: '2026-W48', value: 2.5, n: 1, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.unattributed', period: '2026-W48', value: 7, n: 2, unit: 'usd', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.waste-share', period: '2026-W48', value: 13.5 / 26, n: 6, num: 13.5, den: 26, unit: 'share', missing: ['cost'] },
      { id: 'useful-vs-waste-per-week.merged', period: '2026-W49', value: 2, n: 1, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.abandoned', period: '2026-W49', value: 0, n: 0, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.failed', period: '2026-W49', value: 0, n: 0, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.cache-rewrite', period: '2026-W49', value: 0, n: 0, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.review-rework', period: '2026-W49', value: 0, n: 0, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.unattributed', period: '2026-W49', value: 0, n: 0, unit: 'usd', missing: [] },
      { id: 'useful-vs-waste-per-week.waste-share', period: '2026-W49', value: 0, n: 1, num: 0, den: 2, unit: 'share', missing: [] },
    ],
  }],
};
