// Measure list: one entry per file of measure/; name is the measure id.
export const MEASURES = [
  { name: 'session-cost-usd-per-week', load: () => import('./measure/session-cost-usd-per-week.mjs') },
  { name: 'session-cache-hit-share', load: () => import('./measure/session-cache-hit-share.mjs') },
  { name: 'sessions-per-week', load: () => import('./measure/sessions-per-week.mjs') },
  { name: 'bank-search-calls-per-session', load: () => import('./measure/bank-search-calls-per-session.mjs') },
  { name: 'bank-search-zero-hit-share', load: () => import('./measure/bank-search-zero-hit-share.mjs') },
  { name: 'knowledge-read-count', load: () => import('./measure/knowledge-read-count.mjs') },
];
