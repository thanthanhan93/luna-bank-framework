// Measure rule-skill-stock-flow: monthly tokens added vs removed from week-over-week stock deltas (tokens = round(chars / 4)).
import { weekMonth } from '../windows.mjs';

const rowTokens = r => r.ruleTokens + r.skillDescTokens + r.skillBodyTokens;

function compute(rows) {
  const byScope = new Map();
  for (const r of rows['rule-skill-stock']) {
    if (!byScope.has(r.scope)) byScope.set(r.scope, []);
    byScope.get(r.scope).push(r);
  }
  if (!byScope.size) return [];

  const byMonth = new Map();
  for (const [scope, list] of byScope) {
    const sorted = [...list].sort((a, b) => a.week.localeCompare(b.week));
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
    const { scopes, total } = byMonth.get(mo);
    for (const scope of [...scopes.keys()].sort()) {
      const s = scopes.get(scope);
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
        // 2026-W44 (2026-10): global=200, proj-a=100
        { week: '2026-W44', scope: 'global', ruleTokens: 100, skillDescTokens: 20, skillBodyTokens: 80 },
        { week: '2026-W44', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        // 2026-W45 (2026-11, cross-month from W44): global=250 (+50), proj-a=80 (-20)
        { week: '2026-W45', scope: 'global', ruleTokens: 130, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W45', scope: 'proj-a', ruleTokens: 40, skillDescTokens: 10, skillBodyTokens: 30 },
        // 2026-W48 (2026-11): global=220 (-30), proj-a=120 (+40), proj-b=60 (appears mid-history)
        { week: '2026-W48', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 90 },
        { week: '2026-W48', scope: 'proj-a', ruleTokens: 60, skillDescTokens: 10, skillBodyTokens: 50 },
        { week: '2026-W48', scope: 'proj-b', ruleTokens: 30, skillDescTokens: 10, skillBodyTokens: 20 },
        // 2026-W49 (2026-12, single-week month): global=230 (+10), proj-a=100 (-20), proj-b=90 (+30)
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
