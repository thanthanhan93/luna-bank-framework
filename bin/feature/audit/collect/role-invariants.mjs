// Collector for kind `role-invariants`: weekly invariant checks and violations over mapped role transcripts. Used by: bin/feature/audit/collectors.mjs.
import { statSync } from 'node:fs';
import { comparePeriods, isoWeek } from '../../../entity/period.mjs';
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { BANK } from '../../../infra/roots.mjs';
import { mapRoleSessions } from '../role-sessions.mjs';
import { normalizeSession } from '../role-normalize.mjs';
import { checkRoleSession } from '../role-invariants.mjs';

/**
 * Derive the ISO week for a normalized role session from its latest activity timestamp,
 * falling back to transcript mtime (non-DB CLIs) or `now`.
 *
 * @param {{ cli: string, transcriptPath: string | null }} entry
 * @param {{ toolCalls?: Array<{ at?: string | null }>, ownerTurns?: Array<{ at?: string | null }> }} session
 * @param {number | Date} now
 */
function sessionWeek(entry, session, now) {
  let latestMs = NaN;
  /** @param {string | null | undefined} ts */
  const consider = ts => {
    if (typeof ts !== 'string' || !ts) return;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && (!Number.isFinite(latestMs) || ms > latestMs)) latestMs = ms;
  };
  for (const tc of session.toolCalls ?? []) consider(tc.at);
  for (const ot of session.ownerTurns ?? []) consider(ot.at);
  if (!Number.isFinite(latestMs) && entry.transcriptPath && entry.cli !== 'opencode') {
    const mtime = statSync(entry.transcriptPath, { throwIfNoEntry: false })?.mtimeMs;
    if (typeof mtime === 'number' && Number.isFinite(mtime)) latestMs = mtime;
  }
  return isoWeek(new Date(Number.isFinite(latestMs) ? latestMs : now));
}

export default {
  kind: 'role-invariants',
  /**
   * @param {{
   *   bank?: string,
   *   now?: number | Date,
   *   history?: Array<Record<string, any>>,
   *   claudeRoot?: string,
   *   opencodeDb?: string,
   *   agyRoot?: string,
   *   mapSessions?: typeof mapRoleSessions,
   *   normalize?: typeof normalizeSession,
   * }} [ctx]
   */
  collect({
    bank = BANK,
    now = Date.now(),
    history = [],
    claudeRoot,
    opencodeDb,
    agyRoot,
    mapSessions = mapRoleSessions,
    normalize = normalizeSession,
  } = {}) {
    const written = new Set(
      history
        .filter(r => r.kind === 'role-invariants')
        .map(r => r.key ?? KIND_TABLE['role-invariants'].key(r)),
    );
    const entries = mapSessions(bank, {
      ...(claudeRoot !== undefined && { claudeRoot }),
      ...(opencodeDb !== undefined && { opencodeDb }),
      ...(agyRoot !== undefined && { agyRoot }),
    });
    const curWeek = isoWeek(new Date(now));
    const out = [];
    for (const entry of entries) {
      const session = normalize(entry);
      if (!session) continue;
      const week = sessionWeek(entry, session, now);
      if (comparePeriods(week, curWeek) >= 0) continue;
      const checked = {
        kind: 'role-invariants',
        week,
        role: entry.role,
        cli: entry.cli,
        session: entry.sessionId,
        checked: true,
      };
      if (!written.has(KIND_TABLE['role-invariants'].key(checked))) out.push(checked);
      for (const v of checkRoleSession(session, { bank })) {
        const hit = {
          kind: 'role-invariants',
          week,
          role: entry.role,
          cli: entry.cli,
          session: entry.sessionId,
          invariant: v.invariant,
          evidence: v.evidence,
        };
        if (!written.has(KIND_TABLE['role-invariants'].key(hit))) out.push(hit);
      }
    }
    return out;
  },
};
