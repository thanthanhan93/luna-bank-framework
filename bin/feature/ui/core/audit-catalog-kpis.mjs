// Audit KPI and report-card catalog definitions. Used by: bin/feature/ui/core/audit-catalog.mjs.

/**
 * @typedef {{
 *   label: string,
 *   measureId: string,
 *   suffix?: string,
 *   metricSuffix?: string,
 *   merge?: import('../../../entity/audit-combine.mjs').Agg,
 *   aggMode?: 'exact' | 'sum-suffix' | 'mean-suffix' | 'max-suffix' | 'stock-total' | 'violations' | 'reliable-violations' | 'guard-fires',
 *   good: 'up' | 'down' | 'flat',
 *   unit: 'n' | 'usd' | 'pct' | 'h' | 'm' | 'ms' | 'tok',
 *   nograde?: boolean,
 *   gap?: string,
 * }} AuditKpiDef
 */

/** @type {Readonly<Record<string, string>>} */
const COLLECTOR_ITEMS = {
  'failing-tests-per-week': 'LBF-199',
  'flaky-tests-per-week': 'LBF-199',
  'real-process-share-of-failing-tests': 'LBF-239',
};

/**
 * Gap tag for a kept measure whose collector is not built yet (dashboard-standards rule 19): the owning backlog item.
 * @param {string} measureId
 * @returns {string | undefined}
 */
export const collectorGap = (measureId) => {
  const item = COLLECTOR_ITEMS[measureId];
  return item ? `collector ${item}` : undefined;
};

/** @type {Record<string, ReadonlyArray<AuditKpiDef>>} */
export const AUDIT_KPIS = {
  overview: [
    { label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', good: 'up', unit: 'n' },
    { label: 'Session cost', measureId: 'session-cost-usd-per-week', aggMode: 'sum-suffix', good: 'down', unit: 'usd' },
    { label: 'Cost per merged PR', measureId: 'cost-per-merged-pr', good: 'down', unit: 'usd' },
    { label: 'Violations', measureId: 'role-invariants', aggMode: 'reliable-violations', good: 'down', unit: 'n' },
    { label: 'Silent exits', measureId: 'silent-exits-by-role', aggMode: 'sum-suffix', good: 'down', unit: 'n' },
    { label: 'Curate runs that succeed', measureId: 'curate-success-share', good: 'up', unit: 'pct' },
  ],
  tasks: [
    { label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', good: 'up', unit: 'n' },
    { label: 'Handoff to merge', measureId: 'orchestrate-handoff-to-merge-hours-median', good: 'down', unit: 'h' },
    { label: 'Right first time', measureId: 'review-first-pass-and-rounds', suffix: 'first-pass-approval', good: 'up', unit: 'pct' },
    { label: 'Review rounds', measureId: 'review-first-pass-and-rounds', suffix: 'rounds-median', good: 'down', unit: 'n' },
    { label: 'Fix PRs per merge', measureId: 'fix-prs-per-merged-pr', good: 'down', unit: 'n' },
    { label: 'Owner turns per run', measureId: 'orchestrate-owner-turns-per-run', good: 'down', unit: 'n' },
    { label: 'No rework (14d)', measureId: 'hq-no-rework-share-proxy', good: 'up', unit: 'pct', nograde: true },
  ],
  workers: [
    { label: 'Sessions', measureId: 'sessions-per-week', aggMode: 'sum-suffix', good: 'flat', unit: 'n' },
    { label: 'Silent exits', measureId: 'silent-exits-by-role', aggMode: 'sum-suffix', good: 'down', unit: 'n' },
    { label: 'Lead unit p95', measureId: 'unit-minutes-by-role', suffix: 'claude.lead.p95', good: 'down', unit: 'm' },
    { label: 'Compactions / session', measureId: 'compactions-by-role', merge: 'mean', aggMode: 'mean-suffix', good: 'down', unit: 'n' },
    { label: 'Cache re-write cost', measureId: 'idle-time-and-cache-rewrite-by-role', metricSuffix: 'rewrite-usd', aggMode: 'sum-suffix', good: 'down', unit: 'usd' },
  ],
  cost: [
    { label: 'Session cost', measureId: 'session-cost-usd-per-week', aggMode: 'sum-suffix', good: 'down', unit: 'usd' },
    { label: 'Cost per merged PR', measureId: 'cost-per-merged-pr', good: 'down', unit: 'usd' },
    { label: 'Waste share', measureId: 'useful-vs-waste-per-week', suffix: 'waste-share', good: 'down', unit: 'pct' },
    { label: 'Cache read share of input', measureId: 'session-cache-hit-share', aggMode: 'mean-suffix', good: 'up', unit: 'pct' },
    { label: 'Top 5% sessions share of bill', measureId: 'session-cost-distribution-week', suffix: 'top5-share', good: 'down', unit: 'pct' },
    { label: 'Subagent share', measureId: 'subagent-cost-share', good: 'flat', unit: 'pct' },
    { label: 'First-run cost', measureId: 'orchestrate-usd-per-run', good: 'down', unit: 'usd', nograde: true },
  ],
  rules: [
    { label: 'Violations', measureId: 'role-invariants', aggMode: 'violations', good: 'down', unit: 'n' },
    { label: 'Guard blocks / session', measureId: 'guard-block-fires-per-session', aggMode: 'guard-fires', good: 'down', unit: 'n' },
    { label: 'Guard injects / session', measureId: 'guard-inject-fires-per-session', aggMode: 'guard-fires', good: 'down', unit: 'n' },
  ],
  reliability: [
    { label: 'Tool errors / session', measureId: 'tool-errors-per-session', good: 'down', unit: 'n' },
    { label: 'Role-map misses', measureId: 'role-map-misses-per-week', good: 'down', unit: 'n' },
    { label: 'Adapter fix rate', measureId: 'adapter-fix-commit-rate', good: 'down', unit: 'pct' },
    { label: 'Failing tests', measureId: 'failing-tests-per-week', good: 'down', unit: 'n' },
    { label: 'Flaky tests', measureId: 'flaky-tests-per-week', good: 'down', unit: 'n' },
    { label: 'Real-process share', measureId: 'real-process-share-of-failing-tests', good: 'down', unit: 'pct' },
    { label: 'Orphan processes', measureId: 'orphan-processes-per-run', good: 'down', unit: 'n' },
  ],
  bank: [
    { label: 'Session-start context', measureId: 'session-start-chars', aggMode: 'max-suffix', good: 'down', unit: 'n' },
    { label: 'Orchestrate prompt size', measureId: 'orchestrate-prompt-bytes', good: 'down', unit: 'n', nograde: true },
    { label: 'Rule and skill stock', measureId: 'rule-skill-stock', aggMode: 'stock-total', good: 'down', unit: 'tok' },
    { label: 'Added this month', measureId: 'rule-skill-stock-flow', suffix: 'total.added', good: 'down', unit: 'tok' },
    { label: 'Searches with no hit', measureId: 'bank-search-zero-hit-share', aggMode: 'mean-suffix', good: 'down', unit: 'pct' },
    { label: 'Skills missed', measureId: 'skill-miss-share', good: 'down', unit: 'pct' },
    { label: 'Knowledge reads', measureId: 'knowledge-read-count', aggMode: 'sum-suffix', good: 'up', unit: 'n' },
  ],
  curate: [
    { label: 'Curate runs that succeed', measureId: 'curate-success-share', good: 'up', unit: 'pct' },
    { label: 'Failed runs', measureId: 'curate-failed-run-share', good: 'down', unit: 'pct', nograde: true },
    { label: 'Run time, median', measureId: 'curate-duration-and-manual-share', suffix: 'duration-median', good: 'down', unit: 'ms' },
    { label: 'USD per kept item', measureId: 'curate-usd-per-kept-item', good: 'down', unit: 'usd' },
    { label: 'Kept share', measureId: 'curate-accept-share', merge: 'mean', aggMode: 'mean-suffix', good: 'up', unit: 'pct' },
    { label: 'Accepted per run', measureId: 'curate-accepted-items-per-run', suffix: 'median.total', good: 'up', unit: 'n', nograde: true },
    { label: 'Curate notes invalidated', measureId: 'curate-written-invalidated-share', good: 'down', unit: 'pct' },
  ],
};


/** @type {ReadonlyArray<{ topic: string, label: string, measureId: string, suffix?: string, merge?: import('../../../entity/audit-combine.mjs').Agg, aggMode?: 'exact' | 'sum-suffix' | 'mean-suffix' | 'max-suffix' | 'violations' | 'reliable-violations' | 'guard-fires', good: 'up' | 'down' | 'flat', unit: 'n' | 'usd' | 'pct' | 'h' | 'm' | 'ms' | 'tok' }>} */
export const REPORT_CARD_MEASURES = [
  { topic: 'tasks', label: 'PRs merged', measureId: 'backlog-throughput-and-merge-time', suffix: 'merge', good: 'up', unit: 'n' },
  { topic: 'tasks', label: 'Handoff to merge', measureId: 'orchestrate-handoff-to-merge-hours-median', good: 'down', unit: 'h' },
  { topic: 'tasks', label: 'Right first time', measureId: 'review-first-pass-and-rounds', suffix: 'first-pass-approval', good: 'up', unit: 'pct' },
  { topic: 'tasks', label: 'Review rounds', measureId: 'review-first-pass-and-rounds', suffix: 'rounds-median', good: 'down', unit: 'n' },
  { topic: 'tasks', label: 'Fix PRs per merge', measureId: 'fix-prs-per-merged-pr', good: 'down', unit: 'n' },
  { topic: 'tasks', label: 'Owner turns per run', measureId: 'orchestrate-owner-turns-per-run', good: 'down', unit: 'n' },
  { topic: 'workers', label: 'Sessions per week', measureId: 'sessions-per-week', aggMode: 'sum-suffix', good: 'flat', unit: 'n' },
  { topic: 'workers', label: 'Silent exits', measureId: 'silent-exits-by-role', aggMode: 'sum-suffix', good: 'down', unit: 'n' },
  { topic: 'workers', label: 'Compactions per session', measureId: 'compactions-by-role', merge: 'mean', aggMode: 'mean-suffix', good: 'down', unit: 'n' },
  { topic: 'cost', label: 'Session cost', measureId: 'session-cost-usd-per-week', aggMode: 'sum-suffix', good: 'down', unit: 'usd' },
  { topic: 'cost', label: 'Cost per merged PR', measureId: 'cost-per-merged-pr', good: 'down', unit: 'usd' },
  { topic: 'cost', label: 'Cache hit share', measureId: 'session-cache-hit-share', aggMode: 'mean-suffix', good: 'up', unit: 'pct' },
  { topic: 'cost', label: 'First-run cost', measureId: 'orchestrate-usd-per-run', good: 'down', unit: 'usd' },
  { topic: 'rules', label: 'Role-invariant violations', measureId: 'role-invariants', aggMode: 'reliable-violations', good: 'down', unit: 'n' },
  { topic: 'rules', label: 'Guard blocks per session', measureId: 'guard-block-fires-per-session', aggMode: 'guard-fires', good: 'down', unit: 'n' },
  { topic: 'rules', label: 'Reviewer findings per PR', measureId: 'reviewer-findings-by-kind', aggMode: 'sum-suffix', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Tool errors per session', measureId: 'tool-errors-per-session', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Role-map misses', measureId: 'role-map-misses-per-week', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Adapter fix commit rate', measureId: 'adapter-fix-commit-rate', good: 'down', unit: 'pct' },
  { topic: 'reliability', label: 'Failing tests', measureId: 'failing-tests-per-week', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Flaky tests', measureId: 'flaky-tests-per-week', good: 'down', unit: 'n' },
  { topic: 'reliability', label: 'Real-process share', measureId: 'real-process-share-of-failing-tests', good: 'down', unit: 'pct' },
  { topic: 'reliability', label: 'Orphan processes', measureId: 'orphan-processes-per-run', good: 'down', unit: 'n' },
  { topic: 'bank', label: 'Session-start chars', measureId: 'session-start-chars', aggMode: 'max-suffix', good: 'down', unit: 'n' },
  { topic: 'bank', label: 'Orchestrate prompt bytes', measureId: 'orchestrate-prompt-bytes', good: 'down', unit: 'n' },
  { topic: 'bank', label: 'Knowledge reads', measureId: 'knowledge-read-count', aggMode: 'sum-suffix', good: 'up', unit: 'n' },
  { topic: 'bank', label: 'Bank search zero-hit', measureId: 'bank-search-zero-hit-share', aggMode: 'mean-suffix', good: 'down', unit: 'pct' },
  { topic: 'bank', label: 'Skill miss share', measureId: 'skill-miss-share', good: 'down', unit: 'pct' },
  { topic: 'bank', label: 'Notes created', measureId: 'knowledge-notes-created-per-week', aggMode: 'sum-suffix', good: 'up', unit: 'n' },
  { topic: 'curate', label: 'Curate success share', measureId: 'curate-success-share', good: 'up', unit: 'pct' },
  { topic: 'curate', label: 'Curate failed share', measureId: 'curate-failed-run-share', good: 'down', unit: 'pct' },
  { topic: 'curate', label: 'USD burned on failed runs', measureId: 'curate-usd-burned', good: 'down', unit: 'usd' },
  { topic: 'curate', label: 'Drafts accepted', measureId: 'curate-accept-share', merge: 'mean', aggMode: 'mean-suffix', good: 'up', unit: 'pct' },
  { topic: 'curate', label: 'Notes invalidated', measureId: 'curate-written-invalidated-share', good: 'down', unit: 'pct' },
];
