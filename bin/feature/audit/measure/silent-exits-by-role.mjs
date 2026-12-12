// Measure silent-exits-by-role: daily count of Orca dispatches with no paired unit:done (the pairing rule of unit-minutes-by-role: the latest earlier dispatch of an id takes the done, so a superseded re-dispatch is silent), by role and CLI.
import { pairDispatches } from './unit-minutes-by-role.mjs';

/** @param {Record<string, unknown>} _rows @param {{ now?: number, forever?: Record<string, any> }} ctx */
function compute(_rows, { now = 0, forever }) {
  const groups = /** @type {Map<string, { day: string, role: string, cli: string, silent: number, total: number }>} */ (new Map());
  for (const p of pairDispatches(forever?.['action-ledger'] ?? [], { now })) {
    if (p.running) continue;
    const k = `${p.day}\t${p.cli}\t${p.role}`;
    let g = groups.get(k);
    if (!g) groups.set(k, g = { day: p.day, role: p.role, cli: p.cli, silent: 0, total: 0 });
    g.total++;
    if (p.minutes === null) g.silent++;
  }
  return [...groups.values()]
    .sort((a, b) => a.day.localeCompare(b.day) || a.cli.localeCompare(b.cli) || a.role.localeCompare(b.role))
    .map(g => ({ period: g.day, suffix: `${g.cli}.${g.role}`, value: g.silent, n: g.total, unit: 'dispatches' }));
}

export default {
  id: 'silent-exits-by-role',
  combine: 'sum',
  row: 'orchestrate / Time',
  inputs: { kinds: {}, forever: ['action-ledger'] },
  window: 'week',
  unit: 'dispatches',
  compute,
  cases: [{
    now: Date.parse('2026-11-25T15:00:00.000Z'),
    rows: {},
    forever: {
      'action-ledger': [
        { project: 'p', t: '2026-11-25T10:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'a', target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T10:04:00.000Z', action: 'unit:done', role: 'implementer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'a' } },
        { project: 'p', t: '2026-11-25T11:00:00.000Z', action: 'dispatch', role: 'implementer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'b', target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T14:50:00.000Z', action: 'dispatch', role: 'implementer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'running', target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T12:00:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude-code', meta: { via: 'subagent' } },
        { project: 'p', t: '2026-11-25T08:00:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'twice', target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T08:30:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'twice', target_cli: 'agy' } },
        { project: 'p', t: '2026-11-25T08:40:00.000Z', action: 'unit:done', role: 'reviewer', cli: 'agy', meta: { via: 'orca', dispatch_id: 'twice' } },
      ],
    },
    expected: [
      { id: 'silent-exits-by-role.agy.implementer', period: '2026-11-25', value: 1, n: 2, unit: 'dispatches', missing: [] },
      { id: 'silent-exits-by-role.agy.reviewer', period: '2026-11-25', value: 1, n: 2, unit: 'dispatches', missing: [] },
    ],
  }],
};
