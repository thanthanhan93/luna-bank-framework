// Bank UI pure dashboard check and context helpers. Used by: bin/feature/ui/views/dashboard.mjs.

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
 *   startedMs: number,
 *   updatedMs: number,
 *   running: boolean,
 * }} LiveCostRow
 */

/** @param {Date} d */
const localDateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** @param {Date} d */
const shortDayLabel = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Aggregate live session cost rows for the Live Cost screen.
 *
 * @param {{ rows: LiveCostRow[], missing?: string[], now?: number }} data
 * @param {'today' | '7d'} win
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
  let runningCount = 0;
  let hasRunningUsd = false;
  let runningUsd = 0;
  let runningTokens = 0;
  let minRunningStart = Infinity;

  /** @type {Record<string, { usd: number, tokens: number, sessions: number }>} */
  const byCli = {
    claude: { usd: 0, tokens: 0, sessions: 0 },
    opencode: { usd: 0, tokens: 0, sessions: 0 },
    agy: { usd: 0, tokens: 0, sessions: 0 },
  };
  /** @type {Map<string, { item: string, role: string, clis: Set<string>, sessions: number, tokens: number, usd: number | null, running: boolean }>} */
  const byItemRole = new Map();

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
      runningCount += 1;
      if (r.usd != null) {
        runningUsd += r.usd;
        hasRunningUsd = true;
      }
      runningTokens += tok;
      if (r.startedMs > 0 && r.startedMs < minRunningStart) minRunningStart = r.startedMs;
    }
    const cliEntry = byCli[r.cli] || (byCli[r.cli] = { usd: 0, tokens: 0, sessions: 0 });
    cliEntry.sessions += 1;
    cliEntry.tokens += tok;
    cliEntry.usd += r.usd ?? 0;

    const item = r.item || 'unassigned';
    const role = r.role || 'unassigned';
    const irKey = `${item}\0${role}`;
    const ir = byItemRole.get(irKey) || { item, role, clis: new Set(), sessions: 0, tokens: 0, usd: null, running: false };
    ir.clis.add(r.cli);
    ir.sessions += 1;
    ir.tokens += tok;
    if (r.usd != null) ir.usd = (ir.usd ?? 0) + r.usd;
    if (r.running) ir.running = true;
    byItemRole.set(irKey, ir);
  }

  const activeHours = runningCount > 0 && minRunningStart < Infinity
    ? Math.max(1 / 60, (now - minRunningStart) / 3600000)
    : 0;
  const burnRateUsd = runningCount > 0 ? (hasRunningUsd ? (activeHours > 0 ? runningUsd / activeHours : 0) : null) : 0;
  const burnRateTok = activeHours > 0 ? runningTokens / activeHours : 0;

  /** @type {string[]} */
  const labels = [];
  /** @type {number[]} */
  const values = [];
  /** @type {boolean[]} */
  const run = [];

  if (win === '7d') {
    const base = new Date(now);
    base.setHours(0, 0, 0, 0);
    /** @type {Map<string, number>} */
    const dayMap = new Map();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(base.getTime() - i * 86400000);
      const k = localDateKey(d);
      dayMap.set(k, labels.length);
      labels.push(shortDayLabel(d));
      values.push(0);
      run.push(i === 0);
    }
    for (const r of rows) {
      const idx = dayMap.get(localDateKey(new Date(r.updatedMs || now)));
      if (idx == null) continue;
      values[idx] += unit === 'usd' ? (r.usd ?? 0) : (r.tokens?.total ?? 0);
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
      const d = new Date(r.updatedMs || now);
      if (localDateKey(d) !== todayKey) continue;
      const h = d.getHours();
      if (h >= 0 && h <= curHour) {
        values[h] += unit === 'usd' ? (r.usd ?? 0) : (r.tokens?.total ?? 0);
      }
    }
  }

  const itemRoleRows = [...byItemRole.values()].sort(
    (a, b) => Number(b.running) - Number(a.running) || (b.usd ?? -1) - (a.usd ?? -1) || b.tokens - a.tokens || a.item.localeCompare(b.item),
  );

  return {
    totalUsd: hasUsd ? knownUsd : null,
    totalTokens,
    totalIn,
    totalCacheRead,
    runningCount,
    sessionCount: rows.length,
    burnRate: unit === 'usd' ? burnRateUsd : burnRateTok,
    byCli,
    series: { labels, values, run },
    itemRoleRows,
  };
}
