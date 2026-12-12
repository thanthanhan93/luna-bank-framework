// Bank UI pure file-metadata helpers. Used by: bin/feature/ui/core/kanban-lanes.mjs, bin/feature/ui/core/kanban.mjs, bin/feature/ui/core/live-overview.mjs, bin/feature/ui/core/live-tasks.mjs, bin/feature/ui/core/live-workers.mjs, bin/feature/ui/main.mjs, bin/feature/ui/views/config.mjs, bin/feature/ui/views/files.mjs, bin/feature/ui/views/kanban/board.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/drawer.mjs.

/**
 * @typedef {{
 *   p: string,
 *   dir: string,
 *   summary?: string,
 *   created?: string,
 *   mtime?: string,
 *   lines?: number,
 *   tracked?: boolean,
 *   curated?: boolean,
 *   dead?: boolean,
 *   status?: string,
 *   state?: string,
 *   kind?: string,
 *   pr?: number,
 *   ci?: { state: string, pushAt?: string | null, greenAt?: string | null, at?: string },
 *   assignee?: string,
 *   waitsOn?: string,
 *   drift?: string,
 *   flags?: string[],
 *   refs?: string[],
 *   title?: string,
 *   key?: string,
 *   parent?: string,
 *   color?: string,
 *   tags?: string[],
 *   doneDate?: string,
 *   idleTier?: string,
 *   idle?: number,
 *   blockedReason?: string,
 *   todoTotal?: number,
 *   todoDone?: number,
 *   workers?: { leads?: unknown[] },
 *   finishedAt?: string,
 *   finishedDateOnly?: boolean,
 * }} UiFile
 */

/**
 * @param {Pick<UiFile, 'p'>} f
 * @returns {string}
 */
export const sc = (f) => f.p.split('/')[1];

/**
 * @param {Pick<UiFile, 'p'>} f
 * @returns {string}
 */
export const itemIdOf = (f) =>
  (f.p.split('/').pop() ?? '').replace(f.p.includes('/backlog/done/') ? /(?:-\d\d\d\d-\d\d-\d\d)?\.md$/ : /\.md$/, '');

/**
 * @param {Pick<UiFile, 'p' | 'state'>} f
 * @returns {boolean}
 */
export const isBacklogItem = (f) => /^work\/[^/]+\/backlog\//.test(f.p) && f.state !== undefined;

/**
 * @param {Pick<UiFile, 'status' | 'state' | 'drift'>} f
 * @returns {boolean}
 */
export const isOpenWork = (f) =>
  ['running', 'review', 'blocked', 'ready'].includes(f.status ?? '')
  || (!f.status && ['in review', 'in worktree', 'idle'].includes(f.state ?? ''))
  || !!f.drift;

/**
 * @param {Pick<UiFile, 'p'>} f
 * @param {boolean} [flat]
 * @returns {string}
 */
export function rowName(f, flat) {
  return f.p.split('/')[0] === 'skills'
    ? f.p.split('/').slice(flat ? 0 : 2).join('/').replace(/\/SKILL\.md$|\.md$/, '')
    : flat ? f.p.replace(/\.md$/, '') : (f.p.split('/').pop() ?? '').replace(/\.md$/, '');
}

/**
 * @param {string} p
 * @returns {string}
 */
export function workType(p) {
  const m = /^work\/[^/]+\/(log|backlog|docs)\//.exec(p);
  if (!m) return '';
  if (m[1] === 'log') return /-stub-[^/]*\.md$/.test(p) ? 'stub' : 'log';
  if (m[1] !== 'docs') return m[1];
  return /-(plan|draft|proposal|spec|report|design|eval|audit|decision)\.[^/]+$/.exec(p)?.[1] || 'doc';
}

/**
 * @param {string} t
 * @returns {string}
 */
export const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * @param {Pick<UiFile, 'p' | 'summary'>} f
 * @returns {string}
 */
export function sumOf(f) {
  if (!f.summary) return '';
  const base = (f.p.split('/').pop() ?? '').replace(/\.md$/, '');
  return slugify(f.summary) !== slugify(base) ? f.summary : '';
}

/** @type {Record<string, number>} */
const TOP_DIR_DEPTH = { work: 3, docs: 2 };

/**
 * @param {Pick<UiFile, 'p' | 'dir'>} f
 * @returns {string}
 */
export const topDir = (f) => {
  const [kind] = f.p.split('/');
  const n = TOP_DIR_DEPTH[kind];
  return n ? f.dir.split('/').slice(0, n).join('/') : f.dir;
};

/**
 * @param {string} p
 * @returns {string}
 */
export const refKindLabel = (p) => {
  const k = p.split('/')[0];
  if (k === 'work') return /^work\/[^/]+\/log\//.test(p) ? 'work logs' : 'work';
  return k;
};
