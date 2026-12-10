// Local date formatting and local-hour bucketing helpers. Zero dependencies.
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** @param {number} n */
const z = n => String(n).padStart(2, '0');
export function today(d = new Date()) {
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
/** @param {Date} d */
export const day = d => `${z(d.getMonth() + 1)}-${z(d.getDate())}`;
/** @param {Date} d */
export const clock = d => `${z(d.getHours())}:${z(d.getMinutes())}`;
/** @param {number} ms */
export const ageText = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h${z(m % 60)}` : `${Math.floor(m / 1440)}d`; };

/** @param {string} d */
export const isSessionDir = d => DATE_RE.test(d.slice(0, 10)) && /^-[a-z0-9-]+$/.test(d.slice(10));

/**
 * Sum events into local-hour buckets, oldest first.
 *
 * @param {Array<[number, number, number]>} events `[ms, usd, tokens]`
 * @returns {Array<[number, number, number]>} `[hourStartMs, usd, tokens]`
 */
export function hourBuckets(events) {
  /** @type {Map<number, [number, number, number]>} */
  const byHour = new Map();
  for (const [ms, usd, tokens] of events) {
    const d = new Date(ms);
    d.setMinutes(0, 0, 0);
    const h = d.getTime();
    const b = byHour.get(h) || [h, 0, 0];
    b[1] += usd;
    b[2] += tokens;
    byHour.set(h, b);
  }
  return [...byHour.values()].sort((a, b) => a[0] - b[0]);
}
