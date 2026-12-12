// Measure idle-time-and-cache-rewrite-by-role: idle minutes (>=5m turn gaps) and next cache_creation_input_tokens by role.
import { hasPreRemovalPiWeek } from '../measure-kit.mjs';
import { roleGroupOf } from '../../../entity/session-unit.mjs';

/** @param {Record<string, any>} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = rows['session-idle'] ?? [];
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const pi = hasPreRemovalPiWeek(period) ? ['pi'] : [];
  const missing = [...pi, 'opencode', 'agy'];
  const byRole = /** @type {Map<string, { idleMs: number, rewriteTokens: number, rewriteUsd: number, hasAllUsd: boolean, sessions: Set<string> }>} */ (new Map());

  for (const r of all) {
    const role = roleGroupOf({ platform: r.platform, session: r.session, agent: r.agent, parent: null }, roleMap);
    let g = byRole.get(role);
    if (!g) byRole.set(role, g = { idleMs: 0, rewriteTokens: 0, rewriteUsd: 0, hasAllUsd: true, sessions: new Set() });
    g.idleMs += r.idleMs || 0;
    g.rewriteTokens += r.rewriteTokens || 0;
    if (typeof r.rewriteUsd === 'number' && Number.isFinite(r.rewriteUsd)) g.rewriteUsd += r.rewriteUsd;
    else g.hasAllUsd = false;
    g.sessions.add(r.session);
  }

  const out = [];
  for (const [role, g] of [...byRole].sort((a, b) => a[0].localeCompare(b[0]))) {
    const n = g.sessions.size;
    out.push(
      { suffix: `${role}.idle-minutes`, value: Math.round((g.idleMs / 60_000) * 10) / 10, n, unit: 'minutes', missing },
      { suffix: `${role}.rewrite-tokens`, value: g.rewriteTokens, n, unit: 'tokens', missing },
      { suffix: `${role}.rewrite-usd`, value: g.hasAllUsd ? Math.round(g.rewriteUsd * 1e4) / 1e4 : null, n, unit: 'usd', missing: g.hasAllUsd ? missing : [...missing, 'rewrite-usd'] },
    );
  }
  return out;
}

export default {
  id: 'idle-time-and-cache-rewrite-by-role',
  combine: 'recompute',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-idle': ['platform', 'session', 'agent', 'idleGaps', 'idleMs', 'rewriteTokens', 'rewriteUsd'] }, forever: ['session-roles'] },
  window: 'week',
  unit: 'minutes',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-idle': [
        { v: 1, kind: 'session-idle', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', agent: 'main', idleGaps: 2, idleMs: 900_000, rewriteTokens: 30000, rewriteUsd: 0.1125 },
        { v: 1, kind: 'session-idle', week: '2026-W49', at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: 's1', agent: 'luna-bank:implementer', idleGaps: 1, idleMs: 360_000, rewriteTokens: 12000, rewriteUsd: 0.045 },
      ],
    },
    forever: { 'session-roles': { s1: 'lead' } },
    expected: [
      { id: 'idle-time-and-cache-rewrite-by-role.implementer.idle-minutes', period: '2026-W49', value: 6, n: 1, unit: 'minutes', missing: ['opencode', 'agy'] },
      { id: 'idle-time-and-cache-rewrite-by-role.implementer.rewrite-tokens', period: '2026-W49', value: 12000, n: 1, unit: 'tokens', missing: ['opencode', 'agy'] },
      { id: 'idle-time-and-cache-rewrite-by-role.implementer.rewrite-usd', period: '2026-W49', value: 0.045, n: 1, unit: 'usd', missing: ['opencode', 'agy'] },
      { id: 'idle-time-and-cache-rewrite-by-role.lead.idle-minutes', period: '2026-W49', value: 15, n: 1, unit: 'minutes', missing: ['opencode', 'agy'] },
      { id: 'idle-time-and-cache-rewrite-by-role.lead.rewrite-tokens', period: '2026-W49', value: 30000, n: 1, unit: 'tokens', missing: ['opencode', 'agy'] },
      { id: 'idle-time-and-cache-rewrite-by-role.lead.rewrite-usd', period: '2026-W49', value: 0.1125, n: 1, unit: 'usd', missing: ['opencode', 'agy'] },
    ],
  }],
};
