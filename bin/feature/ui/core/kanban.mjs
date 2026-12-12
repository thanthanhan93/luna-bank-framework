// Bank UI pure kanban helpers for board, card, sidebar, and drawer. Used by: bin/feature/ui/views/kanban/sidebar.mjs, bin/feature/ui/views/kanban/drawer.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/worker-box.mjs, bin/feature/ui/views/kanban/board.mjs.
import { formatAge } from './time.mjs';
import { KANBAN_STATES } from './chips.mjs';
import { itemIdOf } from './files.mjs';
import { parseComment } from './item.mjs';

/** @typedef {import('./files.mjs').UiFile} UiFile */
/** @typedef {import('./kanban-state.mjs').QuotaData} QuotaData */
/** @typedef {import('./kanban-state.mjs').QuotaSlot} QuotaSlot */
/** @typedef {import('./kanban-state.mjs').QuestionRow} QuestionRow */
/** @typedef {import('./kanban-state.mjs').KanbanState} KanbanState */
/** @typedef {import('./item.mjs').ParsedComment} ParsedComment */
/** @typedef {{ item: string, hdrText: string, qs: QuestionRow[], oldest: string }} QuestionItemGroup */
/** @typedef {{ kind: 'text' | 'code' | 'pr' | 'ref' | 'ctx', value: string }} ChipToken */
/** @typedef {{ date: string, items: ParsedComment[] }} CommentDayGroup */
/** @typedef {{ totalCount: number, latestOrder: ParsedComment | null, authors: string[], groups: CommentDayGroup[] }} DrawerCommentsView */
/** @typedef {{ id?: string | number, p?: string, parent?: string, finishedAt?: string, finishedDateOnly?: boolean }} DoneItemLike */
/**
 * @template {DoneItemLike} T
 * @typedef {{ key: string, parent: string, parentOpen: boolean, finishedAt: string, finishedDateOnly: boolean, items: T[] }} DoneGroup
 */

export const DONE_DAYS = 14;
export const QUOTA_CACHE_MS = 30000;
export const QUESTIONS_CACHE_MS = 30000;

export const WORKER_LIVE_STATES = new Set(['live', 'ready', 'running']);
export const WORKER_FAIL_STATES = new Set(['failed', 'stopped']);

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
 * @param {string | number | null | undefined} resetsAt
 * @param {number} [now]
 * @returns {string}
 */
export function formatQuotaReset(resetsAt, now = Date.now()) {
  if (!resetsAt || (typeof resetsAt === 'number' && resetsAt <= 0)) return '';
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

/**
 * @param {Pick<UiFile, 'doneDate' | 'mtime'>} f
 * @returns {boolean}
 */
export function isRecentDone(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f.doneDate || f.mtime || '');
  if (!m) return false;
  const n = new Date(Date.now());
  const todayMs = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) >= todayMs - DONE_DAYS * 86400000;
}

/**
 * @param {string | null | undefined} st
 * @returns {string}
 */
export const workerIcon = (st) => (st === 'succeeded' ? '\u2714' : WORKER_FAIL_STATES.has(st ?? '') ? '\u2716' : '\u25cf');

/**
 * @param {number} n
 * @returns {string}
 */
export function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * @param {string | null | undefined} iso
 * @returns {string}
 */
export function formatLocalHHMM(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * @param {{ finishedAt?: string, finishedDateOnly?: boolean } | null | undefined} item
 * @returns {{ short: string, mmdd: string }}
 */
export function formatDoneFinish(item) {
  const raw = String(item?.finishedAt || '');
  if (!raw) return { short: '', mmdd: '' };
  if (item?.finishedDateOnly || /^(\d{4})-(\d{2})-(\d{2})$/.test(raw)) {
    const mmdd = /^\d{4}-(\d{2}-\d{2})/.exec(raw)?.[1] || raw.slice(5, 10);
    return { short: mmdd, mmdd };
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { short: raw.slice(5, 10), mmdd: raw.slice(5, 10) };
  const mmdd = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return { short: `${mmdd} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`, mmdd };
}

/**
 * @param {{ finishedAt?: string, finishedDateOnly?: boolean } | null | undefined} item
 * @returns {number}
 */
export function finishSortMs(item) {
  if (!item?.finishedDateOnly && item?.finishedAt) {
    const ms = Date.parse(item.finishedAt);
    if (!Number.isNaN(ms)) return ms;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(item?.finishedAt || ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : 0;
}

/**
 * @template {DoneItemLike} T
 * @param {T[]} doneList
 * @param {Iterable<string>} [openIds]
 * @returns {DoneGroup<T>[]}
 */
export function groupDoneItems(doneList, openIds = []) {
  const openSet = openIds instanceof Set ? openIds : new Set(openIds);
  /** @param {DoneItemLike | null | undefined} it */
  const idOf = (it) => (it?.id != null ? String(it.id) : (it?.p ? itemIdOf({ p: it.p }) : ''));
  const sorted = [...doneList].sort((a, b) => finishSortMs(b) - finishSortMs(a) || idOf(a).localeCompare(idOf(b)));
  const doneById = new Map(sorted.map((it) => [idOf(it), it]));
  /** @type {DoneGroup<T>[]} */
  const groups = [];
  /** @type {Map<string, DoneGroup<T>>} */
  const byParent = new Map();

  for (const it of sorted) {
    const parent = it.parent || '';
    if (parent) {
      let g = byParent.get(parent);
      if (!g) {
        const parentOpen = openSet.has(parent);
        const finSrc = (!parentOpen && doneById.get(parent)) || it;
        g = {
          key: parent,
          parent,
          parentOpen,
          finishedAt: finSrc.finishedAt || '',
          finishedDateOnly: Boolean(finSrc.finishedDateOnly),
          items: [],
        };
        byParent.set(parent, g);
        groups.push(g);
      }
      g.items.push(it);
    } else {
      groups.push({
        key: idOf(it),
        parent: '',
        parentOpen: false,
        finishedAt: it.finishedAt || '',
        finishedDateOnly: Boolean(it.finishedDateOnly),
        items: [it],
      });
    }
  }

  return groups.sort((a, b) => finishSortMs(b) - finishSortMs(a) || a.key.localeCompare(b.key));
}

/**
 * @param {Array<Pick<UiFile, 'flags'>>} list
 * @returns {string}
 */
export function ghStaleAge(list) {
  let fallback = '';
  for (const f of list) {
    for (const fl of f.flags || []) {
      const m = /^gh as of (.+)$/.exec(String(fl));
      if (!m) continue;
      if (m[1] !== 'unknown') return m[1];
      fallback = 'unknown';
    }
  }
  return fallback;
}

/**
 * @param {{ state?: string }} r
 * @returns {{ text: string, cls: string }}
 */
export function workerRowResult(r) {
  if (r.state === 'succeeded') return { text: '\u2713 ok', cls: 'w-ok' };
  if (r.state === 'failed') return { text: '\u2717 failed', cls: 'w-fail' };
  if (r.state === 'stopped') return { text: '\u2717 stopped', cls: 'w-fail' };
  return { text: `\u25cf ${r.state || 'running'}`, cls: 'w-run' };
}

export const SIDEBAR_NARROW_WIDTH = 1600;

/**
 * @param {string} bank
 * @returns {string}
 */
export const kanbanStorageKey = (bank) => 'bank-ui-kanban:' + bank;

/**
 * @returns {KanbanState}
 */
export const defaultKanbanState = () => ({
  cols: {},
  hiddenCols: [],
  view: 'swimlane',
  swimBy: 'parent',
  collapsed: {},
  parent: '',
  tags: [],
  sidebarOpen: false,
  sidebarTab: 'questions',
});

/**
 * @param {KanbanState} state
 * @returns {string}
 */
export function serializeKanbanState(state) {
  return JSON.stringify(state);
}

/**
 * @param {string | null | undefined} raw
 * @returns {KanbanState}
 */
export function parseKanbanState(raw) {
  const state = defaultKanbanState();
  if (!raw) return state;
  /** @type {unknown} */
  let v;
  try {
    v = JSON.parse(raw);
  } catch (err) {
    console.error(err);
  }
  if (v && typeof v === 'object') {
    const obj = /** @type {Record<string, unknown>} */ (v);
    if (obj.cols && typeof obj.cols === 'object') {
      const cols = /** @type {Record<string, unknown>} */ (obj.cols);
      for (const st of KANBAN_STATES) {
        if (typeof cols[st] === 'boolean') state.cols[st] = /** @type {boolean} */ (cols[st]);
      }
    }
    if (Array.isArray(obj.hiddenCols)) {
      const hidden = KANBAN_STATES.filter((st) => /** @type {unknown[]} */ (obj.hiddenCols).includes(st));
      if (hidden.length < KANBAN_STATES.length) state.hiddenCols = hidden;
    }
    if (obj.view === 'columns' || obj.view === 'swimlane') state.view = obj.view;
    if (obj.swimBy === 'tag' || obj.swimBy === 'parent') state.swimBy = obj.swimBy;
    if (obj.collapsed && typeof obj.collapsed === 'object') {
      for (const [id, v] of Object.entries(/** @type {Record<string, unknown>} */ (obj.collapsed))) if (typeof v === 'boolean') state.collapsed[id] = v;
    }
    if (typeof obj.parent === 'string') state.parent = obj.parent;
    if (Array.isArray(obj.tags)) state.tags = obj.tags.filter((/** @type {unknown} */ t) => typeof t === 'string');
    if (typeof obj.sidebarOpen === 'boolean') state.sidebarOpen = obj.sidebarOpen;
    if (obj.sidebarTab === 'questions' || obj.sidebarTab === 'quota') state.sidebarTab = obj.sidebarTab;
  }
  return state;
}

/**
 * @param {boolean | undefined} sidebarOpen
 * @param {unknown} innerWidth
 * @returns {boolean}
 */
export function shouldNarrowSidebar(sidebarOpen, innerWidth) {
  return !!sidebarOpen && typeof innerWidth === 'number' && innerWidth < SIDEBAR_NARROW_WIDTH;
}

/**
 * @param {string} st
 * @param {number} count
 * @param {Record<string, boolean>} [cols]
 * @param {boolean} [sidebarNarrow]
 * @returns {boolean}
 */
export function isColRail(st, count, cols = {}, sidebarNarrow = false) {
  if (sidebarNarrow && (st === 'triage' || st === 'done')) return true;
  return Object.prototype.hasOwnProperty.call(cols, st)
    ? !!cols[st]
    : (st === 'triage' || st === 'done' || count === 0);
}
