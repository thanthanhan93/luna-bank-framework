// Measure cleanup tokens saved per batch (session or calendar day within project).
import { CLEAN_TYPES, parseCleanTokens } from '../measure-kit.mjs';

const CLEAN_TYPE_SET = new Set(CLEAN_TYPES);

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const batches = /** @type {Map<string, { tokens: number, count: number, lastMs: number, lastDay: string }>} */ (new Map());
  for (const e of events) {
    if (typeof e?.action !== 'string' || !e.action.startsWith('clean:')) continue;
    if (!CLEAN_TYPE_SET.has(e.action.slice('clean:'.length))) continue;
    const ms = Date.parse(e?.t);
    if (!Number.isFinite(ms)) continue;
    const day = new Date(ms).toISOString().slice(0, 10);
    const sid = typeof e.session === 'string' ? e.session.trim() : '';
    const key = `${e.project ?? ''}\0${sid || day}`;
    let b = batches.get(key);
    if (!b) batches.set(key, b = { tokens: 0, count: 0, lastMs: ms, lastDay: day });
    b.count++;
    b.tokens += parseCleanTokens(e.detail) ?? 0;
    if (ms >= b.lastMs) { b.lastMs = ms; b.lastDay = day; }
  }
  const byDay = /** @type {Map<string, { tokens: number, count: number, lastMs: number, lastDay: string }[]>} */ (new Map());
  for (const b of batches.values()) {
    let list = byDay.get(b.lastDay);
    if (!list) byDay.set(b.lastDay, list = []);
    list.push(b);
  }
  const out = [];
  for (const [d, list] of [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    list.sort((a, b) => a.lastMs - b.lastMs);
    const totalTokens = list.reduce((s, b) => s + b.tokens, 0);
    out.push(
      { period: d, suffix: 'batches', value: list.length, n: list.length, unit: 'batches' },
      { period: d, suffix: 'tokens-saved', value: totalTokens, n: list.length, unit: 'tokens' },
      { period: d, suffix: 'tokens-per-batch', value: totalTokens / list.length, n: list.length, unit: 'tokens' },
    );
    const daySeen = new Map();
    for (const b of list) {
      const idx = (daySeen.get(b.lastDay) ?? 0) + 1;
      daySeen.set(b.lastDay, idx);
      const suffix = idx === 1 ? `batch-${b.lastDay}` : `batch-${b.lastDay}-${idx}`;
      out.push({ period: d, suffix, value: b.tokens, n: b.count, unit: 'tokens' });
    }
  }
  return out;
}

export default {
  id: 'cleanup-tokens-saved-per-batch',
  combine: /** @param {string} s */ s => (s === 'tokens-per-batch' ? 'mean' : 'sum'),
  row: 'bank-memory / Lean context',
  inputs: { kinds: {}, forever: ['action-ledger'] },
  window: 'month',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', session: 's1', t: '2026-11-10T10:00:00.000Z', action: 'clean:merge', detail: 'before=500 after=200' },
        { project: 'p', session: 's1', t: '2026-11-11T09:00:00.000Z', action: 'clean:remove', detail: 'before=300 after=0' },
        { project: 'p', session: '', t: '2026-11-20T12:00:00.000Z', action: 'clean:compress', detail: 'before=400 after=100' },
        { project: 'p', session: '', t: '2026-11-20T15:00:00.000Z', action: 'clean:demote', detail: 'malformed' },
      ],
    },
    expected: [
      { id: 'cleanup-tokens-saved-per-batch.batches', period: '2026-11-11', value: 1, n: 1, unit: 'batches', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-saved', period: '2026-11-11', value: 600, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-per-batch', period: '2026-11-11', value: 600, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-11', period: '2026-11-11', value: 600, n: 2, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.batches', period: '2026-11-20', value: 1, n: 1, unit: 'batches', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-saved', period: '2026-11-20', value: 300, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-per-batch', period: '2026-11-20', value: 300, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-20', period: '2026-11-20', value: 300, n: 2, unit: 'tokens', missing: [] },
    ],
  }, {
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', session: 's1', t: '2026-11-24T09:00:00.000Z', action: 'clean:merge', detail: 'before=300 after=100' },
        { project: 'p', session: 's2', t: '2026-11-24T15:00:00.000Z', action: 'clean:remove', detail: 'before=400 after=0' },
      ],
    },
    expected: [
      { id: 'cleanup-tokens-saved-per-batch.batches', period: '2026-11-24', value: 2, n: 2, unit: 'batches', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-saved', period: '2026-11-24', value: 600, n: 2, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.tokens-per-batch', period: '2026-11-24', value: 300, n: 2, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-24', period: '2026-11-24', value: 200, n: 1, unit: 'tokens', missing: [] },
      { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-24-2', period: '2026-11-24', value: 400, n: 1, unit: 'tokens', missing: [] },
    ],
  }, {
    now: 0,
    rows: {},
    forever: { 'action-ledger': [] },
    expected: [],
  }],
};
