// Measure curate-accept-share.
import { share, latestPer } from '../measure-kit.mjs';

const LAYERS = ['rule', 'skill'];

/** @param {{ 'curate-run': { run: string, appliedByKind?: Record<string, number>, declinedByKind?: Record<string, number>, vetoedByKind?: Record<string, number>, skippedByKind?: Record<string, number> }[] }} rows */
function compute(rows) {
  const have = /** @type {{ appliedByKind: Record<string, number>, declinedByKind: Record<string, number>, vetoedByKind: Record<string, number>, skippedByKind: Record<string, number> }[]} */ (
    latestPer(rows['curate-run'], 'run').filter((/** @type {any} */ r) => r.declinedByKind && r.vetoedByKind && r.skippedByKind && r.appliedByKind)
  );
  return LAYERS.map(l => {
    const a = have.reduce((s, r) => s + r.appliedByKind[l], 0);
    const rest = have.reduce((s, r) => s + r.declinedByKind[l] + r.vetoedByKind[l] + r.skippedByKind[l], 0);
    return { suffix: l, value: share(a, a + rest), n: a + rest };
  });
}

/** @param {string} name @param {string} at @param {string} state @param {number[]} c @param {string} [week] */
const run = (name, at, state, c, week = '2026-W45') => ({ v: 3, kind: 'curate-run', week, at, run: name, state,
  appliedByKind: { rule: c[0], skill: c[1], note: 0 }, declinedByKind: { rule: c[2], skill: c[3] }, vetoedByKind: { rule: 0, skill: c[4] }, skippedByKind: { rule: c[5], skill: 0 } });
const ROWS = { 'curate-run': [
  run('r1', '2026-11-10T00:00:00.000Z', 'ready', [9, 9, 9, 9, 9, 9]),
  run('r1', '2026-11-10T01:00:00.000Z', 'reviewed', [1, 0, 1, 0, 1, 1]),
  run('r2', '2026-11-10T00:00:00.000Z', 'committed', [1, 1, 0, 0, 0, 0]),
  run('r3', '2026-11-17T00:00:00.000Z', 'committed', [1, 2, 0, 0, 0, 0], '2026-W46'),
] };
const U = 'share';

export default {
  id: 'curate-accept-share',
  combine: 'recompute',
  coarser: true,
  row: 'curate / Good drafts',
  inputs: { kinds: { 'curate-run': ['run', 'appliedByKind', 'declinedByKind', 'vetoedByKind', 'skippedByKind'] } },
  window: 'day',
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [
    { id: 'curate-accept-share.rule', period: '2026-11-10', value: 0.5, n: 4, unit: U, missing: [] },
    { id: 'curate-accept-share.skill', period: '2026-11-10', value: 0.5, n: 2, unit: U, missing: [] },
    { id: 'curate-accept-share.rule', period: '2026-11-17', value: 1, n: 1, unit: U, missing: [] },
    { id: 'curate-accept-share.skill', period: '2026-11-17', value: 1, n: 2, unit: U, missing: [] },
  ] }],
};
