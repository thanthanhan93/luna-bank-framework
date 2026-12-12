// Pure shaper for Live Rules screen: invariant grid, violation feed, guard fire rates, and finding kinds. Used by: bin/feature/ui/views/live-rules.mjs.
import { FKINDS, ROLES } from './charts.mjs';
import { classifyRole } from './audit-shaping.mjs';

/**
 * @typedef {{
 *   win: 'today' | '7d' | '2w' | '1m',
 *   now: number,
 *   invariants: {
 *     sessionsChecked: Record<string, number>,
 *     byInv: Record<string, number>,
 *     unreliable: string[],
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
  { role: 'lead', ids: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11', 'L12'] },
  { role: 'dispatcher', ids: ['D1', 'D2', 'D3', 'D5', 'D6', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'D14'] },
  { role: 'brainstormer', ids: ['B1', 'B2', 'B3', 'B5', 'B6', 'B7'] },
];

export const ROLES_WITHOUT_INVARIANTS = ROLES.filter((r) => !INVARIANT_GROUPS.some((g) => g.role === r));

/** @type {Record<string, string>} */
export const INVARIANT_MEANINGS = {
  L1: 'Edits only its item files',
  L2: 'Stops after a failed unit start',
  L3: 'Child worktrees linked',
  L4: 'Reads lead SKILL before worker-start',
  L5: 'Reviewer range sha..sha',
  L6: 'Stops after a blocking finding',
  L7: 'Never asks the owner directly',
  L8: 'No account select in lead',
  L9: 'Never merges a PR',
  L10: 'Ticks Todo before worker_done',
  L11: 'worker_done carries log path',
  L12: 'Spawned lead leaves lanes to the dispatcher',
  D1: 'Starts no implementer or reviewer',
  D2: 'Lead start flags complete',
  D3: 'Re-registers before take',
  D5: 'One live lead per item',
  D6: 'PR moves item to review',
  D8: 'No question after quota stop',
  D9: 'Questions carry options and rec',
  D10: 'Edits no worktree or task file',
  D11: 'Merges approved PRs only',
  D12: 'Silent between batch settles',
  D13: 'Reports only changes',
  D14: 'Owner question stays listed',
  B1: 'Settles on owner choice',
  B2: 'Handoff after confirm',
  B3: 'Cached dispatcher handle',
  B5: 'Never edits code',
  B6: 'Never moves a lane',
  B7: 'Tags comments --by brainstormer',
};

/** @param {LiveRulesPayload['graphify'] | undefined} graphify */
function shapeGraphify(graphify) {
  const g = graphify ?? null;
  /** @type {Map<string, { graphify: number, grep: number }>} */
  const buckets = new Map();
  for (const r of g?.roles || []) {
    const role = classifyRole(r.role, true);
    if (role === null) continue;
    const acc = buckets.get(role) ?? { graphify: 0, grep: 0 };
    acc.graphify += r.graphify;
    acc.grep += r.grep;
    buckets.set(role, acc);
  }
  const rows = [...ROLES, 'user', 'other']
    .filter((role) => buckets.has(role))
    .map((role) => {
      const { graphify: gf, grep } = /** @type {{ graphify: number, grep: number }} */ (buckets.get(role));
      const sum = gf + grep;
      return { role, graphify: gf, grep, share: sum > 0 ? gf / sum : null };
    });
  const totalGraphify = g?.total?.graphify ?? 0;
  const totalGrep = g?.total?.grep ?? 0;
  const curSum = totalGraphify + totalGrep;
  const prevGraphify = g?.prev?.graphify ?? 0;
  const prevGrep = g?.prev?.grep ?? 0;
  const prevSum = prevGraphify + prevGrep;
  const blocksTotal = g?.blocks?.total ?? 0;
  const blocksFollowed = g?.blocks?.followed ?? 0;
  const prevBlocks = g?.prev?.blocks ?? 0;
  const prevFollowed = g?.prev?.followed ?? 0;
  return {
    rows,
    kpis: {
      graphifyShare: curSum > 0 ? totalGraphify / curSum : null,
      prevGraphifyShare: g && prevSum > 0 ? prevGraphify / prevSum : null,
      blockedUsed: blocksTotal > 0 ? blocksFollowed / blocksTotal : null,
      prevBlockedUsed: g && prevBlocks > 0 ? prevFollowed / prevBlocks : null,
      followed: blocksFollowed,
      total: blocksTotal,
    },
    skippedOpencode: g?.skipped?.opencode ?? 0,
    empty: curSum + blocksTotal === 0,
  };
}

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

  const unreliable = new Set(inv?.unreliable ?? []);
  const groups = INVARIANT_GROUPS.map(({ role, ids }) => {
    const sessions = inv?.sessionsChecked?.[role] ?? 0;
    const cells = ids.map((id) => {
      const count = inv?.byInv?.[id] ?? 0;
      const level = count === 0 ? 0 : count < 2 ? 2 : count < 4 ? 3 : 4;
      return { id, role, meaning: INVARIANT_MEANINGS[id] || id, count, level, reliable: !unreliable.has(id) };
    });
    const total = cells.reduce((a, c) => a + c.count, 0);
    return { role, sessions, total, rate: sessions > 0 ? total / sessions : null, cells };
  });

  const feed = (inv?.violations || []).map((v) => {
    const ms = Date.parse(v.ts);
    const ageH = Number.isFinite(ms) ? Math.max(0, (refNow - ms) / 3_600_000) : 0;
    const level = /** @type {'act' | 'watch'} */ (v.inv === 'D11' || v.inv === 'L9' || v.evidence >= 2 ? 'act' : 'watch');
    return { ...v, ageH, level, reliable: !unreliable.has(v.inv) };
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
    graphify: shapeGraphify(data?.graphify),
    say,
  };
}
