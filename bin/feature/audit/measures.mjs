// The measure list: one line per file of bin/feature/audit/measure/ (structure test: every file listed, every entry a file). `name` is the measure id.
export const MEASURES = [
  { name: 'session-cost-usd-per-week', load: () => import('./measure/session-cost-usd-per-week.mjs') },
  { name: 'session-cache-hit-share', load: () => import('./measure/session-cache-hit-share.mjs') },
  { name: 'sessions-per-week', load: () => import('./measure/sessions-per-week.mjs') },
];
