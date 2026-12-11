// Measure curate-failed-run-share.
import { share } from '../measure-kit.mjs';

/** @param {{ 'curate-end': Record<string, any>[] }} rows */
function compute(rows) {
  const ends = rows['curate-end'], n = ends.length;
  if (!n) return [];
  const failed = ends.filter(e => e.state === 'failed');
  const out = /** @type {{ value: number | null, n: number, suffix?: string }[]} */ ([{ value: share(failed.length, n), n }]);
  for (const f of ['class', 'step']) {
    const c = /** @type {Map<string, number>} */ (new Map());
    for (const e of failed) c.set(e[f] || 'unknown', (c.get(e[f] || 'unknown') || 0) + 1);
    for (const [v, k] of [...c].sort()) out.push({ suffix: `${f}.${v}`, value: share(k, n), n });
  }
  return out;
}

/** @param {string} run @param {number} endedAt @param {string} state @param {Record<string, unknown>} [extra] */
const end = (run, endedAt, state, extra = {}) => ({ v: 1, kind: 'curate-end', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', run, endedAt, state, ...extra });
const ROWS = { 'curate-end': [
  end('r1', 1, 'failed', { step: 'extract', class: 'timeout' }),
  end('r2', 2, 'failed', { step: 'draft', class: 'content' }),
  end('r2', 3, 'ready'),
  end('r3', 4, 'failed', { step: 'extract', class: 'timeout' }),
  end('r4', 5, 'failed'),
] };
const U = 'share';

export default {
  id: 'curate-failed-run-share',
  combine: 'mean',
  row: 'curate / Reliable',
  inputs: { kinds: { 'curate-end': ['run', 'state', 'step', 'class', 'endedAt'] } },
  window: { last: 30, group: 'run', by: 'endedAt' },
  unit: U,
  compute,
  cases: [{ rows: ROWS, now: 0, expected: [
    { id: 'curate-failed-run-share', period: 'last-30', value: 0.75, n: 4, unit: U, missing: [] },
    { id: 'curate-failed-run-share.class.timeout', period: 'last-30', value: 0.5, n: 4, unit: U, missing: [] },
    { id: 'curate-failed-run-share.class.unknown', period: 'last-30', value: 0.25, n: 4, unit: U, missing: [] },
    { id: 'curate-failed-run-share.step.extract', period: 'last-30', value: 0.5, n: 4, unit: U, missing: [] },
    { id: 'curate-failed-run-share.step.unknown', period: 'last-30', value: 0.25, n: 4, unit: U, missing: [] },
  ] }],
};
