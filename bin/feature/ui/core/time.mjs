// Bank UI pure time-formatting helpers. Used by: bin/feature/ui/core/dashboard.mjs, bin/feature/ui/core/kanban.mjs, bin/feature/ui/views/kanban/worker-box.mjs, bin/feature/ui/views/trash.mjs.

/**
 * @param {number} ms
 * @returns {string}
 */
export function formatAge(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h';
  return Math.floor(h / 24) + 'd';
}
