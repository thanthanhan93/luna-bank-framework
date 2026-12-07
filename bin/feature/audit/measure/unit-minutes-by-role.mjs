// Measure unit-minutes-by-role: weekly p50 and p95 minutes from an Orca dispatch to its unit:done, by role and CLI.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { cfg } from '../../../infra/config.mjs';
import { percentile } from '../measure-kit.mjs';

/**
 * Pair each Orca `dispatch` row with the `unit:done` row of the same `meta.dispatch_id`.
 * @param {Record<string, any>[]} events
 * @param {{ now?: number, idleMs?: number }} [opts]
 * @returns {{ week: string, role: string, cli: string, minutes: number | null, running: boolean }[]}
 */
export function pairDispatches(events, { now = 0, idleMs = cfg('windows.session_idle_ms') } = {}) {
  const done = new Map();
  for (const e of events) {
    const id = e?.action === 'unit:done' ? e.meta?.dispatch_id : null;
    const ms = Date.parse(e?.t);
    if (id && Number.isFinite(ms) && !done.has(id)) done.set(id, ms);
  }
  const out = [];
  for (const e of events) {
    if (e?.action !== 'dispatch' || e.meta?.via !== 'orca') continue;
    const start = Date.parse(e.t);
    if (!Number.isFinite(start)) continue;
    const end = done.get(e.meta?.dispatch_id);
    const finished = end !== undefined && end >= start;
    const running = !finished && now > 0 && (now - start) < idleMs;
    out.push({
      week: isoWeek(new Date(start)),
      role: e.role || '?',
      cli: e.meta?.target_cli || e.cli || '?',
      minutes: finished ? (end - start) / 6e4 : null,
      running,
    });
  }
  return out;
}

/** @param {Record<string, unknown>} _rows @param {{ forever?: Record<string, any> }} ctx */
function compute(_rows, { forever }) {
  const groups = /** @type {Map<string, { week: string, role: string, cli: string, mins: number[] }>} */ (new Map());
  for (const p of pairDispatches(forever?.['action-ledger'] ?? [])) {
    if (p.minutes === null) continue;
    const k = `${p.week}\t${p.cli}\t${p.role}`;
    let g = groups.get(k);
    if (!g) groups.set(k, g = { week: p.week, role: p.role, cli: p.cli, mins: [] });
    g.mins.push(p.minutes);
  }
  const out = [];
  for (const g of [...groups.values()].sort((a, b) => a.week.localeCompare(b.week) || a.cli.localeCompare(b.cli) || a.role.localeCompare(b.role))) {
    out.push(
      { period: g.week, suffix: `${g.cli}.${g.role}.p50`, value: percentile(g.mins, 0.5), n: g.mins.length, unit: 'minutes' },
      { period: g.week, suffix: `${g.cli}.${g.role}.p95`, value: percentile(g.mins, 0.95), n: g.mins.length, unit: 'minutes' },
    );
  }
  return out;
}

/** @param {string} t @param {string} action @param {string} role @param {string} id @param {string} cli */
const ev = (t, action, role, id, cli = 'agy') => ({ project: 'p', t, action, role, cli, meta: { via: 'orca', dispatch_id: id, target_cli: cli } });

export default {
  id: 'unit-minutes-by-role',
  row: 'orchestrate / Time',
  inputs: { kinds: {}, forever: ['action-ledger'] },
  window: 'week',
  unit: 'minutes',
  compute,
  cases: [{
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        ev('2026-11-25T10:00:00.000Z', 'dispatch', 'implementer', 'a'),
        ev('2026-11-25T10:04:00.000Z', 'unit:done', 'implementer', 'a'),
        ev('2026-11-25T11:00:00.000Z', 'dispatch', 'implementer', 'b'),
        ev('2026-11-25T11:10:00.000Z', 'unit:done', 'implementer', 'b'),
        ev('2026-11-25T12:00:00.000Z', 'dispatch', 'implementer', 'c'),
        { project: 'p', t: '2026-11-25T12:00:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude-code', meta: { via: 'subagent' } },
      ],
    },
    expected: [
      { id: 'unit-minutes-by-role.agy.implementer.p50', period: '2026-W48', value: 4, n: 2, unit: 'minutes', missing: [] },
      { id: 'unit-minutes-by-role.agy.implementer.p95', period: '2026-W48', value: 10, n: 2, unit: 'minutes', missing: [] },
    ],
  }],
};
