// Bank UI kanban shared mutable state. Used by: bin/feature/ui/main.mjs, bin/feature/ui/views/kanban/sidebar.mjs, bin/feature/ui/views/kanban/drawer.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/worker-box.mjs, bin/feature/ui/views/kanban/board.mjs.

/** @typedef {import('./item.mjs').ParsedItemMarkdown} ParsedItemMarkdown */
/**
 * @typedef {{ usedPercent?: number | null, resetsAt?: string | null }} QuotaSlot
 * @typedef {{ cli?: string, name?: string, error?: string, session?: QuotaSlot | null, weekly?: QuotaSlot | null }} QuotaRow
 * @typedef {{ rows?: QuotaRow[], errors?: Record<string, string | undefined> }} QuotaData
 * @typedef {{ data: QuotaData | null, error: string | null, fetchedAt: number, inFlight: Promise<void> | null }} QuotaState
 * @typedef {{
 *   cols: Record<string, boolean>,
 *   hiddenCols: string[],
 *   view: 'swimlane' | 'columns',
 *   swimBy: 'parent' | 'tag',
 *   collapsed: Record<string, boolean>,
 *   parent: string,
 *   tags: string[],
 *   sidebarOpen: boolean,
 *   sidebarTab: 'quota',
 * }} KanbanState
 */

/**
 * @type {{
 *   quotaState: QuotaState,
 *   drawerPath: string | null,
 *   drawerParsed: ParsedItemMarkdown | null,
 *   commentOrder: 'newest' | 'oldest',
 *   authorFilter: string,
 *   expandedTodos: Set<string>,
 *   openWorkerBoxes: Set<string>,
 *   pendingBlockedPrompt: { p: string } | null,
 *   kanbanState: KanbanState,
 *   kanbanBank: string | null,
 *   showAllDone: boolean,
 *   openDoneCells: Set<string>,
 *   lastSidebarNarrow: boolean,
 * }}
 */
export const kb = {
  quotaState: { data: null, error: null, fetchedAt: 0, inFlight: null },
  drawerPath: null,
  drawerParsed: null,
  commentOrder: 'newest',
  authorFilter: 'all',
  expandedTodos: new Set(),
  openWorkerBoxes: new Set(),
  pendingBlockedPrompt: null,
  kanbanState: { cols: {}, hiddenCols: [], view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: '', tags: [], sidebarOpen: false, sidebarTab: 'quota' },
  kanbanBank: null,
  showAllDone: false,
  openDoneCells: new Set(),
  lastSidebarNarrow: false,
};
