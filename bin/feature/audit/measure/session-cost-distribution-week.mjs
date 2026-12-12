// Measure session-cost-distribution-week: per week, session units (each child or separate session on its own) and USD per cost bucket, the top 5% sessions' share of the bill, and the top 10 sessions.
import { hasPreRemovalPi } from '../measure-kit.mjs';
import { roleGroupOf, unitKey } from '../../../entity/session-unit.mjs';

/** Lower-inclusive bucket edges in USD: a session of exactly `lo` falls in that bucket. */
const BUCKETS = [
  { key: 'lt-0p10', lo: 0 },
  { key: '0p10-0p50', lo: 0.1 },
  { key: '0p50-1', lo: 0.5 },
  { key: '1-2', lo: 1 },
  { key: '2-5', lo: 2 },
  { key: '5-10', lo: 5 },
  { key: '10-20', lo: 10 },
  { key: '20-50', lo: 20 },
  { key: 'ge-50', lo: 50 },
];
const TOP_N = 10;
const TOP_SHARE_ONE_IN = 20;

/** @param {number} usd */
const bucketOf = usd => BUCKETS.filter(b => usd >= b.lo).pop() ?? BUCKETS[0];
/** @param {number} usd */
const cents = usd => Math.round(usd * 1e9) / 1e9;

/** @typedef {{ platform: string, session: string, parent?: string | null, agent?: string | null, project?: string, cost: number | null, costEstimated?: boolean }} CostRow */

/** @param {{ 'session-cost': CostRow[] }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'];
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  /** @type {Map<string, CostRow[]>} */
  const units = new Map();
  for (const r of all) {
    const key = unitKey(r);
    const list = units.get(key);
    if (list) list.push(r); else units.set(key, [r]);
  }
  /** @type {Array<{ key: string, platform: string, session: string, role: string, project: string, usd: number }>} */
  const priced = [];
  let unpriced = 0;
  for (const [key, rs] of units) {
    if (rs.some(r => r.cost === null)) { unpriced++; continue; }
    const [first] = rs;
    priced.push({ platform: first.platform, session: first.session, role: roleGroupOf(first, roleMap), project: first.project ?? '', usd: cents(rs.reduce((a, r) => a + /** @type {number} */ (r.cost), 0)), key });
  }
  priced.sort((a, b) => b.usd - a.usd || a.key.localeCompare(b.key));
  const missing = [
    ...(hasPreRemovalPi(period) ? ['pi'] : []),
    ...(unpriced ? ['cost'] : []),
    ...(all.some(r => r.costEstimated) ? ['cost-estimated'] : []),
  ];
  const total = priced.reduce((a, s) => a + s.usd, 0);
  const topK = Math.ceil(priced.length / TOP_SHARE_ONE_IN);
  const topUsd = priced.slice(0, topK).reduce((a, s) => a + s.usd, 0);
  const have = priced.length > 0;
  return [
    ...BUCKETS.flatMap(b => {
      const mine = priced.filter(s => bucketOf(s.usd) === b);
      return [
        { suffix: `n.${b.key}`, value: have ? mine.length : null, n: mine.length, unit: 'sessions', missing },
        { suffix: `usd.${b.key}`, value: have ? mine.reduce((a, s) => a + s.usd, 0) : null, n: mine.length, unit: 'usd', missing },
      ];
    }),
    { suffix: 'top5-share', value: total > 0 ? topUsd / total : null, n: priced.length, num: topUsd, den: total, unit: 'share', missing },
    ...priced.slice(0, TOP_N).map((s, i) => ({ suffix: `top.${i + 1}`, value: s.usd, n: 1, unit: 'usd', missing, covers: { platform: s.platform, session: s.session, role: s.role, project: s.project } })),
  ];
}

/** @param {string} platform @param {string} session @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-25T00:00:00.000Z',
  platform, session, agent: 'main', parent: null, project: 'demo', cost, ...extra,
});

/** @param {string} week @param {string} tag @param {number} top 20 sessions: one costing `top`, nineteen costing 1. */
const weekRows = (week, tag, top) => Array.from({ length: 20 }, (_, i) => row('claude-code', `${tag}${i}`, i ? 1 : top, { week }));
/** Two weeks of one month with bucket counts and USD that sum across weeks; top5-share and top.N are recompute. */
const ROLLUP = { now: 0, rows: { 'session-cost': [...weekRows('2026-W45', 'a', 100), ...weekRows('2026-W46', 'b', 90)] } };

export default {
  id: 'session-cost-distribution-week',
  combine: /** @param {string} s */ s => (s.startsWith('top.') || s === 'top5-share' ? 'recompute' : 'sum'),
  rollupCase: ROLLUP,
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'agent', 'project', 'cost', 'costEstimated'] }, forever: ['session-roles'] },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('claude-code', 's1', 0.25),
        row('claude-code', 's1', 0.25, { agent: 'luna-bank:reviewer' }),
        row('claude-code', 's2', 50, { project: 'big' }),
        row('claude-code', 's3', null),
        row('claude-code', 's4', 0.0625),
        row('opencode', 'ses_p', 3, { agent: 'build' }),
        row('opencode', 'ses_c', 2, { parent: 'ses_p', agent: 'explore' }),
        row('agy', 'a1', 0.25, { costEstimated: true }),
      ],
    },
    expected: [
      { id: 'session-cost-distribution-week.n.lt-0p10', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.lt-0p10', period: '2026-W48', value: 0.0625, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.0p10-0p50', period: '2026-W48', value: 3, n: 3, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.0p10-0p50', period: '2026-W48', value: 0.75, n: 3, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.0p50-1', period: '2026-W48', value: 0, n: 0, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.0p50-1', period: '2026-W48', value: 0, n: 0, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.1-2', period: '2026-W48', value: 0, n: 0, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.1-2', period: '2026-W48', value: 0, n: 0, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.2-5', period: '2026-W48', value: 2, n: 2, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.2-5', period: '2026-W48', value: 5, n: 2, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.5-10', period: '2026-W48', value: 0, n: 0, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.5-10', period: '2026-W48', value: 0, n: 0, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.10-20', period: '2026-W48', value: 0, n: 0, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.10-20', period: '2026-W48', value: 0, n: 0, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.20-50', period: '2026-W48', value: 0, n: 0, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.20-50', period: '2026-W48', value: 0, n: 0, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.n.ge-50', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.usd.ge-50', period: '2026-W48', value: 50, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.top5-share', period: '2026-W48', value: 50 / 55.8125, n: 7, num: 50, den: 55.8125, unit: 'share', missing: ['cost', 'cost-estimated'] },
      { id: 'session-cost-distribution-week.top.1', period: '2026-W48', value: 50, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'claude-code', session: 's2', role: 'user', project: 'big' } },
      { id: 'session-cost-distribution-week.top.2', period: '2026-W48', value: 3, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'opencode', session: 'ses_p', role: 'user', project: 'demo' } },
      { id: 'session-cost-distribution-week.top.3', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'opencode', session: 'ses_c', role: 'generic', project: 'demo' } },
      { id: 'session-cost-distribution-week.top.4', period: '2026-W48', value: 0.25, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'agy', session: 'a1', role: 'user', project: 'demo' } },
      { id: 'session-cost-distribution-week.top.5', period: '2026-W48', value: 0.25, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'claude-code', session: 's1', role: 'reviewer', project: 'demo' } },
      { id: 'session-cost-distribution-week.top.6', period: '2026-W48', value: 0.25, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'claude-code', session: 's1', role: 'user', project: 'demo' } },
      { id: 'session-cost-distribution-week.top.7', period: '2026-W48', value: 0.0625, n: 1, unit: 'usd', missing: ['cost', 'cost-estimated'], covers: { platform: 'claude-code', session: 's4', role: 'user', project: 'demo' } },
    ],
  }],
};
