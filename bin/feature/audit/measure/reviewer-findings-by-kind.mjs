// Measure reviewer-findings-by-kind: weekly mean reviewer findings per item by kind and implementer CLI.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { FINDING_KINDS } from '../../../entity/action-ledger.mjs';

const VALID_KINDS = new Set(/** @type {readonly string[]} */ (FINDING_KINDS));

/** @param {unknown} b */
const usableBranch = b => typeof b === 'string' && b !== '' && b !== 'main' && b !== 'HEAD' && b !== '?';

/** @param {Record<string, unknown>} e @param {string} p @param {Record<string, Record<string, string>>} claims @param {Record<string, unknown> | null} [d] */
function resolveItem(e, p, claims, d = null) {
  const item = e.item && e.item !== '?' ? String(e.item) : (d?.item && d.item !== '?' ? String(d.item) : '');
  if (item) return item;
  const br = usableBranch(e.branch) ? String(e.branch) : (d && usableBranch(d.branch) ? String(d.branch) : '');
  return br ? (claims[p]?.[br] || `branch:${br}`) : '';
}

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const events = forever?.['action-ledger'] ?? [];
  if (!events.length) return [];
  const claims = forever?.['backlog-claims']?.claims ?? {};
  const byDispatchId = /** @type {Map<string, Record<string, any>>} */ (new Map());
  const byChild = /** @type {Map<string, Record<string, any>>} */ (new Map());
  const itemClis = /** @type {Map<string, Set<string>>} */ (new Map());

  for (const e of events) {
    if (e?.action !== 'dispatch') continue;
    const p = e.project ?? '';
    if (e.meta?.dispatch_id) byDispatchId.set(`${p}\0${e.meta.dispatch_id}`, e);
    if (e.meta?.child_session) byChild.set(`${p}\0${e.meta.child_session}`, e);
    if (e.role === 'implementer') {
      const item = resolveItem(e, p, claims);
      if (!item) continue;
      const rawCli = e.meta?.target_cli || e.cli || '';
      const cli = rawCli && rawCli !== '?' ? String(rawCli) : 'unknown';
      const key = `${p}\0${item}`;
      let set = itemClis.get(key);
      if (!set) itemClis.set(key, set = new Set());
      set.add(cli);
    }
  }

  const byItem = /** @type {Map<string, { firstMs: number, counts: Record<string, number> }>} */ (new Map());
  for (const e of events) {
    if (e?.action !== 'review') continue;
    const ms = Date.parse(e.t);
    if (!Number.isFinite(ms)) continue;
    const p = e.project ?? '';
    const d = (e.meta?.dispatch_id ? byDispatchId.get(`${p}\0${e.meta.dispatch_id}`) : null)
      ?? (e.meta?.child_session ? byChild.get(`${p}\0${e.meta.child_session}`) : null);
    const item = resolveItem(e, p, claims, d);
    if (!item) continue;
    const key = `${p}\0${item}`;
    let entry = byItem.get(key);
    if (!entry) byItem.set(key, entry = { firstMs: ms, counts: {} });
    else if (ms < entry.firstMs) entry.firstMs = ms;
    const fbk = e.meta?.findings_by_kind;
    if (fbk && typeof fbk === 'object') {
      for (const [rawKind, n] of Object.entries(fbk)) {
        const count = Number(n);
        if (!Number.isFinite(count) || count <= 0) continue;
        const kind = VALID_KINDS.has(rawKind) ? rawKind : 'other';
        entry.counts[kind] = (entry.counts[kind] ?? 0) + count;
      }
    }
  }

  const byWeek = /** @type {Map<string, Array<{ clis: string[], counts: Record<string, number> }>>} */ (new Map());
  for (const [key, entry] of byItem) {
    const w = isoWeek(new Date(entry.firstMs));
    const clis = itemClis.has(key) ? [.../** @type {Set<string>} */ (itemClis.get(key))] : ['unknown'];
    let list = byWeek.get(w);
    if (!list) byWeek.set(w, list = []);
    list.push({ clis, counts: entry.counts });
  }

  const out = [];
  for (const [week, items] of [...byWeek].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const n = items.length;
    const kindTotals = /** @type {Map<string, number>} */ (new Map());
    const byCli = /** @type {Map<string, { n: number, counts: Map<string, number> }>} */ (new Map());
    for (const it of items) {
      for (const [kind, c] of Object.entries(it.counts)) {
        kindTotals.set(kind, (kindTotals.get(kind) ?? 0) + c);
      }
      for (const cli of it.clis) {
        let g = byCli.get(cli);
        if (!g) byCli.set(cli, g = { n: 0, counts: new Map() });
        g.n++;
        for (const [kind, c] of Object.entries(it.counts)) {
          g.counts.set(kind, (g.counts.get(kind) ?? 0) + c);
        }
      }
    }
    for (const [kind, total] of [...kindTotals].sort((a, b) => a[0].localeCompare(b[0]))) {
      out.push({ period: week, suffix: kind, value: total / n, n, unit: 'findings/item' });
    }
    for (const [cli, g] of [...byCli].sort((a, b) => a[0].localeCompare(b[0]))) {
      for (const [kind, total] of [...g.counts].sort((a, b) => a[0].localeCompare(b[0]))) {
        out.push({ period: week, suffix: `cli.${cli}.${kind}`, value: total / g.n, n: g.n, unit: 'findings/item' });
      }
    }
  }
  return out;
}

export default {
  id: 'reviewer-findings-by-kind',
  row: 'orchestrate / High quality',
  inputs: { kinds: {}, forever: ['action-ledger', 'backlog-claims'] },
  window: 'week',
  unit: 'findings/item',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-25T09:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', item: 'a', meta: { target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'review', item: 'a', meta: { verdict: 'CHANGES', findings_by_kind: { bug: 2, other: 1 } } },
        { project: 'p', t: '2026-11-25T10:30:00.000Z', action: 'review', item: 'a', meta: { verdict: 'APPROVE', findings_by_kind: null } },
        { project: 'p', t: '2026-11-25T11:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', item: 'b', meta: {} },
        { project: 'p', t: '2026-11-25T12:00:00.000Z', action: 'review', item: 'b', meta: { verdict: 'APPROVE', findings_by_kind: null } },
        { project: 'p', t: '2026-11-25T13:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'claude', item: 'c', meta: { target_cli: 'claude' } },
        { project: 'p', t: '2026-11-25T14:00:00.000Z', action: 'review', item: 'c', meta: { verdict: 'CHANGES', findings_by_kind: { spec: 1 } } },
        { project: 'p', t: '2026-11-25T15:00:00.000Z', action: 'review', item: 'd', meta: { verdict: 'CHANGES', findings_by_kind: { docs: 1 } } },
      ],
      'backlog-claims': { claims: {}, branches: {} },
    },
    expected: [
      { id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 0.5, n: 4, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.docs', period: '2026-W48', value: 0.25, n: 4, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.other', period: '2026-W48', value: 0.25, n: 4, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.spec', period: '2026-W48', value: 0.25, n: 4, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.cli.agy.bug', period: '2026-W48', value: 2, n: 1, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.cli.agy.other', period: '2026-W48', value: 1, n: 1, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.cli.claude.spec', period: '2026-W48', value: 0.5, n: 2, unit: 'findings/item', missing: [] },
      { id: 'reviewer-findings-by-kind.cli.unknown.docs', period: '2026-W48', value: 1, n: 1, unit: 'findings/item', missing: [] },
    ],
  }],
};
