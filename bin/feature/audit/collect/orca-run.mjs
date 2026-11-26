// Collector for kind `orca-run`: one row per ended Orca run from handoff to merge or drop. Used by: bin/feature/audit/collectors.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { actionLedgerDir, readActions } from '../../../entity/action-ledger.mjs';
import { isoWeek } from '../../../entity/audit-history.mjs';
import { KIND_TABLE } from '../../../entity/audit-kinds.mjs';
import { projectList } from '../../../entity/project.mjs';
import { ROLES } from '../../../entity/role-map.mjs';
import { prCommitCount } from '../../../infra/gh.mjs';
import { project as repoProject } from '../../../infra/git.mjs';
import { ROOT } from '../../../infra/roots.mjs';
import { recentTranscripts } from '../../../source/claude.mjs';

const parsePr = detail => {
  const m = String(detail ?? '').match(/\bPR\s+(\d+)\b/i);
  return m ? Number(m[1]) : null;
};

function endedRunsForProject(project, bank) {
  if (!existsSync(actionLedgerDir(project, bank))) return [];
  const byItem = new Map();
  for (const row of readActions({ project, bank })) {
    if (typeof row.item !== 'string' || !row.item || row.item === '?') continue;
    if (!byItem.has(row.item)) byItem.set(row.item, []);
    byItem.get(row.item).push(row);
  }
  const runs = [];
  for (const [item, events] of byItem) {
    const hIdx = events.findIndex(e => e.action === 'dispatch' && e.role === 'lead');
    if (hIdx === -1) continue;
    const eIdx = events.findIndex((e, i) => i > hIdx && (e.action === 'merge' || e.action === 'backlog:drop'));
    if (eIdx === -1) continue;
    const handoff = events[hIdx], endEv = events[eIdx];
    const handoffMs = Date.parse(handoff.t), endedMs = Date.parse(endEv.t);
    if (!Number.isFinite(handoffMs) || !Number.isFinite(endedMs)) continue;
    const dispatcherSession = typeof handoff.session === 'string' && handoff.session ? handoff.session : null;
    const sessions = [...new Set(events.filter(e => {
      const ms = Date.parse(e.t);
      return Number.isFinite(ms) && ms >= handoffMs && ms <= endedMs && typeof e.session === 'string' && e.session && e.session !== dispatcherSession && ROLES.includes(e.role);
    }).map(e => e.session))];
    const end = endEv.action === 'merge' ? 'merge' : 'drop';
    runs.push({
      project, item, lead: handoff.actor || '?', cli: handoff.cli || '?',
      handoffAt: handoff.t, endedAt: endEv.t, end,
      pr: end === 'merge' ? parsePr(endEv.detail) : null,
      sessions, dispatcherSession, handoffMs, endedMs,
    });
  }
  return runs;
}

function buildTranscriptLookup(sinceMs, transcriptRoot) {
  const bySession = new Map();
  for (const t of recentTranscripts(sinceMs, transcriptRoot)) {
    for (const id of [t.session_id, basename(t.transcript_path, '.jsonl')]) {
      if (!id) continue;
      if (!bySession.has(id)) bySession.set(id, new Set());
      bySession.get(id).add(t.transcript_path);
    }
  }
  const cache = new Map();
  const humanTurnTimes = path => {
    if (cache.has(path)) return cache.get(path);
    const times = [];
    let raw = '';
    try { raw = readFileSync(path, 'utf8'); } catch {}
    for (const line of raw.split('\n')) {
      if (!line.includes('"human"')) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o?.type === 'user' && o?.origin?.kind === 'human') {
        const ms = Date.parse(o.timestamp);
        if (Number.isFinite(ms)) times.push(ms);
      }
    }
    cache.set(path, times);
    return times;
  };
  return (sessions, handoffMs, endedMs) => {
    const paths = new Set();
    for (const s of sessions) for (const p of bySession.get(s) ?? []) paths.add(p);
    if (!paths.size) return null;
    let total = 0;
    for (const p of paths) for (const ms of humanTurnTimes(p)) if (ms >= handoffMs && ms <= endedMs) total++;
    return total;
  };
}

export default {
  kind: 'orca-run',
  collect({ bank, history = [], commitCount = prCommitCount, repoRoot = ROOT, frameworkProject = repoProject(repoRoot), transcriptRoot } = {}) {
    const written = new Set(history.filter(r => r.kind === 'orca-run').map(r => r.key ?? KIND_TABLE['orca-run'].key(r)));
    const fresh = projectList(bank)
      .flatMap(p => endedRunsForProject(p, bank))
      .filter(r => !written.has(KIND_TABLE['orca-run'].key(r)));
    if (!fresh.length) return [];
    const minMs = transcriptRoot ? 0 : Math.min(...fresh.map(r => r.handoffMs).filter(Number.isFinite));
    const countTurns = fresh.some(r => r.sessions.length > 0 || r.dispatcherSession) ? buildTranscriptLookup(Number.isFinite(minMs) ? minMs : 0, transcriptRoot) : () => null;
    return fresh.map(({ handoffMs, endedMs, ...r }) => ({
      kind: 'orca-run',
      week: isoWeek(new Date(endedMs)),
      ...r,
      commits: r.pr !== null && r.project === frameworkProject ? commitCount(r.pr, repoRoot) : null,
      ownerTurns: countTurns(r.dispatcherSession ? [...r.sessions, r.dispatcherSession] : r.sessions, handoffMs, endedMs),
    }));
  },
};
