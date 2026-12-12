// Collector for kind `context-turns`: per ended week, the costliest sessions of `session-cost` with the context tokens of each model call and the call index of each compaction (reader: bin/feature/audit/context-series.mjs); a context series is read per session transcript, so a unit is a candidate when it has a series of its own: a root, or an opencode or agy child (a claude-code child shares its parent's transcript).
import { cfg } from '../../../infra/config.mjs';
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { readContextSeries } from '../context-series.mjs';
import { hasOwnSeries } from '../../../entity/session-unit.mjs';

/** Platform name of `session-cost` rows per reader CLI name. */
const PLATFORM_OF = /** @type {const} */ ({ claude: 'claude-code', opencode: 'opencode', agy: 'agy' });

/** @typedef {{ platform: string, session: string, agent: string | null, ownSeries: boolean, week: string, day: string, cost: number | null, tokens: number }} SessionTotal */

/**
 * One total per session unit from the latest `session-cost` row of each key: a claude-code child is its own unit beside its parent, with its own cost and tokens (null cost when unpriced; tokens as the tie-break).
 * @param {Array<Record<string, any>>} history
 * @returns {SessionTotal[]}
 */
export function sessionTotals(history) {
  /** @type {Map<string, Record<string, any>>} */
  const latest = new Map();
  for (const r of history) if (r.kind === 'session-cost' && typeof r.day === 'string') latest.set(r.key ?? KIND_TABLE['session-cost'].key(r), r);
  return [...latest.values()].map(r => ({
    platform: r.platform, session: r.session, agent: r.agent ?? null, ownSeries: hasOwnSeries({ platform: r.platform, agent: r.agent, parent: r.parent }), week: r.week, day: r.day,
    cost: typeof r.cost === 'number' ? r.cost : null,
    tokens: r.tokens.in + r.tokens.out + r.tokens.cacheRead + r.tokens.cacheWrite,
  }));
}

/**
 * The `top` costliest sessions of each week: priced sessions by cost, then unpriced ones by tokens.
 * @param {SessionTotal[]} totals @param {number} top
 */
export function costliestPerWeek(totals, top) {
  /** @type {Map<string, SessionTotal[]>} */
  const byWeek = new Map();
  for (const t of totals) byWeek.set(t.week, [...(byWeek.get(t.week) ?? []), t]);
  return [...byWeek.values()].flatMap(week => week
    .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.tokens - a.tokens || a.session.localeCompare(b.session))
    .slice(0, top));
}

/** @param {Array<Record<string, any>>} history */
export const recordedKeys = history => new Set(history.filter(r => r.kind === 'context-turns').map(r => r.key ?? KIND_TABLE['context-turns'].key(r)));

export default {
  kind: 'context-turns',
  /** @param {{ history?: Array<Record<string, any>> }} [opts] */
  async collect({ history = [] } = {}) {
    const recorded = recordedKeys(history);
    const wanted = costliestPerWeek(sessionTotals(history).filter(t => t.ownSeries), cfg('audit.context_turns_top_count'))
      .filter(t => !recorded.has(KIND_TABLE['context-turns'].key(t)));
    const read = new Map(readContextSeries({ sessions: wanted.map(t => t.session) }).map(r => [`${PLATFORM_OF[r.cli]}|${r.session}`, r]));
    return wanted.flatMap(t => {
      const r = read.get(`${t.platform}|${t.session}`);
      return r ? [{ kind: 'context-turns', day: t.day, platform: t.platform, session: t.session, cost: t.cost, context: r.series, compactions: r.compactions }] : [];
    });
  },
};
