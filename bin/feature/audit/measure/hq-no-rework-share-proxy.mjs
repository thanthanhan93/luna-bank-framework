// Estimate the share of PRs without subsequent fix overlap.
import { DAY_MS } from '../../../infra/config.mjs';
import { share } from '../measure-kit.mjs';

export default {
  id: 'hq-no-rework-share-proxy', combine: 'mean', row: 'orchestrate / High quality',
  inputs: { kinds: {}, forever: ['prs'] }, window: { days: [14, 44] }, unit: 'share',
  /** @param {Record<string, unknown>} _rows @param {{ forever: { prs?: { number: number, title?: string, mergedAt: string, files?: { path: string }[] }[] }, now: number }} ctx */
  compute: (_rows, { forever, now }) => {
    const all = (forever.prs ?? []).map(p => ({ ...p, t: Date.parse(p.mergedAt), code: (p.files || []).map(f => f.path).filter(x => !x.startsWith('docs/') && !x.includes('.test.')) }));
    const base = all.filter(p => p.t <= now - 14 * DAY_MS && p.t > now - 44 * DAY_MS);
    const fixes = all.filter(p => /^fix(\(|:|!)/.test(p.title || ''));
    const clean = base.filter(p => !fixes.some(f => f.number !== p.number && f.t > p.t && f.t - p.t <= 14 * DAY_MS && f.code.some(x => p.code.includes(x))));
    return [{ value: share(clean.length, base.length), n: base.length, missing: ['orchestrate-filter', 'acceptance'] }];
  },
  cases: [{ now: Date.parse('2026-11-16T00:00:00Z'), rows: {}, forever: { prs: [{ number: 1, title: 'feat: one', mergedAt: '2026-10-20', files: [{ path: 'bin/a.mjs' }] }, { number: 2, title: 'feat: two', mergedAt: '2026-10-21', files: [{ path: 'docs/a.md' }] }, { number: 3, title: 'fix: one', mergedAt: '2026-10-25', files: [{ path: 'bin/a.mjs' }] }, { number: 4, title: 'fix: docs', mergedAt: '2026-11-01', files: [{ path: 'docs/a.md' }] }] }, expected: [{ id: 'hq-no-rework-share-proxy', period: 'days-14-44', value: 0.75, n: 4, unit: 'share', missing: ['orchestrate-filter', 'acceptance'] }] }],
};
