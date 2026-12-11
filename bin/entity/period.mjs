// Audit periods: parse, compare and step UTC day, ISO week and month keys. Used by: audit and UI.
export const DAY_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
export const ISO_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
export const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const DAY_MS = 864e5;
const MAX_RANGE = 520;
/** @param {number} ms */
const isoDow = ms => new Date(ms).getUTCDay() || 7;

/** @param {unknown} p @returns {'day' | 'week' | 'month' | null} */
function shapeOf(p) {
  if (typeof p !== 'string') return null;
  if (DAY_RE.test(p)) return 'day';
  if (ISO_WEEK_RE.test(p)) return 'week';
  if (MONTH_RE.test(p)) return 'month';
  return null;
}

/** @param {unknown} p */
export const periodKind = p => (periodBounds(p) ? shapeOf(p) : null);

/** @param {Date} [d] */
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - isoDow(t.getTime()));
  const y = t.getUTCFullYear(), w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / DAY_MS + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** @param {number} [now] */
export const lastEndedWeek = (now = Date.now()) => isoWeek(new Date(now - 7 * DAY_MS));
/** @param {number} ms */
export const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
/** @param {number} ms */
export const monthOf = ms => new Date(ms).toISOString().slice(0, 7);

/** @param {unknown} p */
export function periodBounds(p) {
  const kind = shapeOf(p);
  if (typeof p !== 'string' || !kind) return null;
  if (kind === 'week') {
    const [y, w] = p.split('-W').map(Number);
    const jan4 = Date.UTC(y, 0, 4);
    const startMs = jan4 - (isoDow(jan4) - 1) * DAY_MS + (w - 1) * 7 * DAY_MS;
    return isoWeek(new Date(startMs)) === p ? { startMs, endMs: startMs + 7 * DAY_MS } : null;
  }
  if (kind === 'day' || kind === 'month') {
    const startMs = Date.parse(`${p}${kind === 'month' ? '-01' : ''}T00:00:00.000Z`);
    if (!Number.isFinite(startMs) || (kind === 'day' ? dayOf(startMs) : monthOf(startMs)) !== p) return null;
    const d = new Date(startMs);
    const endMs = kind === 'day' ? startMs + DAY_MS : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    return { startMs, endMs };
  }
  return null;
}

/** @param {unknown} p */
export const periodStartMs = p => periodBounds(p)?.startMs ?? NaN;

/** @param {string} p @param {number} n */
export function shiftPeriod(p, n) {
  const bounds = periodBounds(p), kind = periodKind(p);
  if (!bounds || !Number.isInteger(n)) return null;
  if (kind === 'day') return dayOf(bounds.startMs + n * DAY_MS);
  if (kind === 'week') return isoWeek(new Date(bounds.startMs + n * 7 * DAY_MS));
  const d = new Date(bounds.startMs);
  return monthOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

/** @param {string} from @param {string} to */
export function expandRange(from, to) {
  if (!periodBounds(from) || !periodBounds(to) || periodKind(from) !== periodKind(to) || comparePeriods(from, to) > 0) return [];
  const out = [];
  for (let p = /** @type {string | null} */ (from); p && out.length < MAX_RANGE && comparePeriods(p, to) <= 0; p = shiftPeriod(p, 1)) out.push(p);
  return out;
}

/** @param {string} day */
export function weekOfDay(day) {
  const b = periodKind(day) === 'day' && periodBounds(day);
  return b ? isoWeek(new Date(b.startMs)) : null;
}

/** @param {string} day */
export function monthOfDay(day) {
  const b = periodKind(day) === 'day' && periodBounds(day);
  return b ? monthOf(b.startMs) : null;
}

/** @param {string} week */
export function monthOfWeek(week) {
  const b = periodKind(week) === 'week' && periodBounds(week);
  return b ? monthOf(b.startMs + 3 * DAY_MS) : null;
}

/** @param {string} a @param {string} b */
export function comparePeriods(a, b) {
  const x = periodBounds(a), y = periodBounds(b);
  if (!x || !y) return x ? 1 : y ? -1 : a < b ? -1 : a > b ? 1 : 0;
  return x.endMs - y.endMs || x.startMs - y.startMs;
}

/** @param {string} id */
export function splitPeriodId(id) {
  const parts = id.split('.');
  for (let i = 1; i < parts.length; i++) {
    const kind = periodKind(parts[i]);
    if (kind && periodBounds(parts[i])) return { base: parts.slice(0, i).join('.'), period: parts[i], kind, rest: parts.slice(i + 1).join('.') };
  }
  return null;
}
