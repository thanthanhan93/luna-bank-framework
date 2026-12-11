// Measure sessions-per-cli-role-week: weekly sessions split by CLI and role.
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';

/** @param {{ 'session-cost': { platform: string, session: string, parent?: string | null }[] }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'];
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const rootsByPf = /** @type {Map<string, Set<string>>} */ (new Map());
  for (const r of all) {
    const root = r.parent ?? r.session;
    let set = rootsByPf.get(r.platform);
    if (!set) rootsByPf.set(r.platform, set = new Set());
    set.add(root);
  }
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  const out = [];
  for (const [pf, roots] of [...rootsByPf].sort((a, b) => a[0].localeCompare(b[0]))) {
    const byRole = /** @type {Map<string, number>} */ (new Map());
    for (const sid of roots) {
      const role = roleMap[sid] ?? 'main';
      byRole.set(role, (byRole.get(role) ?? 0) + 1);
    }
    for (const [role, count] of [...byRole].sort((a, b) => a[0].localeCompare(b[0]))) {
      out.push({ suffix: `${pf}.${role}`, value: count, n: count, missing: pi });
    }
  }
  return out;
}

/** @param {string} platform @param {string} session @param {string | null} [parent] */
const row = (platform, session, parent = null) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent, agent: 'main', model: 'sonnet', project: 'p', directory: '/p',
  cost: 1, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0,
});

export default {
  id: 'sessions-per-cli-role-week',
  combine: 'recompute',
  row: 'bank-memory / Every platform',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent'] }, forever: ['session-roles'] },
  window: 'week',
  unit: 'sessions',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('claude-code', 's1'),
        row('claude-code', 's2'),
        row('claude-code', 's3'),
        row('opencode', 'ses_p'),
        row('opencode', 'ses_c', 'ses_p'),
        row('agy', 'agy_w'),
      ],
    },
    forever: { 'session-roles': { s2: 'reviewer', s3: 'lead', agy_w: 'implementer' } },
    expected: [
      { id: 'sessions-per-cli-role-week.agy.implementer', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.lead', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.main', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.reviewer', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.opencode.main', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
    ],
  }],
};
