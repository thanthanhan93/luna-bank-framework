// Measure rule-skill-stock: weekly rule and learned-skill stock by scope (tokens = round(chars / 4)).
/** @param {string} scope @param {{ ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, ruleCount: number, skillCount: number }} r */
const emitScope = (scope, r) => [
  { suffix: `${scope}.rule-tokens`, value: r.ruleTokens, n: 1 },
  { suffix: `${scope}.skill-desc-tokens`, value: r.skillDescTokens, n: 1 },
  { suffix: `${scope}.skill-body-tokens`, value: r.skillBodyTokens, n: 1 },
  { suffix: `${scope}.rule-count`, value: r.ruleCount, n: 1, unit: 'count' },
  { suffix: `${scope}.skill-count`, value: r.skillCount, n: 1, unit: 'count' },
];

/** @param {{ 'rule-skill-stock': { scope: string, ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, ruleCount: number, skillCount: number, at?: string }[] }} rows */
function compute(rows) {
  /** @type {Map<string, { scope: string, ruleTokens: number, skillDescTokens: number, skillBodyTokens: number, ruleCount: number, skillCount: number, at?: string }>} */
  const best = new Map();
  for (const r of rows['rule-skill-stock']) {
    const prev = best.get(r.scope);
    if (!prev || String(r.at ?? '') >= String(prev.at ?? '')) best.set(r.scope, r);
  }
  const list = [...best.values()].sort((a, b) => a.scope.localeCompare(b.scope));
  if (!list.length) return [];
  const total = { ruleTokens: 0, skillDescTokens: 0, skillBodyTokens: 0, ruleCount: 0, skillCount: 0 };
  for (const r of list) {
    total.ruleTokens += r.ruleTokens;
    total.skillDescTokens += r.skillDescTokens;
    total.skillBodyTokens += r.skillBodyTokens;
    total.ruleCount += r.ruleCount;
    total.skillCount += r.skillCount;
  }
  return [
    ...list.flatMap(r => emitScope(r.scope, r)),
    ...emitScope('total', total),
  ];
}

const ROLLUP = { now: 0, rows: { 'rule-skill-stock': [
  { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'global', ruleCount: 2, ruleTokens: 100, skillCount: 1, skillDescTokens: 30, skillBodyTokens: 120 },
  { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'proj-a', ruleCount: 3, ruleTokens: 150, skillCount: 2, skillDescTokens: 50, skillBodyTokens: 200 },
  { week: '2026-W48', at: '2026-11-24T10:00:00.000Z', scope: 'global', ruleCount: 2, ruleTokens: 110, skillCount: 1, skillDescTokens: 30, skillBodyTokens: 125 },
  { week: '2026-W48', at: '2026-11-24T10:00:00.000Z', scope: 'proj-a', ruleCount: 3, ruleTokens: 150, skillCount: 2, skillDescTokens: 50, skillBodyTokens: 200 },
] } };

export default {
  id: 'rule-skill-stock',
  combine: /** @param {string} s */ s => (s.startsWith('total.skill-') ? 'recompute' : 'last'),
  rollupCase: ROLLUP,
  row: 'bank-memory / Lean context',
  inputs: {
    kinds: {
      'rule-skill-stock': [
        'scope',
        'ruleCount',
        'ruleTokens',
        'skillCount',
        'skillDescTokens',
        'skillBodyTokens',
      ],
    },
  },
  window: 'day',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: {
      'rule-skill-stock': [
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'global', ruleCount: 2, ruleTokens: 100, skillCount: 1, skillDescTokens: 30, skillBodyTokens: 120 },
        { week: '2026-W48', at: '2026-11-23T10:00:00.000Z', scope: 'proj-a', ruleCount: 3, ruleTokens: 150, skillCount: 2, skillDescTokens: 50, skillBodyTokens: 200 },
      ],
    },
    expected: [
      { id: 'rule-skill-stock.global.rule-tokens', period: '2026-11-23', value: 100, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.global.skill-desc-tokens', period: '2026-11-23', value: 30, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.global.skill-body-tokens', period: '2026-11-23', value: 120, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.global.rule-count', period: '2026-11-23', value: 2, n: 1, unit: 'count', missing: [] },
      { id: 'rule-skill-stock.global.skill-count', period: '2026-11-23', value: 1, n: 1, unit: 'count', missing: [] },
      { id: 'rule-skill-stock.proj-a.rule-tokens', period: '2026-11-23', value: 150, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.proj-a.skill-desc-tokens', period: '2026-11-23', value: 50, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.proj-a.skill-body-tokens', period: '2026-11-23', value: 200, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.proj-a.rule-count', period: '2026-11-23', value: 3, n: 1, unit: 'count', missing: [] },
      { id: 'rule-skill-stock.proj-a.skill-count', period: '2026-11-23', value: 2, n: 1, unit: 'count', missing: [] },
      { id: 'rule-skill-stock.total.rule-tokens', period: '2026-11-23', value: 250, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-11-23', value: 80, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-11-23', value: 320, n: 1, unit: 'tokens', missing: [] },
      { id: 'rule-skill-stock.total.rule-count', period: '2026-11-23', value: 5, n: 1, unit: 'count', missing: [] },
      { id: 'rule-skill-stock.total.skill-count', period: '2026-11-23', value: 3, n: 1, unit: 'count', missing: [] },
    ],
  }],
};
