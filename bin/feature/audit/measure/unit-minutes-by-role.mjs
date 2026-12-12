// Measure unit-minutes-by-role: weekly p50 and p95 minutes (pooled raw minutes) from an Orca dispatch to its unit:done, by role and CLI.
import { cfg } from '../../../infra/config.mjs';
import { weekOfDay } from '../../../entity/period.mjs';
import { percentile } from '../measure-kit.mjs';

/**
 * Pair each `unit:done` row with the latest Orca `dispatch` of its `meta.dispatch_id` at or before it; a dispatch takes its earliest done.
 * @param {Record<string, any>[]} events
 * @param {{ now?: number, idleMs?: number }} [opts]
 * @returns {{ day: string, week: string, role: string, cli: string, minutes: number | null, running: boolean }[]}
 */
export function pairDispatches(events, { now = 0, idleMs = cfg('windows.session_idle_ms') } = {}) {
  const dispatches = [];
  const byId = /** @type {Map<string, { start: number, end?: number }[]>} */ (new Map());
  for (const e of events) {
    if (e?.action !== 'dispatch' || e.meta?.via !== 'orca') continue;
    const start = Date.parse(e.t);
    if (!Number.isFinite(start)) continue;
    const d = { start, e, end: /** @type {number | undefined} */ (undefined) };
    dispatches.push(d);
    const id = e.meta?.dispatch_id;
    if (id) byId.set(id, [...(byId.get(id) ?? []), d]);
  }
  const dones = [];
  for (const e of events) {
    const ms = Date.parse(e?.t);
    if (e?.action === 'unit:done' && e.meta?.dispatch_id && Number.isFinite(ms)) dones.push({ id: e.meta.dispatch_id, ms });
  }
  for (const { id, ms } of dones.sort((a, b) => a.ms - b.ms)) {
    const latest = (byId.get(id) ?? []).filter(d => d.start <= ms).reduce((best, d) => (!best || d.start >= best.start ? d : best), /** @type {any} */ (null));
    if (latest && latest.end === undefined) latest.end = ms;
  }
  return dispatches.map(({ start, e, end }) => {
    const finished = end !== undefined;
    const day = new Date(start).toISOString().slice(0, 10);
    return {
      day,
      week: /** @type {string} */ (weekOfDay(day)),
      role: e.role || '?',
      cli: e.meta?.target_cli || e.cli || '?',
      minutes: finished ? (end - start) / 6e4 : null,
      running: !finished && now > 0 && (now - start) < idleMs,
    };
  });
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
  combine: 'recompute',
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
        ev('2026-11-26T11:00:00.000Z', 'dispatch', 'implementer', 'b'),
        ev('2026-11-26T11:10:00.000Z', 'unit:done', 'implementer', 'b'),
        ev('2026-11-26T12:00:00.000Z', 'dispatch', 'implementer', 'c'),
        { project: 'p', t: '2026-11-26T12:00:00.000Z', action: 'dispatch', role: 'reviewer', cli: 'claude-code', meta: { via: 'subagent' } },
      ],
    },
    expected: [
      { id: 'unit-minutes-by-role.agy.implementer.p50', period: '2026-W48', value: 4, n: 2, unit: 'minutes', missing: [] },
      { id: 'unit-minutes-by-role.agy.implementer.p95', period: '2026-W48', value: 10, n: 2, unit: 'minutes', missing: [] },
    ],
  }, {
    now: 0,
    rows: {},
    forever: {
      'action-ledger': [
        ev('2026-11-25T10:00:00.000Z', 'dispatch', 'implementer', 'r'),
        ev('2026-11-25T11:00:00.000Z', 'dispatch', 'implementer', 'r'),
        ev('2026-11-25T11:03:00.000Z', 'unit:done', 'implementer', 'r'),
      ],
    },
    expected: [
      { id: 'unit-minutes-by-role.agy.implementer.p50', period: '2026-W48', value: 3, n: 1, unit: 'minutes', missing: [] },
      { id: 'unit-minutes-by-role.agy.implementer.p95', period: '2026-W48', value: 3, n: 1, unit: 'minutes', missing: [] },
    ],
  }],
};
