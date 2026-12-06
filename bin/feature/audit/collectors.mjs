// Collector list: one entry per file of collect/.
export const COLLECTORS = [
  { name: 'curate-run', load: () => import('./collect/curate-run.mjs') },
  { name: 'curate-end', load: () => import('./collect/curate-end.mjs') },
  { name: 'curate-role', load: () => import('./collect/curate-role.mjs') },
  { name: 'curate-units', load: () => import('./collect/curate-units.mjs') },
  { name: 'curate-finding', load: () => import('./collect/curate-finding.mjs') },
  { name: 'guard', load: () => import('./collect/guard.mjs') },
  { name: 'guard-sessions', load: () => import('./collect/guard-sessions.mjs') },
  { name: 'context-size', load: () => import('./collect/context-size.mjs') },
  { name: 'session-cost', load: () => import('./collect/session-cost.mjs') },
  { name: 'skill-use', load: () => import('./collect/skill-use.mjs') },
  { name: 'bank-use', load: () => import('./collect/bank-use.mjs') },
  { name: 'orca-run', load: () => import('./collect/orca-run.mjs') },
  { name: 'role-map-misses', load: () => import('./collect/role-map-misses.mjs') },
  { name: 'session-role', load: () => import('./collect/session-role.mjs') },
  { name: 'rule-skill-stock', load: () => import('./collect/rule-skill-stock.mjs') },
  { name: 'role-invariants', load: () => import('./collect/role-invariants.mjs') },
];
