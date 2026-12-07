// Measure rule-skill-stock-flow: monthly tokens added vs removed from week-over-week stock deltas (tokens = round(chars / 4)).
import { weekMonth } from '../windows.mjs';

/** @param {{ ruleTokens: number, skillDescTokens: number, skillBodyTokens: number }} r */
const rowTokens = r => r.ruleTokens + r.skillDescTokens + r.skillBodyTokens;

/** @param {{ 'rule-skill-stock': { week: string, scope: string, ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, at?: string }[] }} rows */
function compute(rows) {
  /** @type {Map<string, Map<string, { week: string, scope: string, ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, at?: string }>>} */
  const byScopeWeek = new Map();
  for (const r of rows['rule-skill-stock']) {
    let byWeek = byScopeWeek.get(r.scope);
    if (!byWeek) byScopeWeek.set(r.scope, byWeek = new Map());
    const prev = byWeek.get(r.week);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) byWeek.set(r.week, r);
  }
  if (!byScopeWeek.size) return [];

  const byMonth = /** @type {Map<string, { scopes: Map<string, { added: number, removed: number, n: number }>, total: { added: number, removed: number, n: number } }>} */ (new Map());
  for (const [scope, byWeek] of byScopeWeek) {
    const sorted = [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week));
    for (let i = 1; i < sorted.length; i++) {
      const delta = rowTokens(sorted[i]) - rowTokens(sorted[i - 1]);
      const mo = weekMonth(sorted[i].week);
      let m = byMonth.get(mo);
      if (!m) byMonth.set(mo, m = { scopes: new Map(), total: { added: 0, removed: 0, n: 0 } });
      let s = m.scopes.get(scope);
      if (!s) m.scopes.set(scope, s = { added: 0, removed: 0, n: 0 });
      if (delta > 0) { s.added += delta; m.total.added += delta; }
      else if (delta < 0) { s.removed += -delta; m.total.removed += -delta; }
      s.n += 1;
      m.total.n += 1;
    }
  }

  const out = [];
  for (const mo of [...byMonth.keys()].sort()) {
    const { scopes, total } = /** @type {{ scopes: Map<string, { added: number, removed: number, n: number }>, total: { added: number, removed: number, n: number } }} */ (byMonth.get(mo));
    for (const scope of [...scopes.keys()].sort()) {
      const s = /** @type {{ added: number, removed: number, n: number }} */ (scopes.get(scope));
      out.push({ period: mo, suffix: `${scope}.added`, value: s.added, n: s.n });
      out.push({ period: mo, suffix: `${scope}.removed`, value: s.removed, n: s.n });
    }
    out.push({ period: mo, suffix: 'total.added', value: total.added, n: total.n });
    out.push({ period: mo, suffix: 'total.removed', value: total.removed, n: total.n });
  }
  return out;
}

export default {
  id: 'rule-skill-stock-flow',
  row: 'bank-memory / Lean context',
  inputs: {
    kinds: {
      'rule-skill-stock': [
        'scope',
        'ruleTokens',
        'skillDescTokens',
        'skillBodyTokens',
      ],
    },
  },
  window: 'all',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: {
      'rule-skill-stock': [
        { week: '2026-W44', scope: 'global', ruleTokens: 100, skillDescTokens: 20, skillBodyTokens: 80 },
        { week: '2026-W44', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        { week: '2026-W45', scope: 'global', ruleTokens: 130, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W45', scope: 'proj-a', ruleTokens: 40, skillDescTokens: 10, skillBodyTokens: 30 },
        { week: '2026-W48', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 90 },
        { week: '2026-W48', scope: 'proj-a', ruleTokens: 60, skillDescTokens: 10, skillBodyTokens: 50 },
        { week: '2026-W48', scope: 'proj-b', ruleTokens: 30, skillDescTokens: 10, skillBodyTokens: 20 },
        { week: '2026-W49', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W49', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        { week: '2026-W49', scope: 'proj-b', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 30 },
      ],
    },
    expected: [
      { id: 'rule-skill-stock-flow.global.added', period: '2026-11', value: 50, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-11', value: 30, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-11', value: 40, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-11', value: 20, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-11', value: 90, n: 4, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-11', value: 50, n: 4, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.added', period: '2026-12', value: 10, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-12', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-12', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-12', value: 20, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-b.added', period: '2026-12', value: 30, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-b.removed', period: '2026-12', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-12', value: 40, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-12', value: 20, n: 3, unit: 'tokens', missing: [] },
    ],
  }],
};
