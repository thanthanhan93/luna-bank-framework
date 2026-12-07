// Measure adapter-fix-commit-rate: weekly share of commits touching adapters/ that are fixes.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { share } from '../measure-kit.mjs';

const FIX_RE = /^fix(\(|:|!)/;

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const raw = forever?.repo?.adapterHistory;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const byWeek = /** @type {Map<string, { fix: number, total: number }>} */ (new Map());
  for (const line of raw.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const ms = Date.parse(line.slice(0, tab));
    if (!Number.isFinite(ms)) continue;
    const subj = line.slice(tab + 1);
    const w = isoWeek(new Date(ms));
    let g = byWeek.get(w);
    if (!g) byWeek.set(w, g = { fix: 0, total: 0 });
    g.total++;
    if (FIX_RE.test(subj)) g.fix++;
  }
  return [...byWeek]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([week, g]) => ({ period: week, value: share(g.fix, g.total), n: g.total, unit: 'share' }));
}

export default {
  id: 'adapter-fix-commit-rate',
  row: 'orchestrate / No bugs from the process',
  inputs: { kinds: {}, forever: ['repo'] },
  window: 'week',
  unit: 'share',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      repo: {
        adapterHistory: '2026-12-03T10:00:00Z\tfix(opencode): resolve handle\n2026-12-03T11:00:00Z\tfeat(opencode): add hook\n',
      },
    },
    expected: [
      { id: 'adapter-fix-commit-rate', period: '2026-W49', value: 0.5, n: 2, unit: 'share', missing: [] },
    ],
  }],
};
