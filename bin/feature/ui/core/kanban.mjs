// Bank UI pure kanban quota and question helpers. Used by: bin/feature/ui/views/kanban/sidebar.mjs.
import { formatAge } from './time.mjs';

/** @typedef {import('./kanban-state.mjs').QuotaData} QuotaData */
/** @typedef {import('./kanban-state.mjs').QuotaSlot} QuotaSlot */
/** @typedef {import('./kanban-state.mjs').QuestionRow} QuestionRow */
/** @typedef {{ item: string, hdrText: string, qs: QuestionRow[], oldest: string }} QuestionItemGroup */

export const QUOTA_CACHE_MS = 30000;
export const QUESTIONS_CACHE_MS = 30000;

/** @type {Record<string, string>} */
export const QUOTA_CLI_LABELS = { agy: 'agy', claude: 'Claude Code', codex: 'Codex' };

/** @type {readonly string[]} */
export const QUOTA_CLI_ORDER = ['agy', 'claude', 'codex'];

/**
 * @param {QuotaData | null | undefined} data
 * @returns {boolean}
 */
export function hasHighQuota(data) {
  if (!data || !Array.isArray(data.rows)) return false;
  /** @param {QuotaSlot | null | undefined} slot */
  const isHigh = (slot) => Boolean(slot && typeof slot.usedPercent === 'number' && Number.isFinite(slot.usedPercent) && Math.round(slot.usedPercent) >= 90);
  return data.rows.some((r) => !r.error && (isHigh(r.session) || isHigh(r.weekly)));
}

/**
 * @param {string | null | undefined} resetsAt
 * @param {number} [now]
 * @returns {string}
 */
export function formatQuotaReset(resetsAt, now = Date.now()) {
  if (!resetsAt) return '';
  const ms = new Date(resetsAt).getTime();
  if (!Number.isFinite(ms)) return '';
  const diff = ms - now;
  if (diff <= 0) return 'now';
  if (diff < 3600000) return `in ${Math.max(1, Math.round(diff / 60000))}m`;
  if (diff < 86400000) {
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return m ? `in ${h}h ${m}m` : `in ${h}h`;
  }
  const days = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  return h ? `in ${days}d ${h}h` : `in ${days}d`;
}

/**
 * @param {string | null | undefined} at
 * @param {number} [now]
 * @returns {string}
 */
export function questionAge(at, now = Date.now()) {
  if (!at) return '';
  const ms = new Date(at.replace(' ', 'T')).getTime();
  return Number.isFinite(ms) ? formatAge(now - ms) : at;
}

/**
 * @param {QuestionRow[]} list
 * @returns {QuestionItemGroup[]}
 */
export function buildQuestionItemGroups(list) {
  /** @type {Map<string, QuestionRow[]>} */
  const byItem = new Map();
  for (const q of list) {
    const k = q.item || '';
    let bucket = byItem.get(k);
    if (!bucket) {
      bucket = [];
      byItem.set(k, bucket);
    }
    bucket.push(q);
  }
  return [...byItem.entries()].map(([item, qs]) => {
    const sorted = qs.slice().sort((a, b) => a.at.localeCompare(b.at));
    const first = sorted[0];
    const hdrText = !item ? 'không gắn item' : (first.key ? `${first.key} · ${first.title}` : item);
    return { item, hdrText, qs: sorted, oldest: first.at };
  }).sort((a, b) => {
    const cmp = a.oldest.localeCompare(b.oldest);
    if (cmp !== 0) return cmp;
    if (!a.item) return 1;
    if (!b.item) return -1;
    return a.item.localeCompare(b.item);
  });
}
