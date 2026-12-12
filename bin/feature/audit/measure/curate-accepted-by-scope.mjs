// Measure curate-accepted-by-scope (recompute at week and month: it reads the newest row per run, so day sums would count a run twice): per day, accepted items by kind (note, skill, rule) and scope (project, global), summed over the runs that ended that day; a running run is left out, as its row is stale once the run ends on another day.
import { latestPer } from '../measure-kit.mjs';

const KINDS = ['note', 'skill', 'rule'];
const SCOPES = ['project', 'global'];

/** @typedef {{ run: string, state: string, appliedByScope?: Record<string, Record<string, number>> | null }} RunRow */

/** @param {{ 'curate-run': RunRow[] }} rows */
function compute(rows) {
  const ended = latestPer(rows['curate-run'].filter(r => r.state !== 'running'), 'run');
  const have = /** @type {Array<{ appliedByScope: Record<string, Record<string, number>> }>} */ (ended.filter(r => r.appliedByScope));
  if (!ended.length) return [];
  const missing = have.length < ended.length ? ['run-artifacts'] : [];
  return KINDS.flatMap(k => SCOPES.map(s => ({ suffix: `${k}.${s}`, value: have.length ? have.reduce((a, r) => a + r.appliedByScope[k][s], 0) : null, n: have.length, unit: 'items', missing })));
}

/** @param {string} name @param {string} state @param {Record<string, Record<string, number>> | null} appliedByScope @param {string} [day] */
const run = (name, state, appliedByScope, day = '2026-11-20') => ({ v: 4, kind: 'curate-run', week: '2026-W47', day, at: '2026-11-25T00:00:00.000Z', run: name, state, source: 'dir', appliedByScope });
const scope = (/** @type {number[]} */ n, /** @type {number[]} */ s, /** @type {number[]} */ r) => ({ note: { project: n[0], global: n[1] }, skill: { project: s[0], global: s[1] }, rule: { project: r[0], global: r[1] } });

/** @param {string} id @param {string} period @param {number | null} value @param {number} n @param {string[]} [missing] */
const out = (id, period, value, n, missing = []) => ({ id: `curate-accepted-by-scope.${id}`, period, value, n, unit: 'items', missing });
const IDS = ['note.project', 'note.global', 'skill.project', 'skill.global', 'rule.project', 'rule.global'];

export default {
  id: 'curate-accepted-by-scope',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Good drafts',
  inputs: { kinds: { 'curate-run': ['run', 'state', 'appliedByScope'] } },
  window: 'day',
  unit: 'items',
  compute,
  cases: [{
    now: 0,
    rows: { 'curate-run': [
      run('r1', 'failed', scope([9, 9], [9, 9], [9, 9])), run('r1', 'ready', scope([1, 1], [1, 0], [0, 1])),
      run('r2', 'committed', scope([2, 0], [0, 3], [0, 0])), run('r3', 'running', scope([5, 5], [5, 5], [5, 5])),
      run('r4', 'ready', null, '2026-11-21'),
    ] },
    expected: [
      ...[3, 1, 1, 3, 0, 1].map((v, i) => out(IDS[i], '2026-11-20', v, 2)),
      ...IDS.map(id => out(id, '2026-11-21', null, 0, ['run-artifacts'])),
    ],
  }],
};
