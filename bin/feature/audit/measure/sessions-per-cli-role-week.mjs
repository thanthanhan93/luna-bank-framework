// Measure sessions-per-cli-role-week: weekly sessions split by CLI and role.
import { hasPreRemovalPi } from '../measure-kit.mjs';
import { roleGroupOf, unitKey } from '../../../entity/session-unit.mjs';

/** @param {{ 'session-cost': { platform: string, session: string, agent?: string | null, parent?: string | null }[] }} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-cost'];
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const units = /** @type {Map<string, { platform: string, role: string }>} */ (new Map());
  for (const r of all) units.set(unitKey(r), { platform: r.platform, role: roleGroupOf(r, roleMap) });
  const counts = /** @type {Map<string, number>} */ (new Map());
  for (const { platform, role } of units.values()) counts.set(`${platform}.${role}`, (counts.get(`${platform}.${role}`) ?? 0) + 1);
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];
  return [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([suffix, count]) => ({ suffix, value: count, n: count, missing: pi }));
}

/** @param {string} platform @param {string} session @param {string | null} [parent] @param {string | null} [agent] */
const row = (platform, session, parent = null, agent = 'main') => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent, agent, model: 'sonnet', project: 'p', directory: '/p',
  cost: 1, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0,
});

/** @param {string} platform @param {string} session @param {string} day @param {string | null} [parent] @param {string} [agent] */
const dayRow = (platform, session, day, parent = null, agent = 'main') => ({ ...row(platform, session, parent, agent), day });
/** Day rows of one week: a session and its children share one day, so per-day units add up to the week's. */
const ROLLUP = {
  now: 0,
  rows: { 'session-cost': [dayRow('claude-code', 's1', '2026-11-25', null, 'main'), dayRow('claude-code', 's1', '2026-11-25', null, 'luna-bank:reviewer'), dayRow('claude-code', 's2', '2026-11-26'), dayRow('opencode', 'ses_p', '2026-11-25', null, 'build'), dayRow('opencode', 'ses_c', '2026-11-25', 'ses_p', 'explore'), dayRow('opencode', 'ses_q', '2026-11-26', null, 'build')] },
  forever: { 'session-roles': { s2: 'reviewer' } },
};

export default {
  id: 'sessions-per-cli-role-week',
  rollupCase: ROLLUP,
  combine: 'sum',
  row: 'bank-memory / Every platform',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'agent'] }, forever: ['session-roles'] },
  window: 'day-or-week',
  unit: 'sessions',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('claude-code', 's1'),
        row('claude-code', 's2'),
        row('claude-code', 's1', null, 'luna-bank:reviewer'),
        row('claude-code', 's1', null, 'general-purpose'),
        row('claude-code', 's3'),
        row('opencode', 'ses_p', null, 'build'),
        row('opencode', 'ses_c', 'ses_p', 'explore'),
        row('agy', 'agy_w', null, null),
      ],
    },
    forever: { 'session-roles': { s2: 'reviewer', s3: 'lead', agy_w: 'implementer' } },
    expected: [
      { id: 'sessions-per-cli-role-week.agy.implementer', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.generic', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.lead', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.reviewer', period: '2026-W48', value: 2, n: 2, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.claude-code.user', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.opencode.generic', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'sessions-per-cli-role-week.opencode.user', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
    ],
  }],
};
