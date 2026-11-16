// Measure list: one entry per file of measure/; name is the measure id.
export const MEASURES = [
  { name: 'curate-written-invalidated-share', load: () => import('./measure/curate-written-invalidated-share.mjs') },
  { name: 'hq-no-rework-share-proxy', load: () => import('./measure/hq-no-rework-share-proxy.mjs') },
  { name: 'pr-open-to-merge-hours-median-proxy', load: () => import('./measure/pr-open-to-merge-hours-median-proxy.mjs') },
  { name: 'fix-prs-per-merged-pr', load: () => import('./measure/fix-prs-per-merged-pr.mjs') },
  { name: 'curate-fix-prs-per-month', load: () => import('./measure/curate-fix-prs-per-month.mjs') },
  { name: 'session-cost-usd-per-week', load: () => import('./measure/session-cost-usd-per-week.mjs') },
  { name: 'session-cache-hit-share', load: () => import('./measure/session-cache-hit-share.mjs') },
  { name: 'sessions-per-week', load: () => import('./measure/sessions-per-week.mjs') },
  { name: 'orchestrate-skill-bytes', load: () => import('./measure/orchestrate-skill-bytes.mjs') },
  { name: 'session-start-chars', load: () => import('./measure/session-start-chars.mjs') },
  { name: 'knowledge-notes-created-per-week', load: () => import('./measure/knowledge-notes-created-per-week.mjs') },
  { name: 'corrects-lines-per-month', load: () => import('./measure/corrects-lines-per-month.mjs') },
  { name: 'recorded-mistakes', load: () => import('./measure/recorded-mistakes.mjs') },
  { name: 'knowledge-summary-defects-share', load: () => import('./measure/knowledge-summary-defects-share.mjs') },
  { name: 'knowledge-notes-invalidated-per-week', load: () => import('./measure/knowledge-notes-invalidated-per-week.mjs') },
];
