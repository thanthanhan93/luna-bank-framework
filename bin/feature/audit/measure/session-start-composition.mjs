// Measure session-start-composition: weekly context chars by component.
/** @param {{ 'context-size': { scope: string, rules: number, works: number, index: number, skills: number, at?: string }[] }} rows */
function compute(rows) {
  /** @type {Map<string, { scope: string, rules: number, works: number, index: number, skills: number, at?: string }>} */
  const best = new Map();
  for (const r of rows['context-size']) {
    const prev = best.get(r.scope);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) best.set(r.scope, r);
  }
  return [...best.values()]
    .sort((a, b) => a.scope.localeCompare(b.scope))
    .flatMap(r => [
      { suffix: `${r.scope}.rules`, value: r.rules, n: 1 },
      { suffix: `${r.scope}.works`, value: r.works, n: 1 },
      { suffix: `${r.scope}.index`, value: r.index, n: 1 },
      { suffix: `${r.scope}.skills`, value: r.skills, n: 1 },
    ]);
}

const ROLLUP = { now: 0, rows: { 'context-size': [
  { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'global', rules: 100, works: 20, index: 50, skills: 30 },
  { week: '2026-W48', at: '2026-11-24T10:00:00.000Z', scope: 'global', rules: 110, works: 20, index: 55, skills: 30 },
] } };

export default {
  id: 'session-start-composition',
  combine: 'last',
  rollupCase: ROLLUP,
  row: 'bank-memory / Lean context',
  inputs: {
    kinds: {
      'context-size': [
        'scope',
        'rules',
        'works',
        'index',
        'skills',
      ],
    },
  },
  window: 'day',
  unit: 'chars',
  compute,
  cases: [{
    now: 0,
    rows: {
      'context-size': [
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'global', rules: 100, works: 20, index: 50, skills: 30 },
      ],
    },
    expected: [
      { id: 'session-start-composition.global.rules', period: '2026-11-23', value: 100, n: 1, unit: 'chars', missing: [] },
      { id: 'session-start-composition.global.works', period: '2026-11-23', value: 20, n: 1, unit: 'chars', missing: [] },
      { id: 'session-start-composition.global.index', period: '2026-11-23', value: 50, n: 1, unit: 'chars', missing: [] },
      { id: 'session-start-composition.global.skills', period: '2026-11-23', value: 30, n: 1, unit: 'chars', missing: [] },
    ],
  }],
};
