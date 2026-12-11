// Measure cost-per-merged-pr: weekly total session USD divided by real PR merges in the action ledger; a week whose ledger merge count for the checkout's project is off GitHub's merged count by over 5% shows a gap.
import { isoWeek } from '../../../entity/period.mjs';
import { parsePrMerge } from '../../../entity/action-ledger.mjs';
import { hasPreRemovalPi } from '../measure-kit.mjs';

/** @param {{ action?: string, detail?: string, meta?: { pr?: unknown } }} e */
function mergedPrNumber(e) {
  if (e?.action !== 'merge') return null;
  if (e.meta?.pr != null && Number.isFinite(Number(e.meta.pr))) return String(Number(e.meta.pr));
  const fromLedger = parsePrMerge(e.detail);
  if (fromLedger !== null) return String(fromLedger);
  const detail = String(e.detail || '');
  const m = detail.match(/\bMerge pull request #(\d+)\b/) || detail.match(/^[0-9a-f]+\s+.*\(#(\d+)\)$/);
  return m ? m[1] : null;
}

const COVERAGE_LIMIT = 0.05;

/** @param {{ 'session-cost': Array<{ cost: number | null, costEstimated?: boolean }> }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'] ?? [];
  const events = forever?.['action-ledger'] ?? [];
  const repoProject = forever?.['repo-project'] ?? '';
  const earliestByPr = /** @type {Map<string, number>} */ (new Map());
  for (const e of events) {
    const pr = mergedPrNumber(e);
    if (!pr) continue;
    const ms = Date.parse(e.t);
    if (!Number.isFinite(ms)) continue;
    const key = `${e.project ?? ''}\0${pr}`;
    const prev = earliestByPr.get(key);
    if (prev === undefined || ms < prev) earliestByPr.set(key, ms);
  }
  let merges = 0, repoMerges = 0;
  for (const [key, ms] of earliestByPr) {
    if (isoWeek(new Date(ms)) !== period) continue;
    merges++;
    if (key.startsWith(`${repoProject}\0`)) repoMerges++;
  }
  const github = /** @type {Array<{ mergedAt: string }>} */ (forever?.prs ?? []).filter(p => isoWeek(new Date(p.mergedAt)) === period).length;
  const covered = github > 0 && Math.abs(repoMerges - github) / github <= COVERAGE_LIMIT;
  const known = all.filter(r => r.cost !== null);
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];
  const missing = [
    ...pi,
    ...(known.length < all.length ? ['cost'] : []),
    ...(all.some(r => r.costEstimated) ? ['cost-estimated'] : []),
    ...(!merges ? ['merges'] : []),
    ...(merges && !covered ? ['merge-coverage'] : []),
  ];
  const totalCost = known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0);
  const value = merges && covered && known.length ? totalCost / merges : null;
  return [{ value, n: merges, unit: 'usd', missing }];
}

const LEDGER = [
  { project: 'p1', t: '2026-12-03T10:00:00Z', action: 'merge', detail: 'PR 100 merged 2026-12-03' },
  { project: 'p1', t: '2026-12-03T10:05:00Z', action: 'merge', detail: '1111aaaa Merge pull request #100 from org/feat-100' },
  { project: 'p1', t: '2026-12-03T11:00:00Z', action: 'merge', detail: "abc Merge remote-tracking branch 'origin/main'" },
  { project: 'p1', t: '2026-12-04T10:00:00Z', action: 'merge', meta: { pr: 101 } },
  { project: 'p1', t: '2026-12-04T11:00:00Z', action: 'merge', detail: '2222bbbb Merge pull request #102 from org/feat-102' },
  { project: 'p2', t: '2026-12-04T12:00:00Z', action: 'merge', detail: '3333cccc Merge pull request #102 from other/feat-102' },
];

export default {
  id: 'cost-per-merged-pr',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['cost', 'costEstimated'] }, forever: ['action-ledger', 'prs', 'repo-project'] },
  window: 'week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 10 },
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 5 },
      ],
    },
    forever: {
      'repo-project': 'p1',
      prs: [
        { number: 100, mergedAt: '2026-12-03T10:00:00Z' },
        { number: 101, mergedAt: '2026-12-04T10:00:00Z' },
        { number: 102, mergedAt: '2026-12-04T11:00:00Z' },
      ],
      'action-ledger': LEDGER,
    },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: 3.75, n: 4, unit: 'usd', missing: [] },
    ],
  }, {
    now: 0,
    rows: {
      'session-cost': [
        { v: 1, kind: 'session-cost', week: '2026-W49', at: '2026-12-03T00:00:00Z', cost: 15 },
      ],
    },
    forever: {
      'repo-project': 'p1',
      prs: [100, 101, 102, 103, 104].map(number => ({ number, mergedAt: '2026-12-04T10:00:00Z' })),
      'action-ledger': LEDGER,
    },
    expected: [
      { id: 'cost-per-merged-pr', period: '2026-W49', value: null, n: 4, unit: 'usd', missing: ['merge-coverage'] },
    ],
  }],
};
