// Pure shaper for /api/orca-errors payloads used by Live and Audit Reliability views. Used by: bin/feature/ui/views/live-reliability.mjs, bin/feature/ui/views/audit-reliability.mjs.

/** @typedef {'terminal_create' | 'agent_readiness' | 'process_exited' | 'terminal_missing' | 'abandoned' | 'other'} OrcaErrorClass */
/**
 * @typedef {{
 *   dispatch: string,
 *   project: string,
 *   item: string | null,
 *   cli: string,
 *   role: string,
 *   state: string,
 *   stage: string,
 *   class: OrcaErrorClass | string,
 *   error: string,
 *   ts: string,
 *   week: string,
 * }} OrcaErrorRow
 */
/** @typedef {{ rows?: OrcaErrorRow[], byClass?: Record<string, number>, total?: number }} OrcaErrorsPayload */
/** @typedef {'today' | '7d' | '2w' | '1m'} LiveWindow */

export const ORCA_ERROR_CLASSES = /** @type {const} */ ([
  'terminal_create',
  'agent_readiness',
  'process_exited',
  'terminal_missing',
  'abandoned',
  'other',
]);

/** @type {Record<string, string>} */
export const ORCA_CLASS_LABELS = {
  terminal_create: 'Terminal create',
  agent_readiness: 'Agent readiness',
  process_exited: 'Process exited',
  terminal_missing: 'Terminal missing',
  abandoned: 'Abandoned',
  other: 'Other',
};

/** @type {Record<string, string>} */
export const ORCA_CLASS_COLORS = Object.fromEntries(
  ORCA_ERROR_CLASSES.map((cls, i) => [cls, `var(--ek${i + 1})`]),
);

const DAY_MS = 86400000;
export const LIVE_WIN_DAYS = /** @type {Record<LiveWindow, number>} */ ({
  today: 1,
  '7d': 7,
  '2w': 14,
  '1m': 30,
});

/**
 * Compute UTC ISO week string (`YYYY-Www`) matching `bin/entity/audit-history.mjs`.
 *
 * @param {Date} [d]
 * @returns {string}
 */
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/**
 * Start timestamp (local midnight) for a Live dashboard window.
 *
 * @param {LiveWindow | string} win
 * @param {number} now
 * @returns {number}
 */
export function windowStartMs(win, now) {
  const days = LIVE_WIN_DAYS[/** @type {LiveWindow} */ (win)] ?? 1;
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  return base.getTime() - (days - 1) * DAY_MS;
}

/** @param {string} cls */
function normalizeClass(cls) {
  return ORCA_ERROR_CLASSES.includes(/** @type {OrcaErrorClass} */ (cls)) ? cls : 'other';
}

/**
 * Shape `/api/orca-errors` for Live Reliability: counts per class in the selected window and newest-first messages.
 *
 * @param {OrcaErrorsPayload | null | undefined} payload
 * @param {LiveWindow | string} [win]
 * @param {number} [now]
 */
export function shapeLiveOrcaErrors(payload, win = 'today', now = Date.now()) {
  /** @type {Record<string, number>} */
  const byClass = Object.fromEntries(ORCA_ERROR_CLASSES.map((c) => [c, 0]));
  const startMs = windowStartMs(win, now);
  const rows = Array.isArray(payload?.rows) ? payload.rows : [];
  /** @type {Array<{ ms: number, ts: string, cls: string, label: string, error: string, dispatch: string, project: string, item: string | null, cli: string, role: string, state: string, stage: string }>} */
  const messages = [];

  for (const r of rows) {
    const ms = Date.parse(r.ts);
    if (!Number.isFinite(ms) || ms < startMs) continue;
    const cls = normalizeClass(r.class);
    byClass[cls] = (byClass[cls] ?? 0) + 1;
    messages.push({
      ms,
      ts: r.ts,
      cls,
      label: ORCA_CLASS_LABELS[cls] || cls,
      error: r.error || r.stage || r.state || '–',
      dispatch: r.dispatch || '',
      project: r.project || '',
      item: r.item || null,
      cli: r.cli || '?',
      role: r.role || '?',
      state: r.state || '',
      stage: r.stage || '',
    });
  }

  messages.sort((a, b) => b.ms - a.ms);
  return { byClass, total: messages.length, messages };
}

/**
 * Shape `/api/orca-errors` for Audit Reliability: per period counts stacked by class, with running period flagged.
 *
 * @param {OrcaErrorsPayload | null | undefined} payload
 * @param {number} [now]
 * @param {{ per?: 'day' | 'week' | 'month' }} [opts]
 */
export function shapeAuditOrcaErrors(payload, now = Date.now(), opts = {}) {
  const per = opts.per || 'week';
  const rows = Array.isArray(payload?.rows) ? payload.rows : [];
  /** @type {Map<string, Record<string, number>>} */
  const byPeriod = new Map();

  for (const r of rows) {
    const ms = Date.parse(r.ts);
    const key = per === 'day'
      ? (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '')
      : per === 'month'
        ? (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 7) : '')
        : (typeof r.week === 'string' && r.week ? r.week : (Number.isFinite(ms) ? isoWeek(new Date(ms)) : ''));
    if (!key) continue;
    let bucket = byPeriod.get(key);
    if (!bucket) {
      bucket = Object.fromEntries(ORCA_ERROR_CLASSES.map((c) => [c, 0]));
      byPeriod.set(key, bucket);
    }
    const cls = normalizeClass(r.class);
    bucket[cls] = (bucket[cls] ?? 0) + 1;
  }

  const weeks = [...byPeriod.keys()].sort();
  const curPeriod = per === 'day'
    ? new Date(now).toISOString().slice(0, 10)
    : per === 'month'
      ? new Date(now).toISOString().slice(0, 7)
      : isoWeek(new Date(now));
  const run = weeks.map((w) => w === curPeriod);
  const series = ORCA_ERROR_CLASSES.map((cls) => ({
    cls,
    name: ORCA_CLASS_LABELS[cls] || cls,
    c: ORCA_CLASS_COLORS[cls] || 'var(--c-other)',
    v: weeks.map((w) => byPeriod.get(w)?.[cls] ?? 0),
  }));

  return { weeks, run, series };
}
