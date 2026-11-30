// Measure curate-decline-reasons-by-layer: weekly declines and skip reasons.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { latestPer, share } from '../measure-kit.mjs';

const DRAFT_LAYERS = ['rule', 'skill'];
const NO_REASON_RE = /^(?:\(no reason recorded\)|no reason given|unknown)?$/i;

/** @param {{ kind?: string, skip?: string, reason?: string, date?: string, layer?: string }} d */
const reasonKey = d => {
  if (d.kind === 'skip') return d.skip || 'skip';
  const r = String(d.reason ?? '').trim();
  return NO_REASON_RE.test(r) ? 'declined-no-reason' : 'declined-with-reason';
};

/** @param {{ 'curate-run': any[] }} rows @param {{ period: string, forever?: { decisions?: any[] } }} ctx */
function compute(rows, { period, forever }) {
  const out = [];
  const have = /** @type {{ appliedByKind: Record<string, number>, declinedByKind: Record<string, number>, vetoedByKind: Record<string, number>, skippedByKind: Record<string, number> }[]} */ (
    latestPer(rows['curate-run'], 'run').filter((/** @type {any} */ r) => r.appliedByKind && r.declinedByKind && r.vetoedByKind && r.skippedByKind)
  );
  for (const l of DRAFT_LAYERS) {
    const applied = have.reduce((s, r) => s + r.appliedByKind[l], 0);
    const declined = have.reduce((s, r) => s + r.declinedByKind[l] + r.vetoedByKind[l], 0);
    const skipped = have.reduce((s, r) => s + r.skippedByKind[l], 0);
    const total = applied + declined + skipped;
    if (total > 0) out.push({ suffix: `declined-share.${l}`, value: share(declined + skipped, total), n: total, unit: 'share' });
  }
  const decs = (forever?.decisions ?? []).filter(d => typeof d?.date === 'string' && isoWeek(new Date(`${d.date}T12:00:00Z`)) === period);
  const byLayer = /** @type {Map<string, Map<string, number>>} */ (new Map());
  for (const d of decs) {
    const layer = d.layer || 'unknown';
    const rk = reasonKey(d);
    const map = byLayer.get(layer) ?? /** @type {Map<string, number>} */ (new Map());
    map.set(rk, (map.get(rk) ?? 0) + 1);
    byLayer.set(layer, map);
  }
  for (const [layer, counts] of [...byLayer].sort((a, b) => a[0].localeCompare(b[0]))) {
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    for (const [rk, c] of [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
      out.push({ suffix: `reason.${layer}.${rk}`, value: c, n: total, unit: 'decisions' });
    }
  }
  return out;
}

/** @param {string} name @param {number[]} a @param {number[]} d @param {number[]} v @param {number[]} sk */
const run = (name, a, d, v, sk) => ({
  v: 3, kind: 'curate-run', week: '2026-W47', at: '2026-11-18T00:00:00.000Z', run: name, state: 'reviewed', source: 'dir',
  appliedByKind: { rule: a[0], skill: a[1], note: 0 },
  declinedByKind: { rule: d[0], skill: d[1] },
  vetoedByKind: { rule: v[0], skill: v[1] },
  skippedByKind: { rule: sk[0], skill: sk[1] },
});

export default {
  id: 'curate-decline-reasons-by-layer',
  row: 'curate / Good drafts',
  inputs: {
    kinds: { 'curate-run': ['run', 'appliedByKind', 'declinedByKind', 'vetoedByKind', 'skippedByKind'] },
    forever: ['decisions'],
  },
  window: 'week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: { 'curate-run': [run('r1', [2, 1], [1, 0], [0, 0], [1, 1])] },
    forever: {
      decisions: [
        { layer: 'rule', kind: 'skip', skip: 'not-rule', reason: 'not a rule', date: '2026-11-18' },
        { layer: 'rule', kind: 'new', reason: 'too specific', date: '2026-11-18' },
        { layer: 'note', kind: 'skip', skip: 'thin', reason: 'thin', date: '2026-11-18' },
        { layer: 'note', kind: 'skip', skip: 'thin', reason: 'thin', date: '2026-11-01' },
      ],
    },
    expected: [
      { id: 'curate-decline-reasons-by-layer.declined-share.rule', period: '2026-W47', value: 0.5, n: 4, unit: 'share', missing: [] },
      { id: 'curate-decline-reasons-by-layer.declined-share.skill', period: '2026-W47', value: 0.5, n: 2, unit: 'share', missing: [] },
      { id: 'curate-decline-reasons-by-layer.reason.note.thin', period: '2026-W47', value: 1, n: 1, unit: 'decisions', missing: [] },
      { id: 'curate-decline-reasons-by-layer.reason.rule.declined-with-reason', period: '2026-W47', value: 1, n: 2, unit: 'decisions', missing: [] },
      { id: 'curate-decline-reasons-by-layer.reason.rule.not-rule', period: '2026-W47', value: 1, n: 2, unit: 'decisions', missing: [] },
    ],
  }],
};
