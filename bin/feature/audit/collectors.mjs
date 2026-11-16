// Collector list: one entry per file of collect/.
export const COLLECTORS = [
  { name: 'curate-run', load: () => import('./collect/curate-run.mjs') },
  { name: 'guard', load: () => import('./collect/guard.mjs') },
  { name: 'context-size', load: () => import('./collect/context-size.mjs') },
  { name: 'session-cost', load: () => import('./collect/session-cost.mjs') },
  { name: 'skill-use', load: () => import('./collect/skill-use.mjs') },
  { name: 'bank-use', load: () => import('./collect/bank-use.mjs') },
];
