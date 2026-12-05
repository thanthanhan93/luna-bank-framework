// Bank UI pure trash-entry grouping and ordering helpers. Used by: bin/feature/ui/views/trash.mjs.

/** @typedef {{ id: string, p: string }} TrashEntry */

/** @type {Record<string, number>} */
const KIND_ORDER = { rules: 0, knowledge: 1, work: 2, docs: 3, skills: 4 };

/**
 * @param {TrashEntry[]} entries
 * @returns {Array<{ kind: string, items: TrashEntry[] }>}
 */
export function groupTrash(entries) {
  /** @type {Map<string, TrashEntry[]>} */
  const groups = new Map();
  for (const x of entries) {
    const kind = x.p.split('/')[0] || 'other';
    let list = groups.get(kind);
    if (!list) {
      list = [];
      groups.set(kind, list);
    }
    list.push(x);
  }
  const kinds = [...groups.keys()].sort((a, b) => (KIND_ORDER[a] ?? 99) - (KIND_ORDER[b] ?? 99) || a.localeCompare(b));
  return kinds.map((kind) => ({ kind, items: groups.get(kind) ?? [] }));
}
