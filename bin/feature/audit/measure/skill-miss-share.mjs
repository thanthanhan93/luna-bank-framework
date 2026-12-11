// Measure skill-miss-share: weekly skill miss share and never-loaded skills.
import { share } from '../measure-kit.mjs';

/** @typedef {{ scope: string, skill: string, loads: number, subLoads: number, sessions: number | null, misses: number | null }} SkillUseRow */

/** @param {{ 'skill-use': SkillUseRow[] }} rows */
function compute(rows) {
  const all = rows['skill-use'];
  if (!all.length) return [];
  const watched = all.filter(r => r.misses !== null);
  const misses = watched.reduce((s, r) => s + /** @type {number} */ (r.misses), 0);
  const sessions = watched.reduce((s, r) => s + (r.sessions ?? 0), 0);
  const neverLoaded = all
    .filter(r => r.loads === 0)
    .sort((a, b) => `${a.scope}/${a.skill}`.localeCompare(`${b.scope}/${b.skill}`));
  const out = [
    { value: watched.length ? share(misses, sessions) : null, n: sessions, unit: 'share', missing: watched.length ? [] : ['match-command'] },
    { suffix: 'never-loaded-share', value: share(neverLoaded.length, all.length), n: all.length, unit: 'share' },
    { suffix: 'never-loaded-count', value: neverLoaded.length, n: all.length, unit: 'skills' },
  ];
  for (const r of neverLoaded) out.push({ suffix: `never-loaded.${r.scope}/${r.skill}`, value: 0, n: 1, unit: 'loads' });
  for (const r of watched.filter(x => /** @type {number} */ (x.misses) > 0).sort((a, b) => /** @type {number} */ (b.misses) - /** @type {number} */ (a.misses) || `${a.scope}/${a.skill}`.localeCompare(`${b.scope}/${b.skill}`))) {
    out.push({ suffix: `miss.${r.scope}/${r.skill}`, value: r.misses, n: r.sessions ?? 0, unit: 'misses' });
  }
  return out;
}

/**
 * @param {string} scope
 * @param {string} skill
 * @param {number} loads
 * @param {number} subLoads
 * @param {number | null} sessions
 * @param {number | null} misses
 */
const row = (scope, skill, loads, subLoads, sessions, misses) => ({
  v: 1, kind: 'skill-use', week: '2026-W47', at: '2026-11-23T00:00:00.000Z',
  scope, skill, loads, subLoads, sessions, misses,
});

export default {
  id: 'skill-miss-share',
  combine: /** @param {string} s */ s => (s === 'never-loaded-count' || s.startsWith('miss.') ? 'recompute' : 'mean'),
  row: 'bank-memory / Used',
  inputs: { kinds: { 'skill-use': ['scope', 'skill', 'loads', 'sessions', 'misses'] } },
  window: 'week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {
      'skill-use': [
        row('global', 'used-watched', 5, 2, 4, 1),
        row('global', 'never-a', 0, 0, null, null),
        row('proj', 'used-plain', 2, 1, null, null),
      ],
    },
    expected: [
      { id: 'skill-miss-share', period: '2026-W47', value: 0.25, n: 4, unit: 'share', missing: [] },
      { id: 'skill-miss-share.never-loaded-share', period: '2026-W47', value: 1 / 3, n: 3, unit: 'share', missing: [] },
      { id: 'skill-miss-share.never-loaded-count', period: '2026-W47', value: 1, n: 3, unit: 'skills', missing: [] },
      { id: 'skill-miss-share.never-loaded.global/never-a', period: '2026-W47', value: 0, n: 1, unit: 'loads', missing: [] },
      { id: 'skill-miss-share.miss.global/used-watched', period: '2026-W47', value: 1, n: 4, unit: 'misses', missing: [] },
    ],
  }],
};
