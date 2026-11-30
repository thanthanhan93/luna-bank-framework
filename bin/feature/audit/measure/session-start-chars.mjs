// Measure session-start context characters by scope.
export default {
  id: 'session-start-chars', row: 'bank-memory / Lean context',
  inputs: { kinds: { 'context-size': ['scope', 'session'] } },
  window: 'week', unit: 'chars',
  /** @param {{ 'context-size': { scope: string, session: number }[] }} rows */
  compute: rows => rows['context-size'].map(r => ({ suffix: r.scope, value: r.session, n: 1 })),
  cases: [{ now: 0, rows: { 'context-size': [{ week: '2026-W45', scope: 'global', session: 123 }] }, expected: [{ id: 'session-start-chars.global', period: '2026-W45', value: 123, n: 1, unit: 'chars', missing: [] }] }],
};
