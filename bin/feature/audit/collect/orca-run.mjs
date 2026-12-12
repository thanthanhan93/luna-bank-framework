// Collector for kind `orca-run`: one row per ended Orca run from first dispatch to PR merge (a drop and re-dispatch before the merge stay inside the run), backlog drop or backlog done. Used by: bin/feature/audit/collectors.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { actionLedgerDir, isPrMerge, parsePrMerge, readActions } from '../../../entity/action-ledger.mjs';
import { replaceRows } from '../../../entity/audit-history.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { projectList } from '../../../entity/project.mjs';
import { ROLES } from '../../../entity/role-map.mjs';
import { prCommitCount } from '../../../infra/gh.mjs';
import { project as repoProject } from '../../../infra/git.mjs';
import { opencodeDbPath } from '../../../infra/opencode-db.mjs';
import { ROOT } from '../../../infra/roots.mjs';
import { agyDir } from '../../../infra/roots.mjs';
import { userMessagesBySession as agyUserMessages } from '../../../source/agy-usage.mjs';
import { recentTranscripts } from '../../../source/claude.mjs';
import { userMessagesBySession as opencodeUserMessages } from '../../../source/opencode.mjs';

const ORCA_AUTO_PROMPT_RE = /^\s*(?:<USER_REQUEST>\s*)?(?:You have \d+ orchestration messages?\b|You are working inside Orca, a multi-agent IDE\.\s+You are a dispatched worker\.)/i;

/** @param {unknown} content */
const messageText = content => (typeof content === 'string'
  ? content
  : Array.isArray(content) ? content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n') : '');

/** @param {Record<string, unknown>} e */
const isRunEnd = e => isPrMerge(e) || e.action === 'backlog:drop' || e.action === 'backlog:done';

/**
 * Index of the event that ends the run begun at `from`: the first merge, drop or done, except that a drop is passed over when a merge follows it (drops and re-dispatches between first dispatch and merge belong to one run).
 * @param {Array<Record<string, any>>} events @param {number} from
 */
function runEndIndex(events, from) {
  const first = events.findIndex((e, i) => i > from && isRunEnd(e));
  if (first === -1 || events[first].action !== 'backlog:drop') return first;
  const merge = events.findIndex((e, i) => i > first && isPrMerge(e));
  return merge === -1 ? first : merge;
}

/**
 * @param {string} project
 * @param {string} bank
 */
function endedRunsForProject(project, bank) {
  if (!existsSync(actionLedgerDir(project, bank))) return [];
  /** @type {Map<string, Array<Record<string, any>>>} */
  const byItem = new Map();
  for (const row of readActions(/** @type {Parameters<typeof readActions>[0]} */ (/** @type {unknown} */ ({ project, bank })))) {
    if (typeof row.item !== 'string' || !row.item || row.item === '?') continue;
    if (!byItem.has(row.item)) byItem.set(row.item, []);
    /** @type {Array<Record<string, any>>} */ (byItem.get(row.item)).push(row);
  }
  const runs = [];
  for (const [item, events] of byItem) {
    const hIdx = events.findIndex(e => e.action === 'dispatch' && ROLES.includes(e.role));
    if (hIdx === -1) continue;
    const eIdx = runEndIndex(events, hIdx);
    if (eIdx === -1) continue;
    const handoff = events[hIdx], endEv = events[eIdx];
    const handoffMs = Date.parse(handoff.t), endedMs = Date.parse(endEv.t);
    if (!Number.isFinite(handoffMs) || !Number.isFinite(endedMs)) continue;
    const dispatcherSession = typeof handoff.session === 'string' && handoff.session ? handoff.session : null;
    const sessions = [...new Set(events.filter(e => {
      const ms = Date.parse(e.t);
      return Number.isFinite(ms) && ms >= handoffMs && ms <= endedMs && typeof e.session === 'string' && e.session && e.session !== dispatcherSession && ROLES.includes(e.role);
    }).map(e => e.session))];
    const end = isPrMerge(endEv) ? 'merge' : endEv.action === 'backlog:drop' ? 'drop' : 'done';
    runs.push({
      project, item, lead: handoff.actor || '?', cli: handoff.cli || '?',
      handoffAt: handoff.t, endedAt: endEv.t, end,
      pr: end === 'merge' ? parsePrMerge(endEv.detail) : null,
      sessions, dispatcherSession, handoffMs, endedMs,
    });
  }
  return runs;
}

/**
 * @param {number} sinceMs
 * @param {string[]} allSessions
 * @param {{ transcriptRoot?: string, opencodeDb: string | null, agyRoot: string | null }} opts
 */
function buildTranscriptLookup(sinceMs, allSessions, { transcriptRoot, opencodeDb, agyRoot }) {
  const bySession = new Map();
  for (const t of recentTranscripts(sinceMs, transcriptRoot)) {
    for (const id of [t.session_id, basename(t.transcript_path, '.jsonl')]) {
      if (!id) continue;
      if (!bySession.has(id)) bySession.set(id, new Set());
      bySession.get(id).add(t.transcript_path);
    }
  }
  const cache = new Map();
  /** @param {string} path */
  const claudeHumanTurnTimes = path => {
    if (cache.has(path)) return cache.get(path);
    /** @type {number[]} */
    const times = [];
    let raw = '';
    try { raw = readFileSync(path, 'utf8'); } catch {}
    for (const line of raw.split('\n')) {
      if (!line.includes('"human"')) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o?.type === 'user' && o?.origin?.kind === 'human') {
        if (ORCA_AUTO_PROMPT_RE.test(messageText(o.message?.content))) continue;
        const ms = Date.parse(o.timestamp);
        if (Number.isFinite(ms)) times.push(ms);
      }
    }
    cache.set(path, times);
    return times;
  };
  const nonClaudeTimes = new Map();
  /** @param {Map<string, Array<{ text: string, ms: number }>>} msgMap */
  const addFiltered = msgMap => {
    for (const [id, msgs] of msgMap) {
      nonClaudeTimes.set(id, msgs.filter(m => !ORCA_AUTO_PROMPT_RE.test(m.text)).map(m => m.ms));
    }
  };
  if (opencodeDb) addFiltered(opencodeUserMessages(allSessions, opencodeDb));
  if (agyRoot) addFiltered(agyUserMessages(allSessions, agyRoot));

  return (/** @type {string[]} */ sessions, /** @type {number} */ handoffMs, /** @type {number} */ endedMs) => {
    const claudePaths = new Set();
    const otherIds = new Set();
    for (const s of sessions) {
      for (const p of bySession.get(s) ?? []) claudePaths.add(p);
      if (nonClaudeTimes.has(s)) otherIds.add(s);
    }
    if (!claudePaths.size && !otherIds.size) return null;
    let total = 0;
    for (const p of claudePaths) for (const ms of claudeHumanTurnTimes(p)) if (ms >= handoffMs && ms <= endedMs) total++;
    for (const id of otherIds) for (const ms of nonClaudeTimes.get(id)) if (ms >= handoffMs && ms <= endedMs) total++;
    return total;
  };
}

export default {
  kind: 'orca-run',
  /** @param {{ bank?: string, history?: Array<Record<string, unknown>>, commitCount?: (pr: number, cwd: string) => number | null, repoRoot?: string, frameworkProject?: string, transcriptRoot?: string, opencodeDb?: string | null, agyRoot?: string | null }} [opts] */
  collect({ bank, history = [], commitCount = prCommitCount, repoRoot = ROOT, frameworkProject = repoProject(repoRoot), transcriptRoot, opencodeDb, agyRoot } = {}) {
    const stored = history.filter(r => r.kind === 'orca-run');
    const written = new Set(stored.map(r => r.key ?? KIND_TABLE['orca-run'].key(r)));
    const ended = projectList(/** @type {string} */ (bank)).flatMap(p => endedRunsForProject(p, /** @type {string} */ (bank)));
    const droppedKeys = new Set(stored.filter(r => r.end === 'drop').map(r => r.key ?? KIND_TABLE['orca-run'].key(r)));
    const merged = new Set(ended.filter(r => r.end === 'merge' && droppedKeys.has(KIND_TABLE['orca-run'].key(r))).map(r => KIND_TABLE['orca-run'].key(r)));
    if (merged.size) {
      replaceRows(/** @type {string} */ (bank), new Set([...merged].map(k => `orca-run\n${k}`)), []);
      for (const k of merged) written.delete(k);
    }
    const fresh = ended.filter(r => !written.has(KIND_TABLE['orca-run'].key(r)));
    if (!fresh.length) return [];
    const minMs = transcriptRoot ? 0 : Math.min(...fresh.map(r => r.handoffMs).filter(Number.isFinite));
    const allSessions = [...new Set(fresh.flatMap(r => (r.dispatcherSession ? [...r.sessions, r.dispatcherSession] : r.sessions)))];
    const resolvedOcDb = opencodeDb !== undefined ? opencodeDb : (transcriptRoot ? null : opencodeDbPath());
    const resolvedAgyRoot = agyRoot !== undefined ? agyRoot : (transcriptRoot ? null : agyDir());
    const countTurns = allSessions.length
      ? buildTranscriptLookup(Number.isFinite(minMs) ? minMs : 0, allSessions, { transcriptRoot, opencodeDb: resolvedOcDb, agyRoot: resolvedAgyRoot })
      : () => null;
    return fresh.map(({ handoffMs, endedMs, ...r }) => ({
      kind: 'orca-run',
      week: isoWeek(new Date(endedMs)),
      ...r,
      commits: r.pr !== null && r.project === frameworkProject ? commitCount(r.pr, repoRoot) : null,
      ownerTurns: countTurns(r.dispatcherSession ? [...r.sessions, r.dispatcherSession] : r.sessions, handoffMs, endedMs),
    }));
  },
};
