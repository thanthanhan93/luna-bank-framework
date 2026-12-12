// Session unit and role: every `session-cost` row is one session unit (a same-CLI child or a separate session) with its own role; an untracked root is `user`. Used by: bin/feature/audit/measure/role-model-cost-week.mjs, bin/feature/audit/measure/sessions-per-cli-role-week.mjs, bin/feature/audit/measure/session-cost-distribution-week.mjs, bin/feature/audit/measure/tokens-by-role-week.mjs, bin/feature/audit/measure/compactions-by-role.mjs, bin/feature/audit/measure/idle-time-and-cache-rewrite-by-role.mjs, bin/feature/audit/collect/context-turns.mjs, bin/feature/audit/skill-idle.mjs.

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
export function mapAgentToGroup(agent) {
  if (!agent) return 'generic';
  if (Object.hasOwn(AGENT_ROLE_GROUP, agent)) return AGENT_ROLE_GROUP[agent];
  if (agent.startsWith('luna-bank:')) return agent.slice('luna-bank:'.length);
  if (agent.startsWith('pstack:')) return 'pstack';
  return agent;
}

/** @param {string | undefined} role */
const normalizeRole = role => (role && Object.hasOwn(AGENT_ROLE_GROUP, role) ? AGENT_ROLE_GROUP[role] : role);

/** @param {{ platform: string, agent?: string | null, parent?: string | null }} r */
export const isRootRow = r => (r.platform === 'claude-code' ? !r.agent || r.agent === 'main' : !r.parent);

/** Whether the unit has a transcript series of its own: a root, or a child of a platform that gives each session its own id (a claude-code child shares its parent's transcript).
 * @param {{ platform: string, agent?: string | null, parent?: string | null }} r */
export const hasOwnSeries = r => r.platform !== 'claude-code' || isRootRow(r);

// Claude role coverage is 0% in <=2026-W47 because role-map-worker-sessions started recording Claude UUIDs in 2026-W48; basename/sessionId join matches.
/** The role of one session unit: a root takes its registered role, else `user`; a child takes its registered role (non-claude) or its agent type.
 * @param {{ platform: string, session: string, agent?: string | null, parent?: string | null }} r @param {Record<string, string>} roleMap */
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

/** Identity of a session unit: a claude-code child shares its parent's session id and differs by agent; other platforms give each session its own id.
 * @param {{ platform: string, session: string, agent?: string | null }} r */
export const unitKey = r => (r.platform === 'claude-code' ? `${r.platform}|${r.session}|${r.agent ?? 'main'}` : `${r.platform}|${r.session}`);
