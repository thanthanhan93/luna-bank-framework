// Bank UI pure kanban helpers for sidebar and drawer. Used by: bin/feature/ui/views/kanban/sidebar.mjs, bin/feature/ui/views/kanban/drawer.mjs.
import { formatAge } from './time.mjs';
import { parseComment } from './item.mjs';

/** @typedef {import('./kanban-state.mjs').QuotaData} QuotaData */
/** @typedef {import('./kanban-state.mjs').QuotaSlot} QuotaSlot */
/** @typedef {import('./kanban-state.mjs').QuestionRow} QuestionRow */
/** @typedef {import('./item.mjs').ParsedComment} ParsedComment */
/** @typedef {{ item: string, hdrText: string, qs: QuestionRow[], oldest: string }} QuestionItemGroup */
/** @typedef {{ kind: 'text' | 'code' | 'pr' | 'ref' | 'ctx', value: string }} ChipToken */
/** @typedef {{ date: string, items: ParsedComment[] }} CommentDayGroup */
/** @typedef {{ totalCount: number, latestOrder: ParsedComment | null, authors: string[], groups: CommentDayGroup[] }} DrawerCommentsView */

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

/**
 * @param {string} text
 * @returns {ChipToken[]}
 */
export function tokenizeChipText(text) {
  const re = /`([^`]+)`|\b(PR\s*#?\d+)\b|\b(LBF-\d+)\b|\b(ctx_[a-z0-9]+)\b/g;
  /** @type {ChipToken[]} */
  const tokens = [];
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) tokens.push({ kind: 'text', value: text.slice(last, m.index) });
    if (m[1] !== undefined) tokens.push({ kind: 'code', value: m[1] });
    else if (m[2] !== undefined) tokens.push({ kind: 'pr', value: m[2] });
    else if (m[3] !== undefined) tokens.push({ kind: 'ref', value: m[3] });
    else if (m[4] !== undefined) tokens.push({ kind: 'ctx', value: m[4] });
    last = re.lastIndex;
  }
  if (last < text.length) tokens.push({ kind: 'text', value: text.slice(last) });
  return tokens;
}

/**
 * @param {string[]} comments
 * @param {string} [authorFilter]
 * @param {'newest' | 'oldest'} [commentOrder]
 * @returns {DrawerCommentsView}
 */
export function groupDrawerComments(comments, authorFilter = 'all', commentOrder = 'newest') {
  const parsedComments = comments.map((c, i) => parseComment(c, i));
  const orders = parsedComments.filter((c) => c.isOrder);
  const latestOrder = orders.length ? orders[orders.length - 1] : null;
  const authors = ['all', ...new Set(parsedComments.map((c) => c.role))];
  let filtered = parsedComments.filter((c) => authorFilter === 'all' || c.role === authorFilter);
  if (commentOrder === 'newest') filtered = [...filtered].reverse();
  /** @type {CommentDayGroup[]} */
  const groups = [];
  for (const c of filtered) {
    let g = groups.find((x) => x.date === c.date);
    if (!g) {
      g = { date: c.date, items: [] };
      groups.push(g);
    }
    g.items.push(c);
  }
  return { totalCount: parsedComments.length, latestOrder, authors, groups };
}
