// Bank UI pure dashboard check, context, and freshness helpers. Used by: bin/feature/ui/views/dashboard.mjs, bin/feature/ui/main.mjs.
import { formatAge } from './time.mjs';
import { COST_ROLES } from './charts.mjs';
import { classifyRole } from './audit-shaping.mjs';

/**
 * @typedef {{
 *   glossary: number,
 *   protocol: number,
 *   globalRules: number,
 *   globalSkills: number,
 * }} SharedSizes
 * @typedef {{ rules: number, index: number, skills: number }} SwitchParts
 * @typedef {{
 *   scope: string,
 *   rules: number,
 *   index: number,
 *   lines: number,
 *   skills: number,
 *   parts: SwitchParts,
 *   session: number,
 * }} CheckSize
 * @typedef {{
 *   bad: string[],
 *   warn: string[],
 *   sizes: CheckSize[],
 *   shared: SharedSizes,
 *   scope: string,
 * }} CheckData
 * @typedef {{
 *   switchable: Array<keyof SwitchParts>,
 *   off: string[],
 *   subagent: { switchable: Array<'rules' | 'skills'>, off: string[] },
 *   shared: SharedSizes,
 * }} ContextData
 * @typedef {{
 *   key: string,
 *   label: string,
 *   group: 'always',
 *   src: keyof SharedSizes,
 *   css: string,
 * }} AlwaysPart
 * @typedef {{
 *   key: keyof SwitchParts,
 *   label: string,
 *   group: 'switch',
 *   css: string,
 * }} SwitchPart
 * @typedef {AlwaysPart | SwitchPart} DashPart
 */

/**
 * @param {number} n
 * @returns {string}
 */
export const fmt = (n) => n.toLocaleString('en-US');

export const CTX_LIMIT = 45000;

/** @type {Record<keyof SwitchParts, string>} */
export const CTX_SUB = {
  rules: 'project rules',
  index: 'knowledge note summaries',
  skills: 'project skill index',
};

/** @type {readonly DashPart[]} */
export const PARTS = [
  { key: 'protocol', label: 'protocol', group: 'always', src: 'protocol', css: '--part-protocol' },
  { key: 'glossary', label: 'glossary', group: 'always', src: 'glossary', css: '--part-glossary' },
  { key: 'globalRules', label: 'global rules', group: 'always', src: 'globalRules', css: '--part-global-rules' },
  { key: 'globalSkills', label: 'global skills', group: 'always', src: 'globalSkills', css: '--part-global-skills' },
  { key: 'rules', label: 'rules', group: 'switch', css: '--part-rules' },
  { key: 'index', label: 'index', group: 'switch', css: '--part-index' },
  { key: 'skills', label: 'skills', group: 'switch', css: '--part-skills' },
];

/**
 * @param {DashPart} p
 * @param {SharedSizes} sh
 * @param {CheckSize} z
 * @returns {number}
 */
export const partChars = (p, sh, z) => (p.group === 'always' ? sh[p.src] : z.parts[p.key]) ?? 0;

/**
 * @param {CheckData} c
 * @param {string} scope
 * @returns {CheckSize | undefined}
 */
export const scopeRow = (c, scope) => c.sizes.find((r) => r.scope === scope);

/**
 * @param {readonly DashPart[]} list
 * @param {SharedSizes} sh
 * @param {CheckSize} z
 * @returns {number}
 */
export const sumParts = (list, sh, z) => list.reduce((n, p) => n + partChars(p, sh, z), 0);

/**
 * @typedef {{
 *   session: string,
 *   cli: 'claude' | 'opencode' | 'agy',
 *   role: string,
 *   item: string,
 *   model: string,
 *   tokens: { in: number, out: number, cacheRead: number, cacheWrite: number, total: number },
 *   usd: number | null,
 *   buckets?: Array<[number, number, number]>,
 *   startedMs: number,
 *   updatedMs: number,
 *   running: boolean,
 *   parent?: string,
 * }} LiveCostRow
 */

/** @param {Date} d */
const localDateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** @param {Date} d */
const shortDayLabel = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const COST_WIN_DAYS = /** @type {Record<string, number>} */ ({ '7d': 7, '2w': 14, '1m': 30 });

/**
 * Local-hour spend of one row as `[hourStartMs, usd, tokens]`; a row without per-call buckets lands whole at its last update.
 *
 * @param {LiveCostRow} r
 * @param {number} now
 * @returns {Array<[number, number, number]>}
 */
const rowBuckets = (r, now) => r.buckets ?? [[r.updatedMs || now, r.usd ?? 0, r.tokens?.total ?? 0]];

/** @returns {Record<string, number>} */
const emptyCostByRole = () => Object.fromEntries(COST_ROLES.map((r) => [r, 0]));

/**
 * Aggregate live session cost rows for the Live Cost screen.
 *
 * @param {{ rows: LiveCostRow[], missing?: string[], now?: number }} data
 * @param {'today' | '7d' | '2w' | '1m'} win
 * @param {'usd' | 'tok'} unit
 */
export function aggregateLiveCost(data, win, unit) {
  const rows = data.rows || [];
  const now = data.now || Date.now();
  let knownUsd = 0;
  let hasUsd = false;
  let totalTokens = 0;
  let totalIn = 0;
  let totalCacheRead = 0;
  /** @type {Set<string>} */
  const runningSessions = new Set();
  let hasRunningUsd = false;
  let burnRateUsd = 0;
  let burnRateTok = 0;

  /** @type {Record<string, { usd: number, tokens: number, sessions: number }>} */
  const byCli = {
    claude: { usd: 0, tokens: 0, sessions: 0 },
    opencode: { usd: 0, tokens: 0, sessions: 0 },
    agy: { usd: 0, tokens: 0, sessions: 0 },
  };
  /** @type {Map<string, { item: string, role: string, clis: Set<string>, sessions: number, tokens: number, usd: number | null, running: boolean }>} */
  const byItemRole = new Map();
  /** @type {Map<string, { item: string, total: number, byRole: Record<string, number> }>} */
  const byTask = new Map();

  for (const r of rows) {
    const tok = r.tokens?.total ?? 0;
    totalTokens += tok;
    totalIn += r.tokens?.in ?? 0;
    totalCacheRead += r.tokens?.cacheRead ?? 0;
    if (r.usd != null) {
      knownUsd += r.usd;
      hasUsd = true;
    }
    if (r.running) {
      runningSessions.add(r.parent || r.session);
      const activeHours = Math.max(1 / 60, r.startedMs > 0 ? (now - r.startedMs) / 3600000 : 0);
      if (r.usd != null) {
        burnRateUsd += r.usd / activeHours;
        hasRunningUsd = true;
      }
      burnRateTok += tok / activeHours;
    }
    const cliEntry = byCli[r.cli] || (byCli[r.cli] = { usd: 0, tokens: 0, sessions: 0 });
    if (!r.parent) cliEntry.sessions += 1;
    cliEntry.tokens += tok;
    cliEntry.usd += r.usd ?? 0;

    const item = r.item || 'unassigned';
    const role = r.role || 'user';
    const irKey = `${item}\0${role}`;
    const ir = byItemRole.get(irKey) || { item, role, clis: new Set(), sessions: 0, tokens: 0, usd: null, running: false };
    ir.clis.add(r.cli);
    ir.sessions += 1;
    ir.tokens += tok;
    if (r.usd != null) ir.usd = (ir.usd ?? 0) + r.usd;
    if (r.running) ir.running = true;
    byItemRole.set(irKey, ir);

    const bucket = classifyRole(role, true);
    if (bucket !== null && bucket !== 'dispatcher') {
      const val = unit === 'usd' ? (r.usd ?? 0) : tok;
      const task = byTask.get(item) || {
        item,
        total: 0,
        byRole: emptyCostByRole(),
      };
      task.byRole[bucket] += val;
      task.total += val;
      byTask.set(item, task);
    }
  }

  const runningCount = runningSessions.size;
  const burnRateUsdOut = runningCount > 0 && !hasRunningUsd ? null : burnRateUsd;

  /** @type {string[]} */
  const labels = [];
  /** @type {number[]} */
  const values = [];
  /** @type {boolean[]} */
  const run = [];

  const seriesDays = COST_WIN_DAYS[win];
  if (seriesDays) {
    const base = new Date(now);
    base.setHours(0, 0, 0, 0);
    /** @type {Map<string, number>} */
    const dayMap = new Map();
    for (let i = seriesDays - 1; i >= 0; i--) {
      const d = new Date(base.getTime() - i * 86400000);
      const k = localDateKey(d);
      dayMap.set(k, labels.length);
      labels.push(shortDayLabel(d));
      values.push(0);
      run.push(i === 0);
    }
    for (const r of rows) {
      for (const [ms, usd, tokens] of rowBuckets(r, now)) {
        const idx = dayMap.get(localDateKey(new Date(ms)));
        if (idx == null) continue;
        values[idx] += unit === 'usd' ? usd : tokens;
      }
    }
  } else {
    const curHour = new Date(now).getHours();
    for (let h = 0; h <= curHour; h++) {
      labels.push(`${String(h).padStart(2, '0')}:00`);
      values.push(0);
      run.push(h === curHour);
    }
    const todayKey = localDateKey(new Date(now));
    for (const r of rows) {
      for (const [ms, usd, tokens] of rowBuckets(r, now)) {
        const d = new Date(ms);
        if (localDateKey(d) !== todayKey) continue;
        const h = d.getHours();
        if (h >= 0 && h <= curHour) values[h] += unit === 'usd' ? usd : tokens;
      }
    }
  }

  const itemRoleRows = [...byItemRole.values()].sort(
    (a, b) => Number(b.running) - Number(a.running) || (b.usd ?? -1) - (a.usd ?? -1) || b.tokens - a.tokens || a.item.localeCompare(b.item),
  );

  if (!byTask.has('unassigned')) {
    byTask.set('unassigned', {
      item: 'unassigned',
      total: 0,
      byRole: emptyCostByRole(),
    });
  }
  const costPerTask = [...byTask.values()]
    .filter((t) => t.item === 'unassigned' || t.total > 0)
    .sort((a, b) => (a.item === 'unassigned' ? 1 : 0) - (b.item === 'unassigned' ? 1 : 0) || b.total - a.total || a.item.localeCompare(b.item));

  return {
    totalUsd: hasUsd ? knownUsd : null,
    totalTokens,
    totalIn,
    totalCacheRead,
    runningCount,
    sessionCount: rows.filter((r) => !r.parent).length,
    burnRate: unit === 'usd' ? burnRateUsdOut : burnRateTok,
    byCli,
    series: { labels, values, run },
    itemRoleRows,
    costPerTask,
  };
}

/**
 * @typedef {{ lastAt: number | null, periodMs: number, running?: boolean }} FreshnessEntry
 * @typedef {{ snapshot: FreshnessEntry, curate: FreshnessEntry }} FreshnessPayload
 * @typedef {{ lastAt: number | null, ageMs: number | null, periodMs: number, running: boolean, stale: boolean, label: string }} FreshnessItemState
 * @typedef {{ snapshot: FreshnessItemState, curate: FreshnessItemState, staleKinds: Array<'snapshot' | 'curate'> }} FreshnessViewState
 */

/**
 * @param {FreshnessEntry | null | undefined} entry
 * @param {number} now
 * @returns {FreshnessItemState}
 */
function itemFreshness(entry, now) {
  const lastAt = typeof entry?.lastAt === 'number' && Number.isFinite(entry.lastAt) ? entry.lastAt : null;
  const periodMs = typeof entry?.periodMs === 'number' && entry.periodMs > 0 ? entry.periodMs : 86400000;
  const running = !!entry?.running;
  const ageMs = lastAt === null ? null : Math.max(0, now - lastAt);
  const stale = !running && (ageMs === null || ageMs > periodMs);
  const label = running ? 'running' : (ageMs === null ? 'never' : `${formatAge(ageMs)} ago`);
  return { lastAt, ageMs, periodMs, running, stale, label };
}

/**
 * @param {FreshnessPayload | null | undefined} freshness
 * @param {number} [now]
 * @returns {FreshnessViewState | null}
 */
export function freshnessState(freshness, now = Date.now()) {
  if (!freshness || typeof freshness !== 'object') return null;
  const snapshot = itemFreshness(freshness.snapshot, now);
  const curate = itemFreshness(freshness.curate, now);
  /** @type {Array<'snapshot' | 'curate'>} */
  const staleKinds = [];
  if (snapshot.stale) staleKinds.push('snapshot');
  if (curate.stale) staleKinds.push('curate');
  return { snapshot, curate, staleKinds };
}

/**
 * @param {FreshnessViewState | null} state
 * @returns {string}
 */
export function freshnessChipText(state) {
  if (!state) return 'snap — · curate —';
  const s = `${state.snapshot.stale ? '⚠ ' : ''}snap ${state.snapshot.label}`;
  const c = `${state.curate.stale ? '⚠ ' : ''}curate ${state.curate.label}`;
  return `${s} · ${c}`;
}

/**
 * @param {FreshnessViewState | null} state
 * @returns {Array<{ kind: 'snapshot' | 'curate', text: string, command: string }>}
 */
export function needsYouLines(state) {
  if (!state) return [];
  /** @type {Array<{ kind: 'snapshot' | 'curate', text: string, command: string }>} */
  const out = [];
  if (state.snapshot.stale) {
    const text = state.snapshot.ageMs === null
      ? 'Audit snapshot has never run'
      : `Audit snapshot is ${formatAge(state.snapshot.ageMs)} old (period ${formatAge(state.snapshot.periodMs)})`;
    out.push({ kind: 'snapshot', text, command: 'bank audit snapshot --due' });
  }
  if (state.curate.stale) {
    const text = state.curate.ageMs === null
      ? 'Background curate has never run'
      : `Background curate is ${formatAge(state.curate.ageMs)} old (period ${formatAge(state.curate.periodMs)})`;
    out.push({ kind: 'curate', text, command: 'bank curate-bg' });
  }
  return out;
}
