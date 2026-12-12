// Measure curate-funnel (recompute at week and month: it reads the newest row per run, so day sums would count a run twice): per day and layer (knowledge, skill, rule), claims, drafts and accepted items summed over the runs that ended that day; a running run is left out, as its row is stale once the run ends on another day.
import { latestPer } from '../measure-kit.mjs';

/** @typedef {{ run: string, state: string, claimsFact?: number | null, claimsLesson?: number | null, draftedByKind?: Record<string, number> | null, appliedByScope?: Record<string, Record<string, number>> | null }} RunRow */
/** @typedef {{ claimsFact: number, claimsLesson: number, draftedByKind: Record<string, number>, appliedByScope: Record<string, Record<string, number>> }} FullRow */

/** @param {Record<string, number>} s */
const sumScope = s => s.project + s.global;

/** @param {{ 'curate-run': RunRow[] }} rows */
function compute(rows) {
  const ended = latestPer(rows['curate-run'].filter(r => r.state !== 'running'), 'run');
  if (!ended.length) return [];
  const have = /** @type {FullRow[]} */ (ended.filter(r => r.appliedByScope && r.draftedByKind && Number.isFinite(r.claimsFact) && Number.isFinite(r.claimsLesson)));
  const missing = have.length < ended.length ? ['run-artifacts'] : [];
  /** @param {string} suffix @param {(r: FullRow) => number} pick */
  const step = (suffix, pick) => ({ suffix, value: have.length ? have.reduce((s, r) => s + pick(r), 0) : null, n: have.length, unit: 'items', missing });
  return [
    step('knowledge.claims', r => r.claimsFact),
    step('knowledge.drafted', r => r.draftedByKind.note),
    step('knowledge.accepted', r => sumScope(r.appliedByScope.note)),
    step('skill.claims', r => r.claimsLesson),
    step('skill.drafted', r => r.draftedByKind.skill),
    step('skill.accepted', r => sumScope(r.appliedByScope.skill)),
    step('rule.claims', r => r.claimsLesson),
    step('rule.drafted', r => r.draftedByKind.rule),
    step('rule.accepted', r => sumScope(r.appliedByScope.rule)),
  ];
}

/** @param {string} name @param {string} state @param {Record<string, unknown>} [x] */
const run = (name, state, x = {}) => ({ v: 4, kind: 'curate-run', week: '2026-W47', day: '2026-11-20', at: '2026-11-25T00:00:00.000Z', run: name, state, source: 'dir', ...x });
/** @param {number[]} n @param {number[]} s @param {number[]} r */
const scope = (n, s, r) => ({ note: { project: n[0], global: n[1] }, skill: { project: s[0], global: s[1] }, rule: { project: r[0], global: r[1] } });
const FULL = { claimsFact: 4, claimsLesson: 3, draftedByKind: { note: 3, skill: 2, rule: 1 }, appliedByScope: scope([1, 1], [1, 0], [0, 1]) };
const MORE = { claimsFact: 1, claimsLesson: 1, draftedByKind: { note: 1, skill: 1, rule: 0 }, appliedByScope: scope([1, 0], [0, 0], [0, 0]) };
const LAST = { claimsFact: 2, claimsLesson: 2, draftedByKind: { note: 2, skill: 0, rule: 0 }, appliedByScope: scope([0, 0], [0, 0], [0, 0]) };
const IDS = ['knowledge.claims', 'knowledge.drafted', 'knowledge.accepted', 'skill.claims', 'skill.drafted', 'skill.accepted', 'rule.claims', 'rule.drafted', 'rule.accepted'];

/** @param {string} period @param {Array<number | null>} v @param {number} n @param {string[]} [missing] */
const all = (period, v, n, missing = []) => IDS.map((id, i) => ({ id: `curate-funnel.${id}`, period, value: v[i], n, unit: 'items', missing }));

export default {
  id: 'curate-funnel',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Good drafts',
  inputs: { kinds: { 'curate-run': ['run', 'state', 'claimsFact', 'claimsLesson', 'draftedByKind', 'appliedByScope'] } },
  window: 'day',
  unit: 'items',
  compute,
  cases: [{
    now: 0,
    rows: { 'curate-run': [
      run('r1', 'failed', MORE), run('r1', 'ready', FULL), run('r2', 'ready', MORE), run('r3', 'running', FULL), run('r4', 'ready', LAST),
      run('r5', 'ready', { day: '2026-11-21' }),
    ] },
    expected: [
      ...all('2026-11-20', [7, 6, 3, 6, 3, 1, 6, 1, 1], 3),
      ...all('2026-11-21', IDS.map(() => null), 0, ['run-artifacts']),
    ],
  }],
};
