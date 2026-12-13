// Bank UI status and flag chip helpers. Used by: bin/feature/ui/core/kanban-lanes.mjs, bin/feature/ui/core/kanban.mjs, bin/feature/ui/views/files.mjs, bin/feature/ui/views/guards.mjs, bin/feature/ui/views/kanban/board.mjs, bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/drawer.mjs.
import { el } from './api.mjs';

/**
 * @typedef {{
 *   status?: string,
 *   state?: string,
 *   pr?: number,
 *   assignee?: string,
 *   waitsOn?: string,
 *   drift?: string,
 *   flags?: string[],
 * }} ChipItem
 */

/** @type {readonly string[]} */
export const KANBAN_STATES = ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done'];

/**
 * @param {string} txt
 * @param {string} [cls]
 * @returns {HTMLElement}
 */
export const chip = (txt, cls) => el('span', txt, 'chip ' + (cls || ''));

/**
 * @param {ChipItem} f
 * @returns {string}
 */
export const itemStateOf = (f) => (f.status && KANBAN_STATES.includes(f.status) ? f.status : 'triage');

/**
 * @param {ChipItem} f
 * @returns {HTMLElement[]}
 */
export const flagChips = (f) => (f.flags || []).map((x) => chip(x, x.startsWith('gh as of') ? 'chip-gh-stale' : 'chip-' + x.split(':')[0]));

/**
 * @param {ChipItem} f
 * @returns {HTMLElement[]}
 */
export const stateChips = (f) => {
  const st = f.status || (f.state === 'done' ? 'done' : 'open');
  const chips = [chip(st + (typeof f.pr === 'number' && st !== 'done' ? ' PR ' + f.pr : ''), 'chip-' + st)];
  if (f.assignee) chips.push(chip('@' + f.assignee, 'chip-assignee'));
  if (f.waitsOn) chips.push(chip('waits-on: ' + f.waitsOn, 'chip-waits-on'));
  if (f.drift) chips.push(chip('drift: ' + f.drift, 'chip-drift'));
  for (const x of f.flags || []) chips.push(chip(x, x.startsWith('gh as of') ? 'chip-gh-stale' : 'chip-' + x.split(':')[0]));
  return chips;
};
