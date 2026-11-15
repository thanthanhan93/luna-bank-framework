// Curate apply.json entity: the one reader of its two shapes, { applied, declined, vetoed } and the early array form [{ target, outcome: written|declined }].
const KIND_OF_DIR = { rules: 'rule', skills: 'skill', knowledge: 'note' };

// An entry's own kind (rule|skill|note) wins; the legacy form has none, so its target folder decides.
export const entryKind = e => (['rule', 'skill', 'note'].includes(e?.kind) ? e.kind : KIND_OF_DIR[String(e?.target ?? '').split('/')[0]] ?? null);

export function applyLists(a) {
  if (Array.isArray(a)) return { applied: a.filter(e => e?.outcome === 'written'), declined: a.filter(e => e?.outcome === 'declined'), vetoed: [] };
  return { applied: a?.applied || [], declined: a?.declined || [], vetoed: a?.vetoed || [] };
}
