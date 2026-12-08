// Pure shaper for Live Rules screen: invariant grid, violation feed, guard fire rates, and finding kinds. Used by: bin/feature/ui/views/live-rules.mjs.
import { FKINDS } from './charts.mjs';

/**
 * @typedef {{
 *   win: 'today' | '7d' | '2w' | '1m',
 *   now: number,
 *   invariants: {
 *     sessionsChecked: Record<string, number>,
 *     byInv: Record<string, number>,
 *     total: number,
 *     prevTotal: number,
 *     mergeWithoutApproval: number,
 *     prevMergeWithoutApproval: number,
 *     violations: Array<{ inv: string, role: string, evidence: number, detail: string, session: string, cli: string, ts: string }>,
 *   },
 *   guards: {
 *     rows: Array<{ id: string, scope: string, effect: string, runs: number, fires: number, block: number, inject: number, errors: number }>,
 *     errors: number,
 *     prev: { blocks: number, injects: number, errors: number, neverFiring: number },
 *   },
 *   findings: {
 *     total: number,
 *     reviews: number,
 *     prevTotal: number,
 *     prevReviews: number,
 *     byKind: Record<string, number>,
 *   },
 *   graphify?: {
 *     roles: Array<{ role: string, graphify: number, grep: number }>,
 *     total: { graphify: number, grep: number },
 *     blocks: { total: number, followed: number },
 *     prev: { graphify: number, grep: number, blocks: number, followed: number },
 *     skipped: { opencode: number },
 *   } | null,
 * }} LiveRulesPayload
 */

/** @type {ReadonlyArray<{ role: 'lead' | 'dispatcher' | 'brainstormer', ids: readonly string[] }>} */
export const INVARIANT_GROUPS = [
  { role: 'lead', ids: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11'] },
  { role: 'dispatcher', ids: ['D1', 'D2', 'D3', 'D5', 'D6', 'D8', 'D9', 'D10', 'D11'] },
  { role: 'brainstormer', ids: ['B1', 'B2', 'B3', 'B5', 'B6', 'B7'] },
];

export const ROLES_WITHOUT_INVARIANTS = ['implementer', 'reviewer'];

/** @type {Record<string, string>} */
export const INVARIANT_MEANINGS = {
  L1: 'Edits only its item files',
  L2: 'Stops after a failed worker-start',
  L3: 'Child worktrees linked',
  L4: 'Reads lead SKILL before worker-start',
  L5: 'Reviewer range sha..sha',
  L6: 'Stops after a blocking finding',
  L7: 'Never asks the owner directly',
  L8: 'No account select in lead',
  L9: 'Never merges a PR',
  L10: 'Ticks Todo before worker_done',
  L11: 'worker_done carries log path',
  D1: 'Starts no implementer or reviewer',
  D2: 'Lead start flags complete',
  D3: 'Re-registers before take',
  D5: 'One live lead per item',
  D6: 'PR moves item to review',
  D8: 'No question after quota stop',
  D9: 'Questions carry options and rec',
  D10: 'Edits no worktree or task file',
  D11: 'Merges approved PRs only',
  B1: 'Settles on owner choice',
  B2: 'Handoff after confirm',
  B3: 'Cached dispatcher handle',
  B5: 'Never edits code',
  B6: 'Never moves a lane',
  B7: 'Tags comments --by brainstormer',
};

/** @param {LiveRulesPayload | null} data @param {number} [now] */
export function shapeLiveRules(data, now = Date.now()) {
  const refNow = data?.now || now;
  const inv = data?.invariants;
  const guards = data?.guards;
  const findings = data?.findings;

  const guardRows = [...(guards?.rows || [])].sort((a, b) => (b.fires - a.fires) || (b.runs - a.runs) || a.id.localeCompare(b.id));
  const totalBlocks = guardRows.reduce((a, g) => a + g.block, 0);
  const totalInjects = guardRows.reduce((a, g) => a + g.inject, 0);
  const neverFiring = guardRows.filter((g) => g.fires === 0).length;

  const groups = INVARIANT_GROUPS.map(({ role, ids }) => {
    const sessions = inv?.sessionsChecked?.[role] ?? 0;
    const cells = ids.map((id) => {
      const count = inv?.byInv?.[id] ?? 0;
      const level = count === 0 ? 0 : count < 2 ? 2 : count < 4 ? 3 : 4;
      return { id, role, meaning: INVARIANT_MEANINGS[id] || id, count, level };
    });
    const total = cells.reduce((a, c) => a + c.count, 0);
    return { role, sessions, total, rate: sessions > 0 ? total / sessions : null, cells };
  });

  const feed = (inv?.violations || []).map((v) => {
    const ms = Date.parse(v.ts);
    const ageH = Number.isFinite(ms) ? Math.max(0, (refNow - ms) / 3_600_000) : 0;
    const level = /** @type {'act' | 'watch'} */ (v.inv === 'D11' || v.inv === 'L9' || v.evidence >= 2 ? 'act' : 'watch');
    return { ...v, ageH, level };
  });

  const findingCounts = FKINDS.map(([key, label]) => ({
    key,
    label,
    count: findings?.byKind?.[key] ?? 0,
  }));
  const findingsTotal = findings?.total ?? 0;

  const totalViol = inv?.total ?? 0;
  const say = data
    ? `${totalViol} invariant hit${totalViol === 1 ? '' : 's'}; ${neverFiring} guard${neverFiring === 1 ? '' : 's'} never fired.`
    : 'Loading rules and guard signals…';

  return {
    kpis: {
      violations: totalViol,
      prevViolations: inv?.prevTotal ?? null,
      mergeWithoutApproval: inv?.mergeWithoutApproval ?? 0,
      prevMergeWithoutApproval: inv?.prevMergeWithoutApproval ?? null,
      blocks: totalBlocks,
      prevBlocks: guards?.prev?.blocks ?? null,
      injects: totalInjects,
      prevInjects: guards?.prev?.injects ?? null,
      guardErrors: guards?.errors ?? 0,
      prevGuardErrors: guards?.prev?.errors ?? null,
      neverFiring,
      prevNeverFiring: guards?.prev?.neverFiring ?? null,
    },
    groups,
    feed,
    guardRows,
    findingCounts,
    findingsTotal,
    reviewCount: findings?.reviews ?? 0,
    say,
  };
}
