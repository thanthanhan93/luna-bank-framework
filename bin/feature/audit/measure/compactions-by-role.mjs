// Measure compactions-by-role: compactions per session by role from Claude compact_boundary and OpenCode compaction.
import { hasPreRemovalPiWeek, share } from '../measure-kit.mjs';
import { roleGroupOf } from '../../../entity/session-unit.mjs';

/** @param {Record<string, any>} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows.compactions ?? [];
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  const missing = [...pi, 'agy'];
  const byRole = /** @type {Map<string, { count: number, sessions: Set<string> }>} */ (new Map());

  for (const r of all) {
    const role = roleGroupOf(r, roleMap);
    let g = byRole.get(role);
    if (!g) byRole.set(role, g = { count: 0, sessions: new Set() });
    g.count += r.count || 0;
    g.sessions.add(`${r.platform}:${r.session}`);
  }

  return [...byRole]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([role, g]) => ({ suffix: role, value: share(g.count, g.sessions.size), n: g.sessions.size, unit: 'compactions/session', missing }));
}

export default {
  id: 'compactions-by-role',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { compactions: ['platform', 'session', 'parent', 'agent', 'count'] }, forever: ['session-roles'] },
  window: 'week',
  unit: 'compactions/session',
  compute,
  cases: [{
    now: 0,
    rows: {
      compactions: [
        { v: 1, kind: 'compactions', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', agent: 'main', count: 2 },
        { v: 1, kind: 'compactions', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'opencode', session: 'oc1', parent: null, agent: 'lead', count: 0 },
      ],
    },
    forever: { 'session-roles': { s1: 'lead', oc1: 'lead' } },
    expected: [
      { id: 'compactions-by-role.lead', period: '2026-W49', value: 1, n: 2, unit: 'compactions/session', missing: ['agy'] },
    ],
  }],
};
