// Pure shaper for Live Rules screen: guard fire rates and finding kinds. Used by: bin/feature/ui/views/live-rules.mjs.
import { FKINDS, ROLES } from './charts.mjs';
import { classifyRole } from './audit-shaping.mjs';

/**
 * @typedef {{
 *   win: 'today' | '7d' | '2w' | '1m',
 *   now: number,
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

/** @param {LiveRulesPayload | null} data */
export function shapeLiveRules(data) {
  const guards = data?.guards;
  const findings = data?.findings;

  const guardRows = [...(guards?.rows || [])].sort((a, b) => (b.fires - a.fires) || (b.runs - a.runs) || a.id.localeCompare(b.id));
  const totalBlocks = guardRows.reduce((a, g) => a + g.block, 0);
  const totalInjects = guardRows.reduce((a, g) => a + g.inject, 0);
  const neverFiring = guardRows.filter((g) => g.fires === 0).length;

  const findingCounts = FKINDS.map(([key, label]) => ({
    key,
    label,
    count: findings?.byKind?.[key] ?? 0,
  }));
  const findingsTotal = findings?.total ?? 0;

  const say = data
    ? `${neverFiring} guard${neverFiring === 1 ? '' : 's'} never fired.`
    : 'Loading rules and guard signals…';

  return {
    kpis: {
      blocks: totalBlocks,
      prevBlocks: guards?.prev?.blocks ?? null,
      injects: totalInjects,
      prevInjects: guards?.prev?.injects ?? null,
      guardErrors: guards?.errors ?? 0,
      prevGuardErrors: guards?.prev?.errors ?? null,
      neverFiring,
      prevNeverFiring: guards?.prev?.neverFiring ?? null,
    },
    guardRows,
    findingCounts,
    findingsTotal,
    reviewCount: findings?.reviews ?? 0,
    graphify: shapeGraphify(data?.graphify),
    say,
  };
}
