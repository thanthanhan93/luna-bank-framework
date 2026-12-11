// Measure session-start context characters by scope.
/** @param {Array<{ scope: string, session: number, at?: string }>} list */
function latestByScope(list) {
  /** @type {Map<string, { scope: string, session: number, at?: string }>} */
  const best = new Map();
  for (const r of list) {
    const prev = best.get(r.scope);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) best.set(r.scope, r);
  }
  return [...best.values()];
}

export default {
  id: 'session-start-chars', combine: 'last', row: 'bank-memory / Lean context',
  inputs: { kinds: { 'context-size': ['scope', 'session'] } },
  window: 'day', unit: 'chars',
  /** @param {{ 'context-size': { scope: string, session: number, at?: string }[] }} rows */
  compute: rows => latestByScope(rows['context-size']).map(r => ({ suffix: r.scope, value: r.session, n: 1 })),
  cases: [{
    now: 0,
    rows: {
      'context-size': [
        { week: '2026-W45', at: '2026-11-02T10:00:00.000Z', scope: 'global', session: 100 },
        { week: '2026-W45', at: '2026-11-06T10:00:00.000Z', scope: 'global', session: 123 },
      ],
    },
    expected: [
      { id: 'session-start-chars.global', period: '2026-11-02', value: 100, n: 1, unit: 'chars', missing: [] },
      { id: 'session-start-chars.global', period: '2026-11-06', value: 123, n: 1, unit: 'chars', missing: [] },
    ],
  }],
};
