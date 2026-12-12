// Live per-session context fill (last-call context tokens and compactions) across claude, opencode, and agy. Used by: bin/feature/live/live-workers.mjs.
import { readContextSeries } from '../audit/context-series.mjs';

/**
 * @typedef {{
 *   session: string,
 *   cli: 'claude' | 'opencode' | 'agy',
 *   tokens: number,
 *   compactions: number,
 * }} LiveContextFillRow
 */

/**
 * Read last-call context tokens and compaction counts for the given session IDs.
 * Sessions with no readable usage yield no row.
 *
 * @param {Parameters<typeof readContextSeries>[0]} [opts]
 * @returns {LiveContextFillRow[]}
 */
export function readLiveContextFill(opts) {
  return readContextSeries(opts).map(({ session, cli, series, compactions }) => ({
    session, cli, tokens: /** @type {number} */ (series.at(-1)), compactions: compactions.length,
  }));
}
