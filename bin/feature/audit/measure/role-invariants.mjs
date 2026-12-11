// Measure role-invariants: weekly invariant violation counts per role and invariant, with checked session counts and violating session IDs. Used by: bin/feature/audit/measures.mjs.
import { invariantTopic, invariantTopicLabel, invariantPrecisionGate } from '../role-invariants.mjs';

/** @param {{ 'role-invariants': Array<{ role: string, cli: string, session: string, checked?: boolean, invariant?: string | null }> }} rows */
function compute(rows) {
  const all = rows['role-invariants'];
  if (!all.length) return [];

  const checkedByRoleCli = /** @type {Map<string, Set<string>>} */ (new Map());
  const hitsByRoleInv = /** @type {Map<string, { role: string, invariant: string, count: number, sessions: Set<string> }>} */ (new Map());

  for (const r of all) {
    if (r.checked) {
      const ck = `${r.role}\t${r.cli}`;
      let set = checkedByRoleCli.get(ck);
      if (!set) checkedByRoleCli.set(ck, set = new Set());
      set.add(r.session);
    }
    if (r.invariant) {
      const hk = `${r.role}\t${r.invariant}`;
      let hit = hitsByRoleInv.get(hk);
      if (!hit) hitsByRoleInv.set(hk, hit = { role: r.role, invariant: r.invariant, count: 0, sessions: new Set() });
      hit.count += 1;
      hit.sessions.add(r.session);
    }
  }

  const out = [];
  for (const [ck, sessions] of [...checkedByRoleCli].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [role, cli] = ck.split('\t');
    out.push({
      suffix: `checked.${role}.${cli}`,
      value: sessions.size,
      n: sessions.size,
      unit: 'sessions',
    });
  }
  const precisionSeen = new Set();
  for (const hit of [...hitsByRoleInv.values()].sort((a, b) => a.role.localeCompare(b.role) || a.invariant.localeCompare(b.invariant, undefined, { numeric: true }))) {
    const topic = invariantTopic(hit.invariant);
    const topicLabel = invariantTopicLabel(hit.invariant);
    const gate = invariantPrecisionGate(hit.invariant);
    out.push({
      suffix: `${hit.role}.${hit.invariant}`,
      value: hit.count,
      n: hit.count,
      unit: 'violations',
      covers: {
        sessions: [...hit.sessions].sort(),
        topic,
        topicLabel,
        live: gate.meetsBar,
        reportCard: gate.meetsBar,
        ...(gate.rate !== null && { precision: { tp: gate.tp, n: gate.n, rate: gate.rate } }),
      },
    });
    if (gate.rate !== null) precisionSeen.add(hit.invariant);
  }
  for (const invariant of [...precisionSeen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const gate = invariantPrecisionGate(invariant);
    if (gate.rate === null) continue;
    out.push({
      suffix: `precision.${invariant}`,
      value: gate.rate,
      n: gate.n,
      unit: 'share',
    });
  }
  return out;
}

/** @param {string} week @param {string} role @param {string} cli @param {string} session */
const checkedRow = (week, role, cli, session) => ({
  v: 1, kind: 'role-invariants', week, at: '2026-11-26T00:00:00.000Z',
  role, cli, session, checked: true,
});

/** @param {string} week @param {string} role @param {string} cli @param {string} session @param {string} invariant @param {number} evidence */
const hitRow = (week, role, cli, session, invariant, evidence) => ({
  v: 1, kind: 'role-invariants', week, at: '2026-11-26T00:00:00.000Z',
  role, cli, session, invariant, evidence,
});

export default {
  id: 'role-invariants',
  combine: /** @param {string} s */ s => (s.startsWith('precision.') || s.startsWith('checked.') ? 'recompute' : 'sum'),
  row: 'orchestrate / Consistency',
  inputs: { kinds: { 'role-invariants': ['role', 'cli', 'session', 'checked', 'invariant'] } },
  window: 'week',
  unit: 'violations',
  compute,
  cases: [{
    now: 0,
    rows: {
      'role-invariants': [
        checkedRow('2026-W47', 'lead', 'claude', 's-lead-1'),
        hitRow('2026-W47', 'lead', 'claude', 's-lead-1', 'L1', 2),
        hitRow('2026-W47', 'lead', 'claude', 's-lead-1', 'L1', 5),
        checkedRow('2026-W47', 'dispatcher', 'opencode', 's-disp-1'),
        hitRow('2026-W47', 'dispatcher', 'opencode', 's-disp-1', 'D3', 1),
        checkedRow('2026-W48', 'lead', 'claude', 's-lead-2'),
        checkedRow('2026-W48', 'lead', 'agy', 's-lead-3'),
        hitRow('2026-W48', 'lead', 'claude', 's-lead-2', 'L4', 0),
        hitRow('2026-W48', 'lead', 'agy', 's-lead-3', 'L4', 1),
        checkedRow('2026-W48', 'dispatcher', 'opencode', 's-disp-2'),
        hitRow('2026-W48', 'dispatcher', 'opencode', 's-disp-2', 'D11', 3),
        checkedRow('2026-W48', 'brainstormer', 'agy', 's-brain-1'),
      ],
    },
    expected: [
      { id: 'role-invariants.checked.dispatcher.opencode', period: '2026-W47', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.checked.lead.claude', period: '2026-W47', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.dispatcher.D3', period: '2026-W47', value: 1, n: 1, unit: 'violations', missing: [], covers: { sessions: ['s-disp-1'], topic: 'handoff', topicLabel: 'Handoff and worker start', live: false, reportCard: false } },
      { id: 'role-invariants.lead.L1', period: '2026-W47', value: 2, n: 2, unit: 'violations', missing: [], covers: { sessions: ['s-lead-1'], topic: 'worktree', topicLabel: 'Worktree and file scope', live: true, reportCard: true, precision: { tp: 20, n: 20, rate: 1 } } },
      { id: 'role-invariants.precision.L1', period: '2026-W47', value: 1, n: 20, unit: 'share', missing: [] },
      { id: 'role-invariants.checked.brainstormer.agy', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.checked.dispatcher.opencode', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.checked.lead.agy', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.checked.lead.claude', period: '2026-W48', value: 1, n: 1, unit: 'sessions', missing: [] },
      { id: 'role-invariants.dispatcher.D11', period: '2026-W48', value: 1, n: 1, unit: 'violations', missing: [], covers: { sessions: ['s-disp-2'], topic: 'merge', topicLabel: 'Merge needs approval', live: false, reportCard: false, precision: { tp: 1, n: 1, rate: 1 } } },
      { id: 'role-invariants.lead.L4', period: '2026-W48', value: 2, n: 2, unit: 'violations', missing: [], covers: { sessions: ['s-lead-2', 's-lead-3'], topic: 'handoff', topicLabel: 'Handoff and worker start', live: false, reportCard: false } },
      { id: 'role-invariants.precision.D11', period: '2026-W48', value: 1, n: 1, unit: 'share', missing: [] },
    ],
  }],
};
