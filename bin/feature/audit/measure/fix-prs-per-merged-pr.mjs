// Measure fix PRs as a share of merged PRs per day.
import { perDay, share } from '../measure-kit.mjs';

export default {
  id: 'fix-prs-per-merged-pr', combine: 'mean', row: 'orchestrate / No bugs from the process',
  inputs: { kinds: {}, forever: ['prs'] }, window: { days: [0, 0] }, unit: 'ratio',
  /** @param {Record<string, unknown>} _rows @param {{ forever: { prs?: { mergedAt: string, title?: string }[] } }} ctx */
  compute: (_rows, { forever }) => perDay((forever.prs ?? []).map(p => ({ date: p.mergedAt, k: /^fix(\(|:|!)/.test(p.title || '') ? 1 : 0 })), 'ratio').map(r => ({ ...r, value: share(r.value, r.n) })),
  cases: [{ now: 0, rows: {}, forever: { prs: [{ mergedAt: '2026-01-01', title: 'fix: bug' }, { mergedAt: '2026-01-01', title: 'feat: new' }, { mergedAt: '2026-02-01', title: 'fix(core): bug' }] }, expected: [{ id: 'fix-prs-per-merged-pr.2026-01-01', period: 'days-0-0', value: 0.5, n: 2, unit: 'ratio', missing: [] }, { id: 'fix-prs-per-merged-pr.2026-02-01', period: 'days-0-0', value: 1, n: 1, unit: 'ratio', missing: [] }] }],
};
