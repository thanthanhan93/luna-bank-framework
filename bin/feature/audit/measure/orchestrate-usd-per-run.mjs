// Measure orchestrate-usd-per-run, "first-run cost": median USD of the sessions of an item's first Orca run (orca-run `sessions`) joined with session-cost across weeks; the item's whole spend is `cost-per-item` ("item total cost").
import { isoWeek } from '../../../entity/period.mjs';
import { median } from '../measure-kit.mjs';

/** @param {string} week @param {string} item @param {string[]} sessions @param {string | null} [dispatcherSession] */
const runRow = (week, item, sessions, dispatcherSession = null) => ({
  v: 1, kind: 'orca-run', week, at: '2026-11-10T00:00:00.000Z', project: 'p', item, lead: 't1', cli: 'claude',
  handoffAt: '2026-11-10T00:00:00.000Z', endedAt: '2026-11-10T01:00:00.000Z', end: 'merge', sessions, dispatcherSession,
});
const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
/** @param {string} week @param {string} session @param {string} agent @param {number | null} cost */
const costRow = (week, session, agent, cost) => ({
  v: 1, kind: 'session-cost', week, at: '2026-11-10T00:00:00.000Z', platform: 'claude-code',
  session, agent, model: 'm', project: 'p', directory: '/p', cost, tokens: tok, unmatched: 0,
});

/** @param {{ 'session-cost': { session: string, cost: number | null }[], 'orca-run': { week?: string, sessions: string[] }[] }} rows @param {{ now?: number }} [ctx] */
function compute(rows, { now = 0 } = {}) {
  const bySession = /** @type {Map<string, { session: string, cost: number | null }[]>} */ (new Map());
  for (const sc of rows['session-cost']) {
    const list = bySession.get(sc.session);
    if (list) list.push(sc);
    else bySession.set(sc.session, [sc]);
  }
  const curWeek = now > 0 ? isoWeek(new Date(now)) : null;
  const byWeek = /** @type {Map<string, { week?: string, sessions: string[] }[]>} */ (new Map());
  for (const run of rows['orca-run']) {
    if (!run.week) continue;
    if (curWeek && run.week >= curWeek) continue;
    const list = byWeek.get(run.week);
    if (list) list.push(run);
    else byWeek.set(run.week, [run]);
  }
  if (!byWeek.size) return [];
  const [week, runs] = /** @type {[string, { week?: string, sessions: string[] }[]]} */ ([...byWeek].sort((a, b) => (a[0] < b[0] ? -1 : 1)).at(-1));
  const costs = [], missing = new Set();
  for (const run of runs) {
    const uniq = [...new Set(run.sessions)];
    if (!uniq.length || uniq.some(s => !bySession.has(s))) missing.add('session-cost');
    const matched = uniq.flatMap(s => bySession.get(s) ?? []);
    if (!matched.length) continue;
    if (matched.some(sc => sc.cost === null)) { missing.add('router-db'); continue; }
    costs.push(matched.reduce((sum, sc) => sum + /** @type {number} */ (sc.cost), 0));
  }
  return [{ suffix: week, value: median(costs), n: costs.length, missing: [...missing].sort() }];
}

export default {
  id: 'orchestrate-usd-per-run',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'orca-run': ['sessions'], 'session-cost': ['session', 'cost'] } },
  window: 'all',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'orca-run': [
        runRow('2026-W46', 'a', ['s1', 's2']),
        runRow('2026-W46', 'b', ['s3']),
        runRow('2026-W47', 'd', ['s4']),
      ],
      'session-cost': [
        costRow('2026-W45', 's1', 'main', 1.5),
        costRow('2026-W45', 's1', 'sub', 0.5),
        costRow('2026-W46', 's2', 'main', 2),
        costRow('2026-W46', 's3', 'main', 6),
        costRow('2026-W47', 's4', 'main', null),
      ],
    },
    expected: [
      { id: 'orchestrate-usd-per-run.2026-W47', period: 'all', value: null, n: 0, unit: 'usd', missing: ['router-db'] },
    ],
  }, {
    now: 0,
    rows: {
      'orca-run': [
        runRow('2026-W46', 'a', ['s1', 's2'], 's_disp'),
        runRow('2026-W46', 'b', ['s3', 's_missing'], 's_disp'),
        runRow('2026-W46', 'c', ['s_none'], 's_disp'),
      ],
      'session-cost': [
        costRow('2026-W45', 's1', 'main', 1.5),
        costRow('2026-W45', 's1', 'sub', 0.5),
        costRow('2026-W46', 's2', 'main', 2),
        costRow('2026-W46', 's3', 'main', 6),
        costRow('2026-W46', 's_disp', 'main', 100),
      ],
    },
    expected: [
      { id: 'orchestrate-usd-per-run.2026-W46', period: 'all', value: 5, n: 2, unit: 'usd', missing: ['session-cost'] },
    ],
  }, {
    now: 0,
    rows: {
      'orca-run': [
        runRow('2026-W46', 'a', ['s1', 's2']),
        runRow('2026-W46', 'b', ['s3', 's_missing']),
      ],
      'session-cost': [
        costRow('2026-W45', 's1', 'main', 1.5),
        costRow('2026-W45', 's1', 'sub', 0.5),
        costRow('2026-W46', 's2', 'main', 2),
        costRow('2026-W46', 's3', 'main', 6),
      ],
    },
    expected: [
      { id: 'orchestrate-usd-per-run.2026-W46', period: 'all', value: 5, n: 2, unit: 'usd', missing: ['session-cost'] },
    ],
  }, {
    now: Date.UTC(2026, 10, 19, 12, 0, 0),
    rows: {
      'orca-run': [
        runRow('2026-W46', 'a', ['s1', 's2']),
        runRow('2026-W46', 'b', ['s3']),
        runRow('2026-W47', 'd', ['s4']),
      ],
      'session-cost': [
        costRow('2026-W45', 's1', 'main', 1.5),
        costRow('2026-W45', 's1', 'sub', 0.5),
        costRow('2026-W46', 's2', 'main', 2),
        costRow('2026-W46', 's3', 'main', 6),
        costRow('2026-W47', 's4', 'main', 99),
      ],
    },
    expected: [
      { id: 'orchestrate-usd-per-run.2026-W46', period: 'all', value: 5, n: 2, unit: 'usd', missing: [] },
    ],
  }],
};
