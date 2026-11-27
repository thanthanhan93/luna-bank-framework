// Measure rule-skill-stock-flow: monthly tokens added vs removed from week-over-week stock deltas (tokens = round(chars / 4)).
const rowTokens = r => r.ruleTokens + r.skillDescTokens + r.skillBodyTokens;

function compute(rows) {
  const byScope = new Map();
  for (const r of rows['rule-skill-stock']) {
    if (!byScope.has(r.scope)) byScope.set(r.scope, []);
    byScope.get(r.scope).push(r);
  }
  if (!byScope.size) return [];

  const scopes = [...byScope.keys()].sort();
  const out = [];
  let totalAdded = 0, totalRemoved = 0, totalN = 0;

  for (const scope of scopes) {
    const list = byScope.get(scope).sort((a, b) => a.week.localeCompare(b.week));
    let added = 0, removed = 0;
    for (let i = 1; i < list.length; i++) {
      const delta = rowTokens(list[i]) - rowTokens(list[i - 1]);
      if (delta > 0) added += delta;
      else if (delta < 0) removed += -delta;
    }
    totalAdded += added;
    totalRemoved += removed;
    totalN += list.length;
    out.push({ suffix: `${scope}.added`, value: added, n: list.length });
    out.push({ suffix: `${scope}.removed`, value: removed, n: list.length });
  }

  out.push({ suffix: 'total.added', value: totalAdded, n: totalN });
  out.push({ suffix: 'total.removed', value: totalRemoved, n: totalN });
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
  window: 'month',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: {
      'rule-skill-stock': [
        { week: '2026-W45', scope: 'global', ruleTokens: 100, skillDescTokens: 20, skillBodyTokens: 80 },
        { week: '2026-W46', scope: 'global', ruleTokens: 130, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W47', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 90 },
        { week: '2026-W45', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        { week: '2026-W46', scope: 'proj-a', ruleTokens: 40, skillDescTokens: 10, skillBodyTokens: 30 },
        { week: '2026-W47', scope: 'proj-a', ruleTokens: 60, skillDescTokens: 10, skillBodyTokens: 50 },
      ],
    },
    expected: [
      { id: 'rule-skill-stock-flow.global.added', period: '2026-11', value: 50, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-11', value: 30, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-11', value: 40, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-11', value: 20, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-11', value: 90, n: 6, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-11', value: 50, n: 6, unit: 'tokens', missing: [] },
    ],
  }],
};
