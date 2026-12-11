// Bank UI pure swimlane model for the kanban board: group colours, progress, lanes by parent or tag. Used by: bin/feature/ui/views/kanban/board.mjs, bin/feature/ui/views/kanban/card.mjs.
import { KANBAN_STATES, itemStateOf } from './chips.mjs';
import { itemIdOf } from './files.mjs';
import { isRecentDone } from './kanban.mjs';

/** @typedef {import('./files.mjs').UiFile} UiFile */
/** @typedef {{ done: number, total: number }} Progress */
/**
 * @typedef {{
 *   id: string,
 *   kind: 'group' | 'no-parent' | 'no-parent-done' | 'tag' | 'no-tag',
 *   key: string,
 *   label: string,
 *   hue: number | null,
 *   items: UiFile[],
 *   counts: Record<string, number>,
 *   progress: Progress | null,
 *   parentDone: boolean,
 *   closed: boolean,
 * }} Lane
 */
/** @typedef {{ open: Lane[], closed: Lane[] }} LaneSet */

export const COLOR_HUES = /** @type {Record<string, number>} */ ({
  teal: 173, indigo: 239, amber: 38, rose: 346, sky: 199, lime: 84,
  violet: 262, orange: 24, cyan: 187, pink: 322, emerald: 152, purple: 292,
});

/**
 * @param {string | undefined} color
 * @returns {number | null}
 */
export const hueOfColor = (color) => (color && Object.hasOwn(COLOR_HUES, color) ? COLOR_HUES[color] : null);

/**
 * @param {string} tag
 * @returns {string}
 */
export const normalizeTag = (tag) => tag.trim().toLowerCase().replace(/\s+/g, '-');

/**
 * @param {string} id
 * @returns {string}
 */
export const shortId = (id) => id.split('-').slice(0, 2).join('-');

/**
 * @param {readonly UiFile[]} files all backlog items
 * @returns {{ groupOf: (f: UiFile) => string, hueOf: (f: UiFile) => number | null, hueOfGroup: (g: string) => number | null, progress: (g: string) => Progress, parentOf: (g: string) => UiFile | undefined, hasOpen: (g: string) => boolean, isParent: (f: UiFile) => boolean }}
 */
export function groupIndex(files) {
  /** @type {Map<string, UiFile[]>} */
  const kids = new Map();
  /** @type {Map<string, UiFile>} */
  const byId = new Map();
  for (const f of files) {
    byId.set(itemIdOf(f), f);
    if (f.parent) kids.set(f.parent, [...(kids.get(f.parent) ?? []), f]);
  }
  /** @param {UiFile} f */
  const groupOf = (f) => f.parent || (kids.has(itemIdOf(f)) ? itemIdOf(f) : '');
  /** @param {string} g */
  const parentOf = (g) => byId.get(g);
  /** @param {string} g */
  const hueOfGroup = (g) => {
    const own = hueOfColor(parentOf(g)?.color);
    return own ?? (kids.get(g) ?? []).map((k) => hueOfColor(k.color)).find((h) => h !== null) ?? null;
  };
  /** @param {string} g */
  const progress = (g) => {
    const list = kids.get(g) ?? [];
    return { done: list.filter((k) => itemStateOf(k) === 'done').length, total: list.length };
  };
  /** @param {string} g */
  const hasOpen = (g) => [...(kids.get(g) ?? []), ...(byId.has(g) ? [/** @type {UiFile} */ (byId.get(g))] : [])].some((f) => itemStateOf(f) !== 'done');
  return {
    groupOf,
    parentOf,
    hueOfGroup,
    progress,
    hasOpen,
    hueOf: (f) => hueOfGroup(groupOf(f)),
    isParent: (f) => kids.has(itemIdOf(f)),
  };
}

/**
 * @param {readonly UiFile[]} list
 * @returns {Record<string, number>}
 */
const countByState = (list) => Object.fromEntries(KANBAN_STATES.map((st) => [st, list.filter((f) => itemStateOf(f) === st).length]));

/**
 * @param {readonly UiFile[]} list
 * @param {boolean} showAllDone
 * @returns {UiFile[]}
 */
export const withinDoneWindow = (list, showAllDone) => list.filter((f) => showAllDone || itemStateOf(f) !== 'done' || isRecentDone(f));

/**
 * @param {string} id
 * @param {Lane['kind']} kind
 * @param {string} key
 * @param {string} label
 * @param {UiFile[]} items
 * @param {Partial<Lane>} [more]
 * @returns {Lane}
 */
const lane = (id, kind, key, label, items, more = {}) => ({ id, kind, key, label, hue: null, items, counts: countByState(items), progress: null, parentDone: false, closed: false, ...more });

/**
 * One lane per group with open work (open parents, then done parents with an open child, then no parent); groups with nothing open go to `closed`.
 * @param {readonly UiFile[]} list items to show, already filtered and done-windowed
 * @param {ReturnType<typeof groupIndex>} idx
 * @returns {LaneSet}
 */
export function parentLanes(list, idx) {
  /** @type {Map<string, UiFile[]>} */
  const byGroup = new Map();
  for (const f of list) {
    const g = idx.groupOf(f);
    if (g) byGroup.set(g, [...(byGroup.get(g) ?? []), f]);
  }
  /** @param {string} g @param {boolean} closed */
  const groupLane = (g, closed) => {
    const p = idx.parentOf(g);
    return lane(`parent:${g}`, 'group', g, `${p?.key || shortId(g)} · ${p?.title || g}`, byGroup.get(g) ?? [], {
      hue: idx.hueOfGroup(g),
      progress: idx.progress(g),
      parentDone: !!p && itemStateOf(p) === 'done',
      closed,
    });
  };
  const keys = [...byGroup.keys()].sort((a, b) => a.localeCompare(b));
  const open = keys.filter((g) => idx.hasOpen(g)).map((g) => groupLane(g, false)).sort((a, b) => Number(a.parentDone) - Number(b.parentDone) || a.key.localeCompare(b.key));
  const noParent = list.filter((f) => !idx.groupOf(f));
  const noParentOpen = noParent.filter((f) => itemStateOf(f) !== 'done');
  const noParentDone = noParent.filter((f) => itemStateOf(f) === 'done');
  if (noParentOpen.length) open.push(lane('parent:', 'no-parent', '', 'no parent', noParentOpen));
  const closed = keys.filter((g) => !idx.hasOpen(g)).map((g) => groupLane(g, true));
  if (noParentDone.length) closed.push(lane('parent:-done', 'no-parent-done', '', '✓ no parent · done', noParentDone, { closed: true }));
  return { open, closed };
}

/**
 * One lane per tag (an item sits in every tag lane it carries) plus a no-tag lane.
 * @param {readonly UiFile[]} list
 * @returns {LaneSet}
 */
export function tagLanes(list) {
  const tags = [...new Set(list.flatMap((f) => f.tags ?? []))].sort((a, b) => a.localeCompare(b));
  const open = tags.map((t) => lane(`tag:${t}`, 'tag', t, `#${t}`, list.filter((f) => f.tags?.includes(t))));
  const untagged = list.filter((f) => !f.tags?.length);
  if (untagged.length) open.push(lane('tag:', 'no-tag', '', 'no tag', untagged));
  return { open, closed: [] };
}

/**
 * @param {Lane} l
 * @param {Record<string, boolean>} collapsed saved overrides by lane id; closed lanes default to collapsed
 * @returns {boolean}
 */
export const isLaneCollapsed = (l, collapsed) => (Object.hasOwn(collapsed, l.id) ? collapsed[l.id] : l.closed);

/**
 * @param {readonly UiFile[]} list
 * @param {{ parent: string, tags: readonly string[] }} filter
 * @param {ReturnType<typeof groupIndex>} idx
 * @returns {UiFile[]}
 */
export const filterBoard = (list, filter, idx) => list.filter((f) => (!filter.parent || idx.groupOf(f) === filter.parent) && (!filter.tags.length || (f.tags ?? []).some((t) => filter.tags.includes(t))));

/**
 * Parents with open work: the colour chips of the toolbar.
 * @param {readonly UiFile[]} files
 * @param {ReturnType<typeof groupIndex>} idx
 * @returns {{ group: string, label: string, hue: number | null }[]}
 */
export function parentChips(files, idx) {
  const groups = [...new Set(files.map((f) => idx.groupOf(f)).filter(Boolean))].filter((g) => idx.hasOpen(g)).sort((a, b) => a.localeCompare(b));
  return groups.map((g) => ({ group: g, label: idx.parentOf(g)?.key || shortId(g), hue: idx.hueOfGroup(g) }));
}

/**
 * @param {readonly UiFile[]} files
 * @returns {string[]}
 */
export const allTags = (files) => [...new Set(files.flatMap((f) => f.tags ?? []))].sort((a, b) => a.localeCompare(b));
