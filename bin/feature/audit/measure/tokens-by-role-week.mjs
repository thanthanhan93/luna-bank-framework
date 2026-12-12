// Measure tokens-by-role-week: weekly fresh tokens by CLI, role group, and item.
import { hasPreRemovalPi } from '../measure-kit.mjs';
import { resolveItem } from './role-model-cost-week.mjs';
import { roleGroupOf } from '../../../entity/session-unit.mjs';

/** @param {{ tokens?: { in?: unknown, out?: unknown, cacheWrite?: unknown } | null }} r */
function freshTokens(r) {
  const t = r.tokens;
  if (!t || typeof t !== 'object') return null;
  if (typeof t.in !== 'number' || !Number.isFinite(t.in)) return null;
  if (typeof t.out !== 'number' || !Number.isFinite(t.out)) return null;
  if (typeof t.cacheWrite !== 'number' || !Number.isFinite(t.cacheWrite)) return null;
  return t.in + t.out + t.cacheWrite;
}

/** @param {{ tokens?: { in?: unknown, out?: unknown, cacheWrite?: unknown } | null }[]} rs @param {string[]} pi */
function summarizeTokens(rs, pi) {
  let value = 0;
  let hasMissing = false;
  for (const r of rs) {
    const tok = freshTokens(r);
    if (tok === null) hasMissing = true;
    else value += tok;
  }
  return { value, missing: [...pi, ...(hasMissing ? ['tokens'] : [])] };
}

/** @param {Record<string, any>} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = /** @type {{ platform: string, session: string, parent?: string | null, agent?: string | null, model?: string | null, tokens?: { in?: unknown, out?: unknown, cacheWrite?: unknown } | null, project?: string, directory?: string }[]} */ (rows['session-cost']);
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const backlogClaims = forever?.['backlog-claims'] ?? {};
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];

  const roleBuckets = /** @type {Map<string, { pf: string, group: string, rs: typeof all, sessions: Set<string> }>} */ (new Map());
  const itemGroups = /** @type {Map<string, Map<string, { rs: typeof all, sessions: Set<string> }>>} */ (new Map());
  const itemTotals = /** @type {Map<string, { rs: typeof all, sessions: Set<string> }>} */ (new Map());

  for (const r of all) {
    const pf = r.platform;
    const group = roleGroupOf(r, roleMap);
    const rk = `${pf}\t${group}`;
    let rb = roleBuckets.get(rk);
    if (!rb) roleBuckets.set(rk, rb = { pf, group, rs: [], sessions: new Set() });
    rb.rs.push(r);
    rb.sessions.add(r.session);

    const item = resolveItem(r, backlogClaims);
    if (item) {
      let groups = itemGroups.get(item);
      if (!groups) itemGroups.set(item, groups = new Map());
      let gb = groups.get(group);
      if (!gb) groups.set(group, gb = { rs: [], sessions: new Set() });
      gb.rs.push(r);
      gb.sessions.add(r.session);

      let tb = itemTotals.get(item);
      if (!tb) itemTotals.set(item, tb = { rs: [], sessions: new Set() });
      tb.rs.push(r);
      tb.sessions.add(r.session);
    }
  }

  const out = [];
  for (const b of [...roleBuckets.values()].sort((a, b) => a.pf.localeCompare(b.pf) || a.group.localeCompare(b.group))) {
    const { value, missing } = summarizeTokens(b.rs, pi);
    out.push({ suffix: `${b.pf}.${b.group}`, value, n: b.sessions.size, missing });
  }
  for (const item of [...itemGroups.keys()].sort((a, b) => a.localeCompare(b))) {
    const groups = /** @type {Map<string, { rs: typeof all, sessions: Set<string> }>} */ (itemGroups.get(item));
    for (const group of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
      const b = /** @type {{ rs: typeof all, sessions: Set<string> }} */ (groups.get(group));
      const { value, missing } = summarizeTokens(b.rs, pi);
      out.push({ suffix: `item.${item}.${group}`, value, n: b.sessions.size, missing });
    }
    const tb = /** @type {{ rs: typeof all, sessions: Set<string> }} */ (itemTotals.get(item));
    const { value, missing } = summarizeTokens(tb.rs, pi);
    out.push({ suffix: `item.${item}.total`, value, n: tb.sessions.size, missing });
  }
  return out;
}

/** @param {string} platform @param {string} session @param {string | null} agent @param {string} model @param {Record<string, unknown> | null} tokens @param {Record<string, unknown>} [extra] */
const row = (platform, session, agent, model, tokens, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent: null, agent, model, project: 'demo', directory: '/repo',
  cost: 1, tokens, unmatched: 0, ...extra,
});

export default {
  id: 'tokens-by-role-week',
  combine: 'sum',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: {
    kinds: { 'session-cost': ['platform', 'session', 'parent', 'agent', 'model', 'tokens', 'project', 'directory'] },
    forever: ['session-roles', 'backlog-claims'],
  },
  window: 'day-or-week',
  unit: 'tokens',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('claude-code', 'c1', 'main', 'sonnet', { in: 100, out: 50, cacheRead: 900, cacheWrite: 25 }, { directory: '/repo/.worktrees/feat-a' }),
        row('claude-code', 'c1', 'luna-bank:reviewer', 'haiku', { in: 40, out: 10, cacheRead: 200, cacheWrite: 5 }, { directory: '/repo/.worktrees/feat-a' }),
        row('claude-code', 'c2', 'main', 'opus', { in: 200, out: 100, cacheRead: 0, cacheWrite: 0 }, { directory: '/repo/.worktrees/feat-a' }),
        row('opencode', 'o1', 'build', 'gpt-5', { in: 300, out: 100, cacheRead: 500, cacheWrite: 50 }, { directory: '/repo' }),
        row('agy', 'a1', null, 'gemini-pro', null, { directory: '/repo/.worktrees/feat-a' }),
      ],
    },
    forever: {
      'session-roles': { c1: 'lead', c2: 'implementer', a1: 'implementer' },
      'backlog-claims': {
        claims: { demo: { 'feat-a': 'item-a' } },
        branches: { '/repo/.worktrees/feat-a': 'feat-a' },
      },
    },
    expected: [
      { id: 'tokens-by-role-week.agy.implementer', period: '2026-W48', value: 0, n: 1, unit: 'tokens', missing: ['tokens'] },
      { id: 'tokens-by-role-week.claude-code.implementer', period: '2026-W48', value: 300, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.claude-code.lead', period: '2026-W48', value: 175, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.claude-code.reviewer', period: '2026-W48', value: 55, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.opencode.user', period: '2026-W48', value: 450, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.item.item-a.implementer', period: '2026-W48', value: 300, n: 2, unit: 'tokens', missing: ['tokens'] },
      { id: 'tokens-by-role-week.item.item-a.lead', period: '2026-W48', value: 175, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.item.item-a.reviewer', period: '2026-W48', value: 55, n: 1, unit: 'tokens', missing: [] },
      { id: 'tokens-by-role-week.item.item-a.total', period: '2026-W48', value: 530, n: 3, unit: 'tokens', missing: ['tokens'] },
    ],
  }],
};
