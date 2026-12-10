// Live per-session context fill (last-call context tokens and compactions) across claude, opencode, and agy. Used by: bin/feature/live/live-workers.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { opencodeDbPath } from '../../infra/opencode-db.mjs';
import { agyDir as defaultAgyDir, lastStepContext } from '../../source/agy-usage.mjs';
import { claudeProjectsDir, claudeTranscriptIndex } from '../../source/claude.mjs';
import { lastAssistantContext } from '../../source/opencode-usage.mjs';
import { countClaudeCompactions, opencodeCompactionCounts } from '../audit/audit-session-telemetry.mjs';
import { readCallsIncremental } from './live-session-cost.mjs';
import { cfg } from '../../infra/config.mjs';
import { memoByStat } from '../../infra/fs.mjs';

/**
 * @typedef {{
 *   session: string,
 *   cli: 'claude' | 'opencode' | 'agy',
 *   tokens: number,
 *   compactions: number,
 * }} LiveContextFillRow
 */

/** @type {Map<string, import('./live-session-cost.mjs').FileCallCache>} */
const claudeFileCache = new Map();

/** @type {Map<string, { key: string, at: number, value: number }>} */
const compactionCache = new Map();

/** @param {string} file */
function readCompactionCount(file) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { return 0; }
  /** @type {Array<Record<string, unknown>>} */
  const recs = [];
  for (const line of text.split('\n')) {
    if (!line.includes('compact_boundary')) continue;
    try { recs.push(JSON.parse(line)); } catch (err) { console.error(`live-context-fill: malformed jsonl line in ${file}: ${err instanceof Error ? err.message : String(err)}`); }
  }
  return countClaudeCompactions(recs);
}

/**
 * Read last-call context tokens and compaction counts for the given session IDs.
 * Sessions with no readable usage yield no row.
 *
 * @param {{
 *   sessions?: string[],
 *   claudeRoot?: string,
 *   opencodeDb?: string,
 *   agyDir?: string,
 * }} [opts]
 * @returns {LiveContextFillRow[]}
 */
export function readLiveContextFill({
  sessions = [],
  claudeRoot = claudeProjectsDir(),
  opencodeDb = opencodeDbPath(),
  agyDir = defaultAgyDir(),
} = {}) {
  const want = [...new Set(sessions.filter((s) => typeof s === 'string' && s.length > 0))];
  if (!want.length) return [];

  /** @type {LiveContextFillRow[]} */
  const rows = [];
  /** @type {Set<string>} */
  const found = new Set();

  const claudeIndex = claudeRoot ? claudeTranscriptIndex(claudeRoot) : new Map();
  for (const sid of want) {
    const file = claudeIndex.get(sid);
    if (!file) continue;
    const fileCalls = readCallsIncremental(file, claudeFileCache);
    let tokens = 0;
    for (let i = fileCalls.length - 1; i >= 0; i--) {
      const u = fileCalls[i].usage || {};
      const t = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      if (t > 0) { tokens = t; break; }
    }
    if (tokens <= 0) continue;
    const compactions = memoByStat(compactionCache, file, [file], () => readCompactionCount(file), { max: cfg('serve.stat_memo_small_max_count') });
    rows.push({ session: sid, cli: 'claude', tokens, compactions });
    found.add(sid);
  }

  const afterClaude = want.filter((sid) => !found.has(sid));
  if (afterClaude.length && opencodeDb && existsSync(opencodeDb)) {
    const ocTokens = lastAssistantContext(opencodeDb, afterClaude);
    if (ocTokens.size > 0) {
      /** @type {Map<string, number>} */
      let ocCompactions = new Map();
      let conn;
      try {
        conn = new DatabaseSync(opencodeDb, { readOnly: true });
        ocCompactions = opencodeCompactionCounts(conn);
      } catch {} finally {
        try { conn?.close(); } catch {}
      }
      for (const [sid, tokens] of ocTokens) {
        rows.push({ session: sid, cli: 'opencode', tokens, compactions: ocCompactions.get(sid) ?? 0 });
        found.add(sid);
      }
    }
  }

  const afterOpencode = want.filter((sid) => !found.has(sid));
  if (afterOpencode.length && agyDir && existsSync(agyDir)) {
    const agyTokens = lastStepContext(afterOpencode, agyDir);
    for (const [sid, tokens] of agyTokens) {
      rows.push({ session: sid, cli: 'agy', tokens, compactions: 0 });
    }
  }

  return rows;
}
