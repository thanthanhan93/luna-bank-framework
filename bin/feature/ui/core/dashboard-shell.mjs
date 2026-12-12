// Bank UI dashboard shell state, hash routing, and extensible screen registry. Used by: bin/feature/ui/main.mjs, bin/feature/ui/views/dashboard.mjs.

/** @typedef {'live' | 'audit'} DashLens */
/** @typedef {'today' | '7d' | '2w' | '1m'} LiveWindow */
/** @typedef {'day' | 'week' | 'month'} AuditPeriod */
/**
 * @typedef {{
 *   lens: DashLens,
 *   topic: string,
 *   win: LiveWindow,
 *   per: AuditPeriod,
 *   costUnit: 'usd' | 'tok',
 *   mixMode: 'share' | 'tok',
 * }} DashShellState
 */
/** @typedef {(ctx: { state: DashShellState, drawQueue: Array<{ id: string, draw?: (w: number) => string }> }) => { say: string, html: string }} ScreenRenderer */

/** @type {ReadonlyArray<readonly [string, string]>} */
export const TOPICS = [
  ['overview', 'Overview'],
  ['tasks', 'Tasks'],
  ['workers', 'Workers'],
  ['cost', 'Cost'],
  ['rules', 'Rules'],
  ['reliability', 'Reliability'],
  ['bank', 'Bank'],
  ['curate', 'Curate'],
];

/** @type {ReadonlyArray<readonly [LiveWindow, string]>} */
export const LIVE_WINDOWS = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['2w', '2 weeks'],
  ['1m', '1 month'],
];

/** @type {ReadonlyArray<readonly [AuditPeriod, string]>} */
export const AUDIT_PERIODS = [
  ['day', 'Daily'],
  ['week', 'Weekly'],
  ['month', 'Monthly'],
];

const TOPIC_SET = new Set(TOPICS.map(([k]) => k));

/** @returns {DashShellState} */
export function createShellState() {
  return { lens: 'live', topic: 'overview', win: 'today', per: 'week', costUnit: 'usd', mixMode: 'share' };
}

/**
 * @param {string} hash
 * @param {string} [fallbackTopic]
 * @returns {{ isDash: boolean, lens: DashLens, topic: string }}
 */
export function parseDashHash(hash, fallbackTopic = 'overview') {
  const clean = String(hash || '').replace(/^#/, '');
  const safeFallback = TOPIC_SET.has(fallbackTopic) ? fallbackTopic : 'overview';
  if (!clean || clean === 'dash') return { isDash: true, lens: 'live', topic: safeFallback };
  const parts = clean.split('/');
  if (parts[0] === 'live' || parts[0] === 'audit') {
    const topic = parts[1] && TOPIC_SET.has(parts[1]) ? parts[1] : (parts[1] ? 'overview' : safeFallback);
    return { isDash: true, lens: parts[0], topic };
  }
  return { isDash: false, lens: 'live', topic: safeFallback };
}

/**
 * @param {DashLens} lens
 * @param {string} topic
 * @returns {string}
 */
export function formatDashHash(lens, topic) {
  const t = TOPIC_SET.has(topic) ? topic : 'overview';
  return `${lens === 'audit' ? 'audit' : 'live'}/${t}`;
}

/** @param {LiveWindow} win */
export const windowLabel = (win) => ({ today: 'today', '7d': '7 days', '2w': '2 weeks', '1m': '1 month' })[win] || win;

/** @param {AuditPeriod} per */
export const periodLabel = (per) => ({ day: 'day', week: 'week', month: 'month' })[per] || per;

/** @param {DashShellState} s */
export const vsPreviousLabel = (s) => (s.lens === 'live' ? `previous ${windowLabel(s.win)}` : `previous ${periodLabel(s.per)}`);

/** @type {Map<string, ScreenRenderer>} */
const SCREENS = new Map();

/**
 * @param {DashLens} lens
 * @param {string} topic
 * @param {ScreenRenderer} fn
 */
export function registerScreen(lens, topic, fn) {
  SCREENS.set(`${lens}:${topic}`, fn);
}

/**
 * @param {DashLens} lens
 * @param {string} topic
 * @returns {ScreenRenderer | null}
 */
export function getScreen(lens, topic) {
  return SCREENS.get(`${lens}:${topic}`) || null;
}
