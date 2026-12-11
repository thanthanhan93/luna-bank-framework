// Measure rule-skill-stock-flow: daily tokens added vs removed from day-over-day stock deltas (tokens = round(chars / 4)).

/** @param {{ ruleTokens: number, skillDescTokens: number, skillBodyTokens: number }} r */
const rowTokens = r => r.ruleTokens + r.skillDescTokens + r.skillBodyTokens;

/** @param {{ at?: string }} r @returns {string | null} */
const rowDay = r => {
  if (!r.at) return null;
  const ms = Date.parse(r.at);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
};

/** @param {{ 'rule-skill-stock': { week: string, scope: string, ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, at?: string }[] }} rows */
function compute(rows) {
  /** @type {Map<string, Map<string, { day: string, tokens: number, at?: string }>>} */
  const byScopeDay = new Map();
  for (const r of rows['rule-skill-stock']) {
    const d = rowDay(r);
    if (!d) continue;
    let byDay = byScopeDay.get(r.scope);
    if (!byDay) byScopeDay.set(r.scope, byDay = new Map());
    const prev = byDay.get(d);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) byDay.set(d, { day: d, tokens: rowTokens(r), at: r.at });
  }
  if (!byScopeDay.size) return [];

  const byDay = /** @type {Map<string, { scopes: Map<string, { added: number, removed: number, n: number }>, total: { added: number, removed: number, n: number } }>} */ (new Map());
  for (const [scope, scopeDays] of byScopeDay) {
    const sorted = [...scopeDays.values()].sort((a, b) => a.day.localeCompare(b.day));
    for (let i = 1; i < sorted.length; i++) {
      const delta = sorted[i].tokens - sorted[i - 1].tokens;
      const d = sorted[i].day;
      let m = byDay.get(d);
      if (!m) byDay.set(d, m = { scopes: new Map(), total: { added: 0, removed: 0, n: 0 } });
      let s = m.scopes.get(scope);
      if (!s) m.scopes.set(scope, s = { added: 0, removed: 0, n: 0 });
      if (delta > 0) { s.added += delta; m.total.added += delta; }
      else if (delta < 0) { s.removed += -delta; m.total.removed += -delta; }
      s.n += 1;
      m.total.n += 1;
    }
  }

  const out = [];
  for (const d of [...byDay.keys()].sort()) {
    const { scopes, total } = /** @type {{ scopes: Map<string, { added: number, removed: number, n: number }>, total: { added: number, removed: number, n: number } }} */ (byDay.get(d));
    for (const scope of [...scopes.keys()].sort()) {
      const s = /** @type {{ added: number, removed: number, n: number }} */ (scopes.get(scope));
      out.push({ period: d, suffix: `${scope}.added`, value: s.added, n: s.n });
      out.push({ period: d, suffix: `${scope}.removed`, value: s.removed, n: s.n });
    }
    out.push({ period: d, suffix: 'total.added', value: total.added, n: total.n });
    out.push({ period: d, suffix: 'total.removed', value: total.removed, n: total.n });
  }
  return out;
}

export default {
  id: 'rule-skill-stock-flow',
  combine: 'sum',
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
        { week: '2026-W44', at: '2026-11-01T10:00:00.000Z', scope: 'global', ruleTokens: 100, skillDescTokens: 20, skillBodyTokens: 80 },
        { week: '2026-W44', at: '2026-11-01T10:00:00.000Z', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        { week: '2026-W45', at: '2026-11-08T10:00:00.000Z', scope: 'global', ruleTokens: 130, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W45', at: '2026-11-08T10:00:00.000Z', scope: 'proj-a', ruleTokens: 40, skillDescTokens: 10, skillBodyTokens: 30 },
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 90 },
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'proj-a', ruleTokens: 60, skillDescTokens: 10, skillBodyTokens: 50 },
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'proj-b', ruleTokens: 30, skillDescTokens: 10, skillBodyTokens: 20 },
        { week: '2026-W49', at: '2026-12-01T10:00:00.000Z', scope: 'global', ruleTokens: 110, skillDescTokens: 20, skillBodyTokens: 100 },
        { week: '2026-W49', at: '2026-12-01T10:00:00.000Z', scope: 'proj-a', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 40 },
        { week: '2026-W49', at: '2026-12-01T10:00:00.000Z', scope: 'proj-b', ruleTokens: 50, skillDescTokens: 10, skillBodyTokens: 30 },
      ],
    },
    expected: [
      { id: 'rule-skill-stock-flow.global.added', period: '2026-11-08', value: 50, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-11-08', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-11-08', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-11-08', value: 20, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-11-08', value: 50, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-11-08', value: 20, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.added', period: '2026-11-23', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-11-23', value: 30, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-11-23', value: 40, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-11-23', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-11-23', value: 40, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-11-23', value: 30, n: 2, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.added', period: '2026-12-01', value: 10, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.global.removed', period: '2026-12-01', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.added', period: '2026-12-01', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-a.removed', period: '2026-12-01', value: 20, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-b.added', period: '2026-12-01', value: 30, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.proj-b.removed', period: '2026-12-01', value: 0, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.added', period: '2026-12-01', value: 40, n: 3, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock-flow.total.removed', period: '2026-12-01', value: 20, n: 3, unit: 'tokens', missing: [] },
    ],
  }],
};
