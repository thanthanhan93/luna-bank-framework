// Collector for kind `bank-use`: one row per session (day and week of its last message) in an ended week with its `bank search` calls and note reads (transcript scan: bin/feature/audit/audit-bank-scan.mjs, loaded lazily).
import { basename } from 'node:path';
import { isoWeek, dayOf, comparePeriods } from '../../../entity/period.mjs';
import { opencodeDbPath } from '../../../infra/opencode-db.mjs';

/**
 * @typedef {{ id: string, last: number, cwd?: string, searches: Array<{ zero: boolean | null }>, reads: string[] }} BankScanSession
 */

/**
 * @param {string} platform
 * @param {string} bank
 * @param {(bank: string, p: string) => string | null} noteRel
 * @param {(cwd: string) => string} projectOf
 */
const rowOf = (platform, bank, noteRel, projectOf) => (/** @type {BankScanSession} */ s) => {
  const known = s.searches.filter(x => x.zero !== null);
  return {
    kind: 'bank-use', week: isoWeek(new Date(s.last)), day: dayOf(s.last), platform, session: s.id, project: s.cwd ? projectOf(s.cwd) : '',
    searches: { calls: s.searches.length, known: known.length, zero: known.filter(x => x.zero).length },
    reads: s.reads.map(p => noteRel(bank, p)).filter(Boolean),
  };
};

export default {
  kind: 'bank-use',
  /** @param {{ bank: string, now: number | Date, history: Array<{ kind: string, key: string }>, root?: string, opencodeDb?: string }} ctx */
  async collect({ bank, now, history, root, opencodeDb = opencodeDbPath() }) {
    const { claudeScan, opencodeScan, noteRel, projectOf } = await import('../audit-bank-scan.mjs');
    const current = isoWeek(new Date(now)), written = new Set(history.filter(r => r.kind === 'bank-use').map(r => r.key));
    /** @param {string} platform */
    const skip = platform => (/** @type {string} */ id, /** @type {number} */ last) => written.has(`${platform}|${id}`) || comparePeriods(isoWeek(new Date(last)), current) >= 0;
    const claude = claudeScan({ bank, sinceMs: 0, root, skip: (/** @type {{ transcript_path: string, lastRecordTs?: number, mtimeMs: number }} */ f) => skip('claude-code')(basename(f.transcript_path, '.jsonl'), f.lastRecordTs || f.mtimeMs) });
    const oc = opencodeScan({ bank, sinceMs: 0, db: opencodeDb, skip: (/** @type {{ sid: unknown, last: number }} */ r) => skip('opencode')(/** @type {string} */ (r.sid), r.last) });
    return [...claude.sessions.map(rowOf('claude-code', bank, noteRel, projectOf)), ...(oc?.sessions ?? []).map(rowOf('opencode', bank, noteRel, projectOf))];
  },
};
