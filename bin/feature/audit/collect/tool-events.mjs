// Collector for kind `tool-events`: one row (with its UTC day) per finished tool call in ended ISO weeks. Used by: bin/feature/audit/collectors.mjs.
import { isoWeek, dayOf, comparePeriods } from '../../../entity/period.mjs';
import { readToolEvents } from '../../../entity/tool-event.mjs';

/**
 * @param {string} bank
 * @param {number | Date} now
 */
function toolEventRows(bank, now) {
  const current = isoWeek(new Date(now));
  const seqByKey = new Map();
  const out = [];
  for (const r of readToolEvents(bank)) {
    if (typeof r?.sid !== 'string' || !r.sid || typeof r?.cli !== 'string' || !r.cli || typeof r?.tool !== 'string' || !r.tool || typeof r?.ok !== 'boolean') continue;
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t)) continue;
    const week = isoWeek(new Date(t));
    if (comparePeriods(week, current) >= 0) continue;
    const k = `${r.ts}|${r.sid}`;
    const seq = seqByKey.get(k) ?? 0;
    seqByKey.set(k, seq + 1);
    out.push({
      kind: 'tool-events',
      week,
      day: dayOf(t),
      ts: r.ts,
      sid: r.sid,
      seq,
      cli: r.cli,
      tool: r.tool,
      ok: r.ok,
      exit: r.exit ?? null,
      ...(r.ok ? {} : { error: r.error ?? '' }),
      project: r.project ?? 'global',
    });
  }
  return out;
}

export default {
  kind: 'tool-events',
  /** @param {{ bank: string, now: number | Date }} ctx */
  collect({ bank, now }) { return toolEventRows(bank, now); },
};
