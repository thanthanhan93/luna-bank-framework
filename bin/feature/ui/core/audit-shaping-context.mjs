// Shaping for the Audit › Cost panel Context size per turn, split from audit-shaping.mjs. Used by: bin/feature/ui/views/audit-cost.mjs.
import { comparePeriods, monthOfDay, weekOfDay } from '../../../entity/period.mjs';
import { parseRowPeriod } from './audit-data.mjs';

/** @typedef {import('./audit-data.mjs').MeasureRow & { covers?: { platform?: string, session?: string, cost?: number | null, compactions?: number[] } }} ContextRow */
/** @typedef {{ platform: string, session: string, cost: number | null, series: number[], compactions: number[], peak: number }} ContextSession */

const MEASURE = 'context-per-turn';
const SHOWN = 3;

/** @param {string} day @param {'day' | 'week' | 'month'} per */
const bucketOf = (day, per) => (per === 'week' ? weekOfDay(day) : per === 'month' ? monthOfDay(day) : day);

/**
 * The costliest sessions of the latest period of `per` that holds a `context-per-turn` result.
 * Each result is one session of one day; a week or month ranks the days' results again by session cost.
 * A compaction after the last call is drawn at the last call.
 *
 * @param {ContextRow[] | null | undefined} results
 * @param {'day' | 'week' | 'month'} per
 * @returns {{ period: string, sessions: ContextSession[] }} `period` is empty when no session is found
 */
export function shapeContextTurns(results, per) {
  /** @type {Array<{ bucket: string, session: ContextSession }>} */
  const found = [];
  for (const r of results || []) {
    if (!r || r.error || typeof r.id !== 'string' || !r.id.startsWith(`${MEASURE}.`)) continue;
    const parsed = parseRowPeriod(r);
    const covers = r.covers;
    if (parsed.kind !== 'day' || !r.samples?.length || !covers?.platform || !covers.session) continue;
    const bucket = bucketOf(parsed.period, per);
    if (!bucket) continue;
    const last = r.samples.length - 1;
    found.push({
      bucket,
      session: {
        platform: covers.platform,
        session: covers.session,
        cost: covers.cost ?? null,
        series: r.samples,
        compactions: [...new Set((covers.compactions || []).map((i) => Math.min(i, last)))],
        peak: Number(r.value ?? Math.max(...r.samples)),
      },
    });
  }
  if (!found.length) return { period: '', sessions: [] };
  const period = found.map((f) => f.bucket).reduce((a, b) => (comparePeriods(a, b) >= 0 ? a : b));
  const sessions = found
    .filter((f) => f.bucket === period)
    .map((f) => f.session)
    .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.peak - a.peak || a.session.localeCompare(b.session))
    .slice(0, SHOWN);
  return { period, sessions };
}
