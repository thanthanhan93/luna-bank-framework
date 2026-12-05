// Bank UI DOM and HTML-escaping helpers. Used by: bin/feature/ui/main.mjs, bin/feature/ui/core/chips.mjs, bin/feature/ui/core/markdown.mjs, bin/feature/ui/views/dashboard.mjs, bin/feature/ui/views/files.mjs, bin/feature/ui/views/guards.mjs, bin/feature/ui/views/kanban/board.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/drawer.mjs, bin/feature/ui/views/kanban/sidebar.mjs, bin/feature/ui/views/kanban/worker-box.mjs, bin/feature/ui/views/trash.mjs.

/** @type {Record<string, string>} */
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * @param {string} tag
 * @param {string | null} [txt]
 * @param {string} [cls]
 * @returns {HTMLElement}
 */
export const el = (tag, txt, cls) => {
  const e = document.createElement(tag);
  if (txt != null) e.textContent = txt;
  if (cls) e.className = cls;
  return e;
};

/**
 * @param {string} s
 * @returns {string}
 */
export const esc = (s) => s.replace(/[&<>"']/g, (c) => ESC_MAP[c]);
