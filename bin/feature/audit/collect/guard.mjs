// Collector for kind `guard`: one row per ended ISO week, project and guard, from the guard signal files.
import { isoWeek } from '../../../entity/audit-history.mjs';
import { readSignals, SIGNAL_KINDS, SIGNAL_RESULTS } from '../../../entity/guard-signal.mjs';

function guardRows(bank, now) {
  const current = isoWeek(new Date(now)), groups = new Map();
  for (const r of readSignals(bank, { withProject: true })) {
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t) || typeof r.guard !== 'string') continue;
    const week = isoWeek(new Date(t));
    if (week >= current) continue;
    const id = `${week}|${r.project}|${r.guard}`;
    let g = groups.get(id);
    if (!g) groups.set(id, g = { kind: 'guard', week, project: r.project, guard: r.guard, kinds: Object.fromEntries(SIGNAL_KINDS.map(k => [k, 0])), results: Object.fromEntries(SIGNAL_RESULTS.map(k => [k, 0])) });
    if (Object.hasOwn(g.kinds, r.kind)) g.kinds[r.kind]++;
    if (Object.hasOwn(g.results, r.result)) g.results[r.result]++;
  }
  return [...groups.values()];
}


export default { kind: 'guard', collect: ({ bank, now }) => guardRows(bank, now) };
