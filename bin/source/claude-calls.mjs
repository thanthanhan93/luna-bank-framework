// Claude transcript call reader: usage per model call (one per message id) and the call index of each compaction, read incrementally per file. Used by: bin/feature/live/live-session-cost.mjs, bin/feature/audit/context-series.mjs.
import { closeSync, openSync, readSync, statSync } from 'node:fs';

/** @param {Record<string, any>} r */
export const isClaudeCompactBoundary = (r) => r?.type === 'system' && r?.subtype === 'compact_boundary';

/**
 * @typedef {{
 *   offset: number,
 *   size: number,
 *   mtimeMs: number,
 *   byMsgId: Map<string, { ts: string, model: string, usage: Record<string, number> }>,
 *   compactAt: number[],
 * }} FileCallCache
 */

/**
 * Read assistant usage calls from a JSONL file incrementally.
 *
 * @param {string} file
 * @param {Map<string, FileCallCache>} fileCache
 * @returns {Array<{ ts: string, model: string, usage: Record<string, number> }>}
 */
export function readCallsIncremental(file, fileCache) {
  let st;
  try { st = statSync(file); } catch { return []; }
  if (!st.isFile()) return [];

  let entry = fileCache.get(file);
  if (entry && entry.size === st.size && entry.mtimeMs === st.mtimeMs) {
    return [...entry.byMsgId.values()];
  }
  if (!entry || st.size < entry.offset) {
    entry = { offset: 0, size: 0, mtimeMs: 0, byMsgId: new Map(), compactAt: [] };
    fileCache.set(file, entry);
  }

  if (st.size > entry.offset) {
    const len = st.size - entry.offset;
    const buf = Buffer.allocUnsafe(len);
    let fd;
    let bytesRead = 0;
    try {
      fd = openSync(file, 'r');
      bytesRead = readSync(fd, buf, 0, len, entry.offset);
    } catch {
      return [...entry.byMsgId.values()];
    } finally {
      if (fd !== undefined) try { closeSync(fd); } catch {}
    }

    const slice = buf.subarray(0, bytesRead);
    const lastNl = slice.lastIndexOf(0x0a);
    const text = slice.toString('utf8');
    const lines = text.split('\n');
    const completeLines = lastNl >= 0 ? lines.slice(0, -1) : [];
    const tail = lastNl >= 0 ? lines[lines.length - 1] : text;
    let advance = lastNl >= 0 ? lastNl + 1 : 0;

    /** @type {unknown[]} */
    const records = [];
    for (const line of completeLines) {
      if (!line) continue;
      try {
        records.push(JSON.parse(line));
      } catch (err) {
        console.error(`live-session-cost: malformed jsonl line in ${file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (tail) {
      try {
        records.push(JSON.parse(tail));
        advance = bytesRead;
      } catch {
        advance = lastNl >= 0 ? lastNl + 1 : 0;
      }
    }

    for (const r of records) {
      if (isClaudeCompactBoundary(/** @type {Record<string, unknown>} */ (r))) { entry.compactAt.push(entry.byMsgId.size); continue; }
      const e = /** @type {{ type?: string, uuid?: string, timestamp?: string, message?: { id?: string, model?: string, usage?: { input_tokens?: number, output_tokens?: number, cache_read_input_tokens?: number, cache_creation_input_tokens?: number } } }} */ (r);
      if (e?.type !== 'assistant' || !e.message?.usage) continue;
      const key = String(e.message.id || e.uuid || `${e.timestamp || ''}:${e.message.model || ''}`);
      entry.byMsgId.set(key, { ts: e.timestamp || '', model: e.message.model || '', usage: e.message.usage });
    }
    entry.offset += advance;
  }

  entry.size = st.size;
  entry.mtimeMs = st.mtimeMs;
  return [...entry.byMsgId.values()];
}

/**
 * For each compaction boundary of a transcript, the number of calls read before it: the index of the first call on the compacted context.
 * Call `readCallsIncremental` on the same file and cache first.
 *
 * @param {string} file
 * @param {Map<string, FileCallCache>} fileCache
 * @returns {number[]}
 */
export const compactionCallIndexes = (file, fileCache) => fileCache.get(file)?.compactAt ?? [];
