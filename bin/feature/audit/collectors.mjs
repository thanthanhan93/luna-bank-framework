// The collector list: one line per file of bin/feature/audit/collect/ (structure test: every file listed, every entry a file). Order is the order rows are appended.
export const COLLECTORS = [
  { name: 'curate-run', load: () => import('./collect/curate-run.mjs') },
  { name: 'guard', load: () => import('./collect/guard.mjs') },
  { name: 'context-size', load: () => import('./collect/context-size.mjs') },
  { name: 'session-cost', load: () => import('./collect/session-cost.mjs') },
  { name: 'skill-use', load: () => import('./collect/skill-use.mjs') },
];
