// Measure guard-pass-fail-and-top-5: guard pass/fail share and top 5.
import { share } from '../measure-kit.mjs';

/** @param {{ guard: { guard: string, kinds?: { fire?: number }, results?: { changed?: number, unchanged?: number, failed?: number } }[] }} rows */
function compute(rows) {
  const gs = rows.guard;
  if (!gs.length) return [];
  let pass = 0, fail = 0;
  const byGuard = /** @type {Map<string, { guard: string, fires: number, failed: number }>} */ (new Map());
  for (const r of gs) {
    const p = (r.results?.changed ?? 0) + (r.results?.unchanged ?? 0);
    const f = r.results?.failed ?? 0;
    const fires = r.kinds?.fire ?? 0;
    pass += p;
    fail += f;
    const cur = byGuard.get(r.guard) ?? { guard: r.guard, fires: 0, failed: 0 };
    cur.fires += fires;
    cur.failed += f;
    byGuard.set(r.guard, cur);
  }
  const totalResults = pass + fail;
  const missing = totalResults ? [] : ['guard-results'];
  /** @type {Array<{ suffix: string, value: number | null, n: number, num?: number, den?: number, unit: string, missing?: string[] }>} */
  const out = [
    { suffix: 'pass-share', value: share(pass, totalResults), n: totalResults, num: pass, den: totalResults, unit: 'share', missing },
    { suffix: 'fail-share', value: share(fail, totalResults), n: totalResults, num: fail, den: totalResults, unit: 'share', missing },
  ];
  const top = [...byGuard.values()]
    .filter(g => g.fires > 0 || g.failed > 0)
    .sort((a, b) => b.fires - a.fires || b.failed - a.failed || a.guard.localeCompare(b.guard))
    .slice(0, 5);
  for (const g of top) {
    out.push({ suffix: `top.${g.guard}`, value: g.fires, n: g.fires + g.failed, unit: 'fires' });
    if (g.failed > 0) out.push({ suffix: `fail.${g.guard}`, value: g.failed, n: g.fires + g.failed, unit: 'fails' });
  }
  return out;
}

/** @param {string} guard @param {number} fire @param {number} changed @param {number} unchanged @param {number} failed */
const row = (guard, fire, changed, unchanged, failed) => ({
  v: 2, kind: 'guard', week: '2026-W47', at: '2026-11-23T00:00:00.000Z',
  platform: 'claude-code', project: 'p', guard,
  kinds: { run: 10, fire, error: 0, dispatcher: 0 },
  results: { changed, unchanged, failed },
  effects: { block: 0, inject: fire },
});

export default {
  id: 'guard-pass-fail-and-top-5',
  combine: /** @param {string} s */ s => (s === 'pass-share' || s === 'fail-share' ? 'ratio' : 'recompute'),
  row: 'bank-memory / Followed',
  inputs: { kinds: { guard: ['guard', 'kinds.fire', 'results.changed', 'results.unchanged', 'results.failed'] } },
  window: 'day-or-week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {
      guard: [
        row('pull-main', 10, 6, 2, 2),
        row('tool-cap', 4, 0, 0, 0),
        row('quiet', 0, 0, 0, 0),
      ],
    },
    expected: [
      { id: 'guard-pass-fail-and-top-5.pass-share', period: '2026-W47', value: 0.8, n: 10, num: 8, den: 10, unit: 'share', missing: [] },
      { id: 'guard-pass-fail-and-top-5.fail-share', period: '2026-W47', value: 0.2, n: 10, num: 2, den: 10, unit: 'share', missing: [] },
      { id: 'guard-pass-fail-and-top-5.top.pull-main', period: '2026-W47', value: 10, n: 12, unit: 'fires', missing: [] },
      { id: 'guard-pass-fail-and-top-5.fail.pull-main', period: '2026-W47', value: 2, n: 12, unit: 'fails', missing: [] },
      { id: 'guard-pass-fail-and-top-5.top.tool-cap', period: '2026-W47', value: 4, n: 4, unit: 'fires', missing: [] },
    ],
  }],
};
