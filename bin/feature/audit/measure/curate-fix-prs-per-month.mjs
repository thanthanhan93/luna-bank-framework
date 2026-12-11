// Count merged curate fix PRs per day.
import { perDay } from '../measure-kit.mjs';

export default {
  id: 'curate-fix-prs-per-month', combine: 'sum', row: 'curate / Reliable',
  inputs: { kinds: {}, forever: ['prs'] }, window: { days: [0, 0] }, unit: 'count',
  /** @param {Record<string, unknown>} _rows @param {{ forever: { prs?: { mergedAt: string, title?: string, files?: { path: string }[] }[] } }} ctx */
  compute: (_rows, { forever }) => perDay((forever.prs ?? []).map(p => ({ date: p.mergedAt, k: /^fix(\(|:|!)/.test(p.title || '') && (p.files || []).some(f => f.path.startsWith('bin/feature/curate/')) ? 1 : 0 })), 'count'),
  cases: [{ now: 0, rows: {}, forever: { prs: [{ mergedAt: '2026-01-02', title: 'fix: curate', files: [{ path: 'bin/feature/curate/a.mjs' }] }, { mergedAt: '2026-01-02', title: 'feat: curate', files: [{ path: 'bin/feature/curate/a.mjs' }] }, { mergedAt: '2026-02-01', title: 'fix: other', files: [{ path: 'bin/other.mjs' }] }] }, expected: [{ id: 'curate-fix-prs-per-month.2026-01-02', period: 'days-0-0', value: 1, n: 2, unit: 'count', missing: [] }, { id: 'curate-fix-prs-per-month.2026-02-01', period: 'days-0-0', value: 0, n: 1, unit: 'count', missing: [] }] }],
};
