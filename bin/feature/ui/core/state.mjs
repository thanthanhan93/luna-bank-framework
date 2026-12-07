// Bank UI shared mutable state and DOM/API helpers. Used by: bin/feature/ui/main.mjs, bin/feature/ui/views/dashboard.mjs, bin/feature/ui/views/files.mjs, bin/feature/ui/views/guards.mjs, bin/feature/ui/views/kanban/board.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/drawer.mjs, bin/feature/ui/views/kanban/sidebar.mjs, bin/feature/ui/views/trash.mjs.

/** @typedef {import('./files.mjs').UiFile} UiFile */
/**
 * @typedef {{
 *   bank?: string,
 *   curate?: string,
 *   dirty?: number,
 *   ahead?: number | null,
 *   stamp?: string,
 *   freshness?: import('./dashboard.mjs').FreshnessPayload,
 *   trashMaxAgeDays?: number,
 *   held?: Array<{ p: string, secret?: string }>,
 *   dirs?: string[],
 *   files: UiFile[],
 *   trash: Array<{ id: string, p: string }>,
 *   kinds: string[],
 * }} BankState
 */
/** @typedef {{ status?: string, hits: Array<{ path: string, via: string, cos?: number, bm25?: number }> }} SemHits */

/**
 * @type {{
 *   S: BankState,
 *   cur: string | null,
 *   raw: boolean,
 *   semHits: SemHits | null,
 *   fromTree: boolean,
 *   fromDash: boolean,
 *   fromKanban: boolean,
 *   opened: Set<string>,
 *   $: (id: string) => any,
 *   api: (path: string, method?: string) => Promise<Response>,
 *   qp: (s: string | number | boolean) => string,
 *   knownPaths: () => Set<string>,
 * }}
 */
export const ui = {
  S: { files: [], trash: [], kinds: [] },
  cur: null,
  raw: false,
  semHits: null,
  fromTree: false,
  fromDash: false,
  fromKanban: false,
  opened: new Set(['#open']),
  $: (id) => document.getElementById(id),
  api: (path, method = 'GET') => fetch(path, { method, headers: method === 'GET' ? {} : { 'x-bank': '1' } }),
  qp: (s) => encodeURIComponent(s),
  knownPaths: () => new Set(ui.S.files.map((f) => f.p)),
};
