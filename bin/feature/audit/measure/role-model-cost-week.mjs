// Measure role-model-cost-week: weekly session cost and counts by CLI, role group, model, item, and coverage.
import { hasPreRemovalPi, share } from '../measure-kit.mjs';
import { worktreeBranch } from '../../../entity/backlog.mjs';

/** @type {Record<string, string>} */
const AGENT_ROLE_GROUP = {
  general: 'generic',
  'general-purpose': 'generic',
  explore: 'generic',
  Explore: 'generic',
  Plan: 'generic',
  research: 'researcher',
  worker: 'generic',
};

/** @param {string | null | undefined} agent */
function mapAgentToGroup(agent) {
  if (!agent) return 'generic';
  if (Object.hasOwn(AGENT_ROLE_GROUP, agent)) return AGENT_ROLE_GROUP[agent];
  if (agent.startsWith('luna-bank:')) return agent.slice('luna-bank:'.length);
  if (agent.startsWith('pstack:')) return 'pstack';
  return agent;
}

/** @param {string | undefined} role */
const normalizeRole = role => (role && Object.hasOwn(AGENT_ROLE_GROUP, role) ? AGENT_ROLE_GROUP[role] : role);
/** @param {Record<string, string>} roleMap @param {string} sid */
const hasNamedRole = (roleMap, sid) => Boolean(roleMap[sid] && roleMap[sid] !== 'worker');

/** @param {{ platform: string, agent?: string | null, parent?: string | null }} r */
const isRootRow = r => (r.platform === 'claude-code' ? !r.agent || r.agent === 'main' : !r.parent);

// Claude role coverage is 0% in <=2026-W47 because role-map-worker-sessions started recording Claude UUIDs in 2026-W48; basename/sessionId join matches.
/** @param {{ platform: string, session: string, agent?: string | null, parent?: string | null }} r @param {Record<string, string>} roleMap */
export function roleGroupOf(r, roleMap) {
  if (isRootRow(r)) {
    const reg = normalizeRole(roleMap[r.session]);
    if (reg) return reg;
    if (r.platform === 'opencode' && r.agent && r.agent !== 'build' && r.agent !== 'plan') return mapAgentToGroup(r.agent);
    return 'user';
  }
  if (r.platform !== 'claude-code' && roleMap[r.session]) return /** @type {string} */ (normalizeRole(roleMap[r.session]));
  return mapAgentToGroup(r.agent);
}

/** @param {{ directory?: string, project?: string }} r @param {{ branches?: Record<string, string>, claims?: Record<string, Record<string, string>> }} backlogClaims */
export function resolveItem(r, backlogClaims) {
  const dir = r.directory || '';
  if (!dir) return '';
  const branch = backlogClaims?.branches?.[dir] || worktreeBranch(dir);
  if (!branch) return '';
  const claims = backlogClaims?.claims ?? {};
  if (r.project && claims[r.project]?.[branch]) return claims[r.project][branch];
  if (!r.project) {
    for (const projClaims of Object.values(claims)) {
      if (projClaims[branch]) return projClaims[branch];
    }
  }
  return '';
}

/** @param {{ cost: number | null, costEstimated?: boolean }[]} rs @param {string[]} pi */
function summarizeBucket(rs, pi) {
  const known = rs.filter(r => r.cost !== null);
  const value = known.length ? known.reduce((s, r) => s + /** @type {number} */ (r.cost), 0) : null;
  const missing = [
    ...pi,
    ...(known.length < rs.length ? ['cost'] : []),
    ...(rs.some(r => r.costEstimated) ? ['cost-estimated'] : []),
  ];
  return { value, missing };
}

/** @param {Record<string, any>} rows @param {{ period: string, forever?: Record<string, any> }} ctx */
function compute(rows, { period, forever }) {
  const all = /** @type {{ platform: string, session: string, parent?: string | null, agent?: string | null, model?: string | null, cost: number | null, costEstimated?: boolean, project?: string, directory?: string }[]} */ (rows['session-cost']);
  if (!all.length) return [];
  const roleMap = forever?.['session-roles'] ?? {};
  const backlogClaims = forever?.['backlog-claims'] ?? {};
  const pi = hasPreRemovalPi(period) ? ['pi'] : [];

  const costBuckets = /** @type {Map<string, { pf: string, group: string, model: string, rs: typeof all, sessions: Set<string> }>} */ (new Map());
  const itemBuckets = /** @type {Map<string, { pf: string, group: string, item: string, rs: typeof all, sessions: Set<string> }>} */ (new Map());
  const rootsByPf = /** @type {Map<string, Map<string, { hasRole: boolean, hasItem: boolean }>>} */ (new Map());

  const childItems = [];
  for (const r of all) {
    const pf = r.platform;
    const group = roleGroupOf(r, roleMap);
    const model = r.model || 'unknown';
    const ck = `${pf}\t${group}\t${model}`;
    let cb = costBuckets.get(ck);
    if (!cb) costBuckets.set(ck, cb = { pf, group, model, rs: [], sessions: new Set() });
    cb.rs.push(r);
    cb.sessions.add(r.session);

    const item = resolveItem(r, backlogClaims);
    if (item) {
      const ik = `${pf}\t${group}\t${item}`;
      let ib = itemBuckets.get(ik);
      if (!ib) itemBuckets.set(ik, ib = { pf, group, item, rs: [], sessions: new Set() });
      ib.rs.push(r);
      ib.sessions.add(r.session);
    }

    if (isRootRow(r)) {
      let pfRoots = rootsByPf.get(pf);
      if (!pfRoots) rootsByPf.set(pf, pfRoots = new Map());
      const prev = pfRoots.get(r.session) ?? { hasRole: hasNamedRole(roleMap, r.session), hasItem: false };
      if (item) prev.hasItem = true;
      pfRoots.set(r.session, prev);
    } else if (item) {
      childItems.push({ pf, rootId: r.parent ?? r.session });
    }
  }
  for (const { pf, rootId } of childItems) {
    const root = rootsByPf.get(pf)?.get(rootId);
    if (root) root.hasItem = true;
  }

  const out = [];
  for (const b of [...costBuckets.values()].sort((a, b) => a.pf.localeCompare(b.pf) || a.group.localeCompare(b.group) || a.model.localeCompare(b.model))) {
    const { value, missing } = summarizeBucket(b.rs, pi);
    out.push({ suffix: `${b.pf}.${b.group}.${b.model}`, value, n: b.sessions.size, missing });
  }
  for (const b of [...itemBuckets.values()].sort((a, b) => a.pf.localeCompare(b.pf) || a.group.localeCompare(b.group) || a.item.localeCompare(b.item))) {
    const { value, missing } = summarizeBucket(b.rs, pi);
    out.push({ suffix: `item.${b.pf}.${b.group}.${b.item}`, value, n: b.sessions.size, unit: 'usd', missing });
  }

  let totalRoots = 0, totalWithRole = 0, totalWithItem = 0;
  const pfCov = [];
  for (const [pf, pfRoots] of [...rootsByPf].sort((a, b) => a[0].localeCompare(b[0]))) {
    const n = pfRoots.size;
    let withRole = 0, withItem = 0;
    for (const v of pfRoots.values()) {
      if (v.hasRole) withRole++;
      if (v.hasItem) withItem++;
    }
    totalRoots += n;
    totalWithRole += withRole;
    totalWithItem += withItem;
    pfCov.push(
      { suffix: `coverage.role.${pf}`, value: share(withRole, n), n, unit: 'share', missing: pi },
      { suffix: `coverage.item.${pf}`, value: share(withItem, n), n, unit: 'share', missing: pi },
    );
  }
  out.push(
    { suffix: 'coverage.role', value: share(totalWithRole, totalRoots), n: totalRoots, unit: 'share', missing: pi },
    { suffix: 'coverage.item', value: share(totalWithItem, totalRoots), n: totalRoots, unit: 'share', missing: pi },
    ...pfCov,
  );
  return out;
}

/** @param {string} platform @param {string} session @param {string | null} agent @param {string} model @param {number} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, agent, model, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent: null, agent, model, project: 'demo', directory: '/repo',
  cost, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});

const ROLLUP = { now: 0, rows: { 'session-cost': [
  row('claude-code', 'c1', 'main', 'sonnet', 2, { day: '2026-11-25', at: '2026-11-25T00:00:00.000Z' }),
  row('claude-code', 'c2', 'main', 'sonnet', 3, { day: '2026-11-26', at: '2026-11-26T00:00:00.000Z' }),
  row('opencode', 'o1', 'build', 'gpt-5', 1, { day: '2026-11-25', at: '2026-11-25T00:00:00.000Z' }),
  row('opencode', 'o2', 'build', 'gpt-5', 4, { day: '2026-11-26', at: '2026-11-26T00:00:00.000Z' }),
] } };

export default {
  id: 'role-model-cost-week',
  combine: /** @param {string} s */ s => (s.startsWith('coverage.') ? 'recompute' : 'sum'),
  rollupCase: ROLLUP,
  row: 'orchestrate / Lower cost at kept quality',
  inputs: {
    kinds: { 'session-cost': ['platform', 'session', 'parent', 'agent', 'model', 'cost', 'costEstimated', 'project', 'directory'] },
    forever: ['session-roles', 'backlog-claims'],
  },
  window: 'day-or-week',
  unit: 'usd',
  compute,
  cases: [{
    now: 0,
    rows: {
      'session-cost': [
        row('claude-code', 'c1', 'main', 'sonnet', 2, { directory: '/repo/.worktrees/feat-a' }),
        row('claude-code', 'c1', 'luna-bank:reviewer', 'haiku', 0.5, { directory: '/repo/.worktrees/feat-a' }),
        row('claude-code', 'c1', 'pstack:poteto-agent', 'sonnet', 1.5, { directory: '/repo/.worktrees/feat-a' }),
        row('claude-code', 'c2', 'main', 'opus', 4, { directory: '/repo' }),
        row('claude-code', 'c2', 'general-purpose', 'haiku', 1, { directory: '/repo' }),
        row('opencode', 'o1', 'build', 'gpt-5', 3, { directory: '/repo/.worktrees/missing-claim' }),
        row('opencode', 'o2', 'explore', 'gpt-5-mini', 0.25, { parent: 'o1', directory: '/repo/.worktrees/missing-claim' }),
        row('agy', 'a1', null, 'gemini-pro', 2, { costEstimated: true, directory: '/repo/.worktrees/feat-a' }),
      ],
    },
    forever: {
      'session-roles': { c2: 'implementer', a1: 'researcher' },
      'backlog-claims': {
        claims: { demo: { 'feat-a': 'item-a' } },
        branches: { '/repo/.worktrees/feat-a': 'feat-a' },
      },
    },
    expected: [
      { id: 'role-model-cost-week.agy.researcher.gemini-pro', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: ['cost-estimated'] },
      { id: 'role-model-cost-week.claude-code.generic.haiku', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.claude-code.implementer.opus', period: '2026-W48', value: 4, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.claude-code.pstack.sonnet', period: '2026-W48', value: 1.5, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.claude-code.reviewer.haiku', period: '2026-W48', value: 0.5, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.claude-code.user.sonnet', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.opencode.generic.gpt-5-mini', period: '2026-W48', value: 0.25, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.opencode.user.gpt-5', period: '2026-W48', value: 3, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.item.agy.researcher.item-a', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: ['cost-estimated'] },
      { id: 'role-model-cost-week.item.claude-code.pstack.item-a', period: '2026-W48', value: 1.5, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.item.claude-code.reviewer.item-a', period: '2026-W48', value: 0.5, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.item.claude-code.user.item-a', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: [] },
      { id: 'role-model-cost-week.coverage.role', period: '2026-W48', value: 0.5, n: 4, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.item', period: '2026-W48', value: 0.5, n: 4, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.role.agy', period: '2026-W48', value: 1, n: 1, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.item.agy', period: '2026-W48', value: 1, n: 1, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.role.claude-code', period: '2026-W48', value: 0.5, n: 2, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.item.claude-code', period: '2026-W48', value: 0.5, n: 2, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.role.opencode', period: '2026-W48', value: 0, n: 1, unit: 'share', missing: [] },
      { id: 'role-model-cost-week.coverage.item.opencode', period: '2026-W48', value: 0, n: 1, unit: 'share', missing: [] },
    ],
  }],
};
