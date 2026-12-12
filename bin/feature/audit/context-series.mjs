// Per-session context tokens of every model call and the call index of each compaction, across claude, opencode and agy. Used by: bin/feature/audit/collect/context-turns.mjs, bin/feature/live/live-context-fill.mjs.
import { existsSync } from 'node:fs';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { agyDir as defaultAgyDir } from '../../infra/roots.mjs';
import { stepContextSeries } from '../../source/agy-usage.mjs';
import { compactionCallIndexes, readCallsIncremental } from '../../source/claude-calls.mjs';
import { claudeProjectsDir, claudeTranscriptIndex } from '../../source/claude.mjs';
import { assistantContextSeries } from '../../source/opencode-usage.mjs';

/**
 * @typedef {{
 *   session: string,
 *   cli: 'claude' | 'opencode' | 'agy',
 *   series: number[],
 *   compactions: number[],
 * }} ContextSeriesRow
 * `series`: context tokens of each model call in order. `compactions`: for each compaction, the index of the first call that runs on the compacted context (`series.length` when no call followed).
 */

/** @type {Map<string, import('../../source/claude-calls.mjs').FileCallCache>} */
const claudeFileCache = new Map();

/**
 * Read every model call's context tokens (input + cache read + cache write) and the call index of each compaction for the given session IDs.
 * A session found in the claude transcripts is not looked up in opencode, and one found in opencode not in agy.
 * Sessions with no readable usage yield no row.
 *
 * @param {{
 *   sessions?: string[],
 *   claudeRoot?: string,
 *   opencodeDb?: string,
 *   agyDir?: string,
 * }} [opts]
 * @returns {ContextSeriesRow[]}
 */
export function readContextSeries({
  sessions = [],
  claudeRoot = claudeProjectsDir(),
  opencodeDb = opencodeDbPath(),
  agyDir = defaultAgyDir(),
} = {}) {
  const want = [...new Set(sessions.filter((s) => typeof s === 'string' && s.length > 0))];
  if (!want.length) return [];

  /** @type {ContextSeriesRow[]} */
  const rows = [];
  /** @type {Set<string>} */
  const found = new Set();

  const claudeIndex = claudeRoot ? claudeTranscriptIndex(claudeRoot) : new Map();
  for (const sid of want) {
    const file = claudeIndex.get(sid);
    if (!file) continue;
    const fileCalls = readCallsIncremental(file, claudeFileCache);
    /** @type {number[]} */
    const series = [];
    /** @type {number[]} */
    const keptBefore = [];
    for (const call of fileCalls) {
      keptBefore.push(series.length);
      const u = call.usage || {};
      const t = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      if (t > 0) series.push(t);
    }
    if (!series.length) continue;
    const compactions = compactionCallIndexes(file, claudeFileCache).map((at) => (at < keptBefore.length ? keptBefore[at] : series.length));
    rows.push({ session: sid, cli: 'claude', series, compactions });
    found.add(sid);
  }

  const afterClaude = want.filter((sid) => !found.has(sid));
  if (afterClaude.length && opencodeDb && existsSync(opencodeDb)) {
    for (const [sid, { series, compactions }] of assistantContextSeries(opencodeDb, afterClaude)) {
      rows.push({ session: sid, cli: 'opencode', series, compactions });
      found.add(sid);
    }
  }

  const afterOpencode = want.filter((sid) => !found.has(sid));
  if (afterOpencode.length && agyDir && existsSync(agyDir)) {
    for (const [sid, series] of stepContextSeries(afterOpencode, agyDir)) {
      rows.push({ session: sid, cli: 'agy', series, compactions: [] });
    }
  }

  return rows;
}
