// Tool: recomputes dashboard figures from the stored bank data with independent code and prints a verified, wrong or unverifiable verdict per check. Run: node tools/dashboard-recompute/dashboard-recompute.mjs [--only <check>] [--json]. Used by: owner.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { BANK, ROOT } from '../../bin/infra/roots.mjs';
import { compareRows } from './compare.mjs';
import { adapterFixRate, curateDuration, hookLatency, sessionsPerRole, sessionsPerRoleWeekly, stockFlow, stockFlowMonthly, sumDaysToWeeks } from './history-measures.mjs';
import { cleanupActions, cleanupBatches, costPerMergedPr, reviewerFindings, reviewRounds, silentExits, unitMinutes } from './ledger-measures.mjs';
import { agyPriceTable, graphifyUseByRole, leftoversToTidy, sessionStartContext } from './live-checks.mjs';
import { dashboardRows, projectNameOf } from './raw.mjs';
import { claudeHookLatencyFromTranscripts, curateDurationsFromRunLog, githubMergesPerWeek, mergeCoverageGaps } from './source-checks.mjs';
import { startUi } from './ui-server.mjs';

/** @typedef {import('./live-checks.mjs').Outcome} Outcome */
/** @typedef {import('./compare.mjs').CompareRow} CompareRow */
/** @typedef {{ bank: string, root: string, now: number }} Ctx */
/** @typedef {{ no: string, id: string, run: (ctx: Ctx) => Promise<Outcome> }} Check */
/** @typedef {{ wrong?: boolean, unverifiable?: boolean, details: string[] }} Extra */

/** @param {string} id @param {(ctx: Ctx) => CompareRow[]} recompute @param {(ctx: Ctx, dashboard: CompareRow[]) => Extra} [extra] @returns {(ctx: Ctx) => Promise<Outcome>} */
const measureRun = (id, recompute, extra) => async ctx => {
  const dashboard = /** @type {CompareRow[]} */ (dashboardRows(ctx, id));
  const result = compareRows(dashboard, recompute(ctx));
  const more = extra?.(ctx, dashboard) ?? { details: [] };
  return {
    verdict: result.verdict === 'wrong' || more.wrong ? 'wrong' : more.unverifiable ? 'unverifiable' : 'verified',
    figure: `${result.compared} dashboard rows compared, ${result.mismatches[0] ?? 'all equal'}`,
    details: [...result.mismatches.slice(1), ...more.details],
  };
};

/** @type {(ctx: Ctx, dashboard: CompareRow[]) => Extra} */
const weekRollup = (ctx, dashboard) => {
  const weekly = sessionsPerRoleWeekly(ctx);
  const summed = sumDaysToWeeks(dashboard);
  const result = compareRows(summed, weekly.filter(r => summed.some(s => s.period === r.period)));
  return result.verdict === 'wrong' ? { wrong: true, details: [`week view (sum of day rows) against distinct root sessions per week: ${result.mismatches.join('; ')}`] } : { details: [`${summed.length} week cells with day rows equal the distinct root sessions of their week`] };
};

/** @type {(ctx: Ctx, dashboard: CompareRow[]) => Extra} */
const monthSpec = (ctx, dashboard) => {
  const spec = stockFlowMonthly(ctx);
  const shown = new Map();
  for (const r of dashboard) {
    if (r.id !== 'rule-skill-stock-flow.total.added' && r.id !== 'rule-skill-stock-flow.total.removed') continue;
    const key = `${r.period.slice(0, 7)}.${r.id.endsWith('added') ? 'added' : 'removed'}`;
    shown.set(key, (shown.get(key) ?? 0) + (r.value ?? 0));
  }
  const lines = [];
  for (const [month, m] of spec) for (const kind of /** @type {const} */ (['added', 'removed'])) {
    const got = shown.get(`${month}.${kind}`) ?? 0;
    if (got !== m[kind]) lines.push(`${month} ${kind}: day-over-day rows sum to ${got}, the spec's week-over-week reading gives ${m[kind]} (spec text lags the code)`);
  }
  return { details: lines };
};

/** @type {(ctx: Ctx, dashboard: CompareRow[]) => Extra} */
const hookTranscripts = (_ctx, dashboard) => {
  const claude = dashboard.filter(r => r.id.startsWith('hook-latency-by-event.claude.') && /^\d{4}-W\d{2}$/.test(r.period));
  const week = claude.map(r => r.period).sort().at(-1);
  if (!week) return { unverifiable: true, details: ['no Claude week to compare with transcripts'] };
  const raw = claudeHookLatencyFromTranscripts(week);
  const off = [];
  let events = 0;
  for (const [event, m] of raw) {
    const shown = (/** @type {string} */ stat) => claude.find(r => r.id === `hook-latency-by-event.claude.${event}.${stat}` && r.period === week);
    if (!shown('p50') || !m.n) continue;
    events++;
    const far = (/** @type {number | null | undefined} */ a, /** @type {number | null} */ b, /** @type {number} */ tol) => a == null || b == null || Math.abs(a - b) > tol * Math.max(1, b);
    if (far(shown('p50')?.n, m.n, 0.05) || far(shown('p50')?.value, m.p50, 0.03) || far(shown('p95')?.value, m.p95, 0.03)) off.push(`${week} ${event}: dashboard n=${shown('p50')?.n} p50=${shown('p50')?.value} p95=${shown('p95')?.value}, transcripts n=${m.n} p50=${m.p50} p95=${m.p95}`);
  }
  if (!events) return { unverifiable: true, details: [`${week}: no Claude hook event was found in the transcripts to compare`] };
  return { wrong: off.length > 0, details: off.length ? off : [`${week}: ${events} Claude hook events match the raw transcripts within 5% on count and 3% on p50 and p95`] };
};

/** The cost per PR of a week whose ledger merges are within 5% of GitHub's count; any other week has no value. @type {(ctx: Ctx) => CompareRow[]} */
const coveredCostPerMergedPr = ctx => {
  const github = githubMergesPerWeek(ctx.root);
  if (!github) throw new Error('gh could not list merged PRs, so the ledger merge count is not compared with GitHub');
  return costPerMergedPr(ctx, { project: projectNameOf(ctx.root), github });
};

/** @type {(ctx: Ctx, dashboard: CompareRow[]) => Extra} */
const mergeCoverage = (ctx, dashboard) => {
  const gaps = mergeCoverageGaps(ctx, projectNameOf(ctx.root), dashboard.filter(r => r.value !== null).map(r => r.period));
  if (!gaps) return { unverifiable: true, details: ['gh could not list merged PRs, so the ledger merge count is not compared with GitHub'] };
  return { wrong: gaps.length > 0, details: gaps.length ? gaps.map(g => `merge count in the divisor differs from GitHub: ${g}`) : ['ledger merged-PR counts are within 5% of GitHub for every week with a value'] };
};

/** @param {() => Promise<{ get: (path: string) => Promise<any> }>} ui @returns {Check[]} */
export const checks = ui => {
  /** @param {(ctx: import('./live-checks.mjs').LiveCtx) => Promise<Outcome>} fn @returns {(ctx: Ctx) => Promise<Outcome>} */
  const live = fn => ctx => fn({ ...ctx, ui });
  /** @type {(ctx: Ctx) => Promise<Outcome>} */
  const curate = async ctx => {
    const dashboard = /** @type {CompareRow[]} */ (dashboardRows(ctx, 'curate-duration-and-manual-share'));
    const fromLog = compareRows(dashboard.filter(r => r.id.endsWith('duration-median')), curateDurationsFromRunLog(ctx));
    const fromStored = compareRows(dashboard, curateDuration(ctx));
    return {
      verdict: fromLog.verdict === 'wrong' || fromStored.verdict === 'wrong' ? 'wrong' : 'verified',
      figure: `${fromLog.compared} duration-median days compared with the curate run log: ${fromLog.mismatches[0] ?? 'all equal'}`,
      details: [...fromLog.mismatches.slice(1), fromStored.verdict === 'verified' ? `all ${fromStored.compared} rows equal a recompute from the stored curate-run rows grouped by the row's own timestamp (the snapshot time, not the run's end)` : `stored-row recompute differs: ${fromStored.mismatches[0]}`],
    };
  };
  return [
    { no: '42', id: 'curate-duration-and-manual-share', run: curate },
    { no: '49', id: 'sessions-per-cli-role-week', run: measureRun('sessions-per-cli-role-week', sessionsPerRole, weekRollup) },
    { no: '50', id: 'cleanup-actions-per-month', run: measureRun('cleanup-actions-per-month', cleanupActions) },
    { no: '51', id: 'cleanup-tokens-saved-per-batch', run: measureRun('cleanup-tokens-saved-per-batch', cleanupBatches) },
    { no: '53', id: 'rule-skill-stock-flow', run: measureRun('rule-skill-stock-flow', stockFlow, monthSpec) },
    { no: '56', id: 'unit-minutes-by-role', run: measureRun('unit-minutes-by-role', unitMinutes) },
    { no: '57', id: 'silent-exits-by-role', run: measureRun('silent-exits-by-role', silentExits) },
    { no: '59', id: 'review-first-pass-and-rounds', run: measureRun('review-first-pass-and-rounds', reviewRounds) },
    { no: '60', id: 'reviewer-findings-by-kind', run: measureRun('reviewer-findings-by-kind', reviewerFindings) },
    { no: '63', id: 'hook-latency-by-event', run: measureRun('hook-latency-by-event', hookLatency, hookTranscripts) },
    { no: '64', id: 'adapter-fix-commit-rate', run: measureRun('adapter-fix-commit-rate', adapterFixRate) },
    { no: '66', id: 'cost-per-merged-pr', run: measureRun('cost-per-merged-pr', coveredCostPerMergedPr, mergeCoverage) },
    { no: 'ctx', id: 'session-start-context', run: live(sessionStartContext) },
    { no: 'gfy', id: 'graphify-use-by-role', run: live(graphifyUseByRole) },
    { no: 'lft', id: 'leftovers-to-tidy', run: live(leftoversToTidy) },
    { no: 'agy', id: 'agy-price-table', run: live(agyPriceTable) },
  ];
};

/** @param {string[]} argv */
export async function main(argv) {
  const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : '';
  const ctx = { bank: BANK, root: ROOT, now: Date.now() };
  /** @type {Awaited<ReturnType<typeof startUi>> | null} */
  let server = null;
  const ui = async () => (server ??= await startUi(ctx));
  const results = [];
  try {
    for (const check of checks(ui).filter(c => !only || c.id === only || c.no === only)) {
      try {
        results.push({ no: check.no, id: check.id, ...(await check.run(ctx)) });
      } catch (e) {
        results.push({ no: check.no, id: check.id, verdict: 'unverifiable', figure: `check failed: ${/** @type {Error} */ (e).message}`, details: /** @type {string[]} */ ([]) });
      }
    }
  } finally {
    server?.stop();
  }
  if (argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
  else for (const r of results) console.log(`${r.no}\t${r.id}\t${r.verdict}\t${r.figure}${r.details.map(d => `\n\t- ${d}`).join('')}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
