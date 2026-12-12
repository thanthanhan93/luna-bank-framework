// Measure context-per-turn: per period, the 3 costliest sessions of `context-turns` with their context tokens per model call.
const TOP = 3;

/**
 * @typedef {{ platform: string, session: string, cost: number | null, context: number[], compactions: number[] }} TurnsRow
 * @param {{ 'context-turns': TurnsRow[] }} rows
 */
function compute(rows) {
  /** @param {TurnsRow} r */
  const peak = r => Math.max(0, ...r.context);
  return [...rows['context-turns']]
    .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || peak(b) - peak(a) || a.session.localeCompare(b.session))
    .slice(0, TOP)
    .map(r => ({
      suffix: `${r.platform}.${r.session}`,
      value: peak(r),
      n: r.context.length,
      samples: r.context,
      covers: { platform: r.platform, session: r.session, cost: r.cost, compactions: r.compactions },
    }));
}

/** @param {string} platform @param {string} session @param {number | null} cost @param {number[]} context @param {number[]} compactions */
const row = (platform, session, cost, context, compactions) => ({
  v: 1, kind: 'context-turns', week: '2026-W48', day: '2026-11-26', at: '2026-12-01T00:00:00.000Z', platform, session, cost, context, compactions,
});

export default {
  id: 'context-per-turn',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'context-turns': ['platform', 'session', 'cost', 'context', 'compactions'] } },
  window: 'day-or-week',
  unit: 'tok',
  compute,
  cases: [{
    now: 0,
    rows: {
      'context-turns': [
        row('claude-code', 'a', 3, [10, 40, 90, 30, 60], [3]),
        row('opencode', 'b', 9, [5, 5], []),
        row('claude-code', 'c', null, [200], []),
        row('agy', 'd', 1, [1], []),
        row('claude-code', 'e', 3, [10, 40, 95], []),
      ],
    },
    expected: [
      { id: 'context-per-turn.opencode.b', period: '2026-11-26', value: 5, n: 2, samples: [5, 5], covers: { platform: 'opencode', session: 'b', cost: 9, compactions: [] }, unit: 'tok', missing: [] },
      { id: 'context-per-turn.claude-code.e', period: '2026-11-26', value: 95, n: 3, samples: [10, 40, 95], covers: { platform: 'claude-code', session: 'e', cost: 3, compactions: [] }, unit: 'tok', missing: [] },
      { id: 'context-per-turn.claude-code.a', period: '2026-11-26', value: 90, n: 5, samples: [10, 40, 90, 30, 60], covers: { platform: 'claude-code', session: 'a', cost: 3, compactions: [3] }, unit: 'tok', missing: [] },
    ],
  }],
};
