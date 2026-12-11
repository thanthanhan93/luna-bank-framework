// Measure review-first-pass-and-rounds: first-pass approval share and review rounds per item from ledger verdicts.
import { median, percentile, share } from '../measure-kit.mjs';

/** @param {unknown} b */
const usableBranch = b => typeof b === 'string' && b !== '' && b !== 'main' && b !== 'HEAD' && b !== '?';

/** @param {Array<Record<string, any>>} events @param {Record<string, Record<string, string>>} claims Verdicts of each item, oldest first, keyed by project and item. */
export function reviewVerdictsByItem(events, claims) {
  const byDispatchId = /** @type {Map<string, { item?: string, branch?: string }>} */ (new Map());
  const byChild = /** @type {Map<string, { item?: string, branch?: string }>} */ (new Map());
  for (const e of events) {
    if (e?.action !== 'dispatch') continue;
    const p = e.project ?? '';
    if (e.meta?.dispatch_id) byDispatchId.set(`${p}\0${e.meta.dispatch_id}`, e);
    if (e.meta?.child_session) byChild.set(`${p}\0${e.meta.child_session}`, e);
  }
  const byItem = /** @type {Map<string, Array<{ ms: number, verdict: string, session: string }>>} */ (new Map());
  for (const e of events) {
    if (e?.action !== 'review' || !e.meta?.verdict) continue;
    const ms = Date.parse(e.t);
    if (!Number.isFinite(ms)) continue;
    const p = e.project ?? '';
    const d = (e.meta?.dispatch_id ? byDispatchId.get(`${p}\0${e.meta.dispatch_id}`) : null)
      ?? (e.meta?.child_session ? byChild.get(`${p}\0${e.meta.child_session}`) : null);
    let item = e.item && e.item !== '?' ? e.item : (d?.item && d.item !== '?' ? d.item : '');
    if (!item) {
      const br = usableBranch(e.branch) ? e.branch : (d && usableBranch(d.branch) ? d.branch : '');
      if (br) item = claims[p]?.[br] || `branch:${br}`;
    }
    if (!item) continue;
    const key = `${p}\0${item}`;
    const entry = { ms, verdict: String(e.meta.verdict), session: String(e.meta.child_session ?? '') };
    const list = byItem.get(key);
    if (list) list.push(entry);
    else byItem.set(key, [entry]);
  }
  for (const list of byItem.values()) list.sort((a, b) => a.ms - b.ms);
  return byItem;
}

/** @param {Array<Record<string, any>>} events @param {Record<string, Record<string, string>>} claims Sessions whose first review is round 2 or later. */
export function reworkReviewSessions(events, claims) {
  const out = /** @type {Set<string>} */ (new Set());
  const firstRound = /** @type {Map<string, number>} */ (new Map());
  for (const list of reviewVerdictsByItem(events, claims).values()) {
    list.forEach((r, i) => { if (r.session && !firstRound.has(r.session)) firstRound.set(r.session, i + 1); });
  }
  for (const [session, round] of firstRound) if (round >= 2) out.add(session);
  return out;
}

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const byItem = reviewVerdictsByItem(events, forever?.['backlog-claims']?.claims ?? {});
  const byDay = /** @type {Map<string, { firstPass: number, rounds: number[] }>} */ (new Map());
  for (const list of byItem.values()) {
    const d = new Date(list[0].ms).toISOString().slice(0, 10);
    let g = byDay.get(d);
    if (!g) byDay.set(d, g = { firstPass: 0, rounds: [] });
    if (list[0].verdict === 'APPROVE') g.firstPass++;
    g.rounds.push(list.length);
  }
  const out = [];
  for (const [day, g] of [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const n = g.rounds.length;
    out.push(
      { period: day, suffix: 'first-pass-approval', value: share(g.firstPass, n), n, unit: 'share' },
      { period: day, suffix: 'rounds-median', value: median(g.rounds), n, unit: 'rounds' },
      { period: day, suffix: 'rounds-p95', value: percentile(g.rounds, 0.95), n, unit: 'rounds' },
    );
  }
  return out;
}

export default {
  id: 'review-first-pass-and-rounds',
  combine: /** @param {string} s */ s => (s === 'first-pass-approval' ? 'mean' : 'recompute'),
  row: 'orchestrate / High quality',
  inputs: { kinds: {}, forever: ['action-ledger', 'backlog-claims'] },
  window: 'week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'review', item: 'a', meta: { verdict: 'APPROVE' } },
        { project: 'p', t: '2026-11-25T11:00:00.000Z', action: 'review', item: 'b', meta: { verdict: 'CHANGES' } },
        { project: 'p', t: '2026-11-25T12:00:00.000Z', action: 'review', item: 'b', meta: { verdict: 'APPROVE' } },
        { project: 'p', t: '2026-11-25T13:00:00.000Z', action: 'dispatch', item: 'c', branch: 'main', meta: { dispatch_id: 'd-c' } },
        { project: 'p', t: '2026-11-25T13:10:00.000Z', action: 'review', item: '', branch: 'main', meta: { dispatch_id: 'd-c', verdict: 'APPROVE' } },
        { project: 'p', t: '2026-11-25T14:00:00.000Z', action: 'review', item: '', branch: 'feat-d', meta: { verdict: 'CHANGES' } },
        { project: 'p', t: '2026-11-25T14:10:00.000Z', action: 'review', item: 'd', branch: 'feat-d', meta: { verdict: 'APPROVE' } },
        { project: 'p', t: '2026-11-25T15:00:00.000Z', action: 'review', item: '', branch: 'main', meta: { verdict: 'APPROVE' } },
      ],
      'backlog-claims': { claims: { p: { 'feat-d': 'd' } }, branches: {} },
    },
    expected: [
      { id: 'review-first-pass-and-rounds.first-pass-approval', period: '2026-11-25', value: 0.5, n: 4, unit: 'share', missing: [] },
      { id: 'review-first-pass-and-rounds.rounds-median', period: '2026-11-25', value: 1.5, n: 4, unit: 'rounds', missing: [] },
      { id: 'review-first-pass-and-rounds.rounds-p95', period: '2026-11-25', value: 2, n: 4, unit: 'rounds', missing: [] },
    ],
  }],
};
