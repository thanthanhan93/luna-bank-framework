// Bank UI pure guard metadata and grouping helpers. Used by: bin/feature/ui/views/guards.mjs.

/**
 * @typedef {{
 *   id: string,
 *   scope: string,
 *   effect: string,
 *   runs: number,
 *   fires: number,
 *   errors: number,
 *   last: string,
 *   changed?: number,
 *   unchanged?: number,
 *   failed?: number,
 *   behaviour: string,
 *   fm?: Record<string, unknown>,
 *   event?: string[],
 *   body?: string,
 * }} GuardRow
 */

/**
 * @typedef {{
 *   moment: string | null,
 *   title: string,
 *   label: string,
 *   rows: GuardRow[],
 * }} GuardGroup
 */

/** @type {readonly string[]} */
export const MOMENTS = ['prompt-submit', 'before-tool', 'after-tool', 'pre-compact', 'subagent-start'];

/** @type {Record<string, string>} */
export const MOMENT_LABEL = {
  'before-tool': 'before a tool call runs',
  'after-tool': 'after a tool call finished',
  'prompt-submit': 'when the user sends a prompt',
  'pre-compact': 'before the context is compacted',
  'subagent-start': 'when a subagent starts',
};

/**
 * Group guard rows by known hook moment, putting guards with no known moment last.
 * @param {GuardRow[]} rows
 * @returns {GuardGroup[]}
 */
export function groupGuardsByMoment(rows) {
  /** @param {GuardRow} r */
  const known = (r) => (r.event ?? []).some((e) => MOMENTS.includes(e));
  /** @type {GuardGroup[]} */
  const groups = [];
  for (const m of [...MOMENTS, null]) {
    const here = m ? rows.filter((r) => (r.event ?? []).includes(m)) : rows.filter((r) => !known(r));
    if (!here.length) continue;
    groups.push({
      moment: m,
      title: m ?? 'other',
      label: m ? MOMENT_LABEL[m] : 'no known moment declared',
      rows: here,
    });
  }
  return groups;
}
