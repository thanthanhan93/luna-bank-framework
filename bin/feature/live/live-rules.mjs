// Server-side reader for Live Rules dashboard data from guard signals, role invariants, and review ledger events. Used by: bin/feature/live/serve.mjs.
import { statSync } from 'node:fs';
import { readGuards } from '../../entity/guard.mjs';
import { readSignals } from '../../entity/guard-signal.mjs';
import { readActions, FINDING_KINDS } from '../../entity/action-ledger.mjs';
import { projectList } from '../../entity/project.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { BANK } from '../../infra/roots.mjs';
import { today } from '../../infra/time.mjs';
import { mapRoleSessions } from '../audit/role-sessions.mjs';
import { normalizeSessionCached } from '../audit/role-normalize.mjs';
import { checkRoleSession } from '../audit/role-invariants.mjs';
import { invariantPrecisionGate } from '../audit/role-invariants-registry.mjs';
import { INVARIANT_GROUPS } from '../ui/core/live-rules.mjs';
import { readGraphifyUse, rulesWindowBounds } from './live-graphify-use.mjs';

export { rulesWindowBounds };

const VALID_FINDING_KINDS = new Set(/** @type {readonly string[]} */ (FINDING_KINDS));

/**
 * @param {{ transcriptPath: string | null, cli: string }} entry
 * @param {{ toolCalls?: Array<{ at?: string | null }>, ownerTurns?: Array<{ at?: string | null }> }} session
 */
function sessionLatestMs(entry, session) {
  let latestMs = NaN;
  /** @param {string | null | undefined} ts */
  const consider = (ts) => {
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
  return latestMs;
}

/**
 * @param {{ toolCalls?: Array<{ at?: string | null }>, ownerTurns?: Array<{ at?: string | null }> }} session
 * @param {number} evidence
 */
function hitEventMs(session, evidence) {
  const at = session.toolCalls?.[evidence]?.at ?? session.ownerTurns?.[evidence]?.at;
  const ms = typeof at === 'string' ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * @param {{
 *   bank?: string,
 *   win?: string,
 *   now?: number,
 *   mapSessions?: typeof mapRoleSessions,
 *   normalize?: typeof normalizeSessionCached,
 * }} [opts]
 */
export function readLiveRules({
  bank = BANK,
  win = 'today',
  now = Date.now(),
  mapSessions = mapRoleSessions,
  normalize = normalizeSessionCached,
} = {}) {
  const normWin = win === '7d' || win === '2w' || win === '1m' ? win : 'today';
  const { curStart, prevStart } = rulesWindowBounds(normWin, now);

  let guards = /** @type {ReturnType<typeof readGuards>} */ ([]);
  try { guards = readGuards(bank); } catch {}
  let signals = /** @type {ReturnType<typeof readSignals>} */ ([]);
  /**
   * One local day of slack for the local-date boundary: a signal file dated before the
   * previous window's start holds no row the loop keeps.
   */
  const signalsSinceDate = today(new Date(prevStart - DAY_MS));
  try { signals = readSignals(bank, { sinceDate: signalsSinceDate }); } catch {}

  /** @type {Map<string, { id: string, scope: string, defaultEffect: string, runs: number, fires: number, block: number, inject: number, errors: number, prevFires: number, prevBlock: number, prevInject: number, prevErrors: number }>} */
  const guardMap = new Map();
  for (const g of guards) {
    if (!guardMap.has(g.id)) {
      guardMap.set(g.id, {
        id: g.id,
        scope: g.scope,
        defaultEffect: String(g.fm?.effect || ''),
        runs: 0,
        fires: 0,
        block: 0,
        inject: 0,
        errors: 0,
        prevFires: 0,
        prevBlock: 0,
        prevInject: 0,
        prevErrors: 0,
      });
    }
  }

  let curGuardErrors = 0;
  let prevGuardErrors = 0;
  for (const r of signals) {
    const ms = Date.parse(r.ts);
    if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
    const isCur = ms >= curStart;
    if (!r.guard || r.guard === '-') continue;
    if (r.kind === 'error') {
      if (isCur) curGuardErrors++;
      else prevGuardErrors++;
    }
    let entry = guardMap.get(r.guard);
    if (!entry) {
      entry = {
        id: r.guard,
        scope: r.project || 'global',
        defaultEffect: '',
        runs: 0,
        fires: 0,
        block: 0,
        inject: 0,
        errors: 0,
        prevFires: 0,
        prevBlock: 0,
        prevInject: 0,
        prevErrors: 0,
      };
      guardMap.set(r.guard, entry);
    }
    const eff = r.effect === 'block' || r.effect === 'inject'
      ? r.effect
      : (entry.defaultEffect === 'block' || entry.defaultEffect === 'inject' ? entry.defaultEffect : 'inject');
    if (isCur) {
      if (r.kind === 'run') entry.runs++;
      else if (r.kind === 'fire') {
        entry.fires++;
        if (eff === 'block') entry.block++;
        else entry.inject++;
      } else if (r.kind === 'error') {
        entry.errors++;
      }
    } else if (r.kind === 'fire') {
      entry.prevFires++;
      if (eff === 'block') entry.prevBlock++;
      else entry.prevInject++;
    } else if (r.kind === 'error') {
      entry.prevErrors++;
    }
  }

  const guardRows = [...guardMap.values()].map((g) => ({
    id: g.id,
    scope: g.scope,
    effect: g.defaultEffect,
    runs: g.runs,
    fires: g.fires,
    block: g.block,
    inject: g.inject,
    errors: g.errors,
  }));
  const prevGuardSummary = {
    blocks: [...guardMap.values()].reduce((a, g) => a + g.prevBlock, 0),
    injects: [...guardMap.values()].reduce((a, g) => a + g.prevInject, 0),
    errors: prevGuardErrors,
    neverFiring: [...guardMap.values()].filter((g) => g.prevFires === 0).length,
  };

  /** @type {Record<string, number>} */
  const sessionsChecked = { lead: 0, dispatcher: 0, brainstormer: 0 };
  /** @type {Record<string, number>} */
  const violationsByInv = {};
  /** @type {Array<{ inv: string, role: string, evidence: number, detail: string, session: string, cli: string, ts: string }>} */
  const violations = [];
  let totalViolations = 0;
  let prevViolations = 0;
  let mergeWithoutApproval = 0;
  let prevMergeWithoutApproval = 0;

  let roleEntries = /** @type {ReturnType<typeof mapRoleSessions>} */ ([]);
  try { roleEntries = mapSessions(bank); } catch {}
  for (const entry of roleEntries) {
    if (entry.transcriptPath && entry.cli !== 'opencode') {
      const mtime = statSync(entry.transcriptPath, { throwIfNoEntry: false })?.mtimeMs;
      if (typeof mtime === 'number' && Number.isFinite(mtime) && mtime < prevStart) continue;
    }
    const session = normalize(entry);
    if (!session) continue;
    const ms = sessionLatestMs(entry, session);
    if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
    if (ms >= curStart && entry.role in sessionsChecked) sessionsChecked[entry.role]++;
    for (const h of checkRoleSession(session, { bank })) {
      const hitMs = hitEventMs(session, h.evidence) ?? ms;
      if (hitMs < prevStart || hitMs > now) continue;
      const isMerge = h.invariant === 'D11' || h.invariant === 'L9';
      if (hitMs < curStart) {
        prevViolations++;
        if (isMerge) prevMergeWithoutApproval++;
        continue;
      }
      totalViolations++;
      violationsByInv[h.invariant] = (violationsByInv[h.invariant] ?? 0) + 1;
      if (isMerge) mergeWithoutApproval++;
      violations.push({
        inv: h.invariant,
        role: entry.role,
        evidence: h.evidence,
        detail: h.detail,
        session: entry.sessionId,
        cli: entry.cli,
        ts: new Date(hitMs).toISOString(),
      });
    }
  }
  violations.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));

  /** @type {Record<string, number>} */
  const findingsByKind = {};
  let curFindingsTotal = 0;
  let curReviewCount = 0;
  let prevFindingsTotal = 0;
  let prevReviewCount = 0;

  for (const p of projectList(bank)) {
    const rows = readActions({ project: p, since: '62d', bank, now: new Date(now) });
    for (const r of rows) {
      if (r.action !== 'review') continue;
      const ms = Date.parse(r.t);
      if (!Number.isFinite(ms) || ms < prevStart || ms > now) continue;
      const fbk = r.meta?.findings_by_kind;
      const isCur = ms >= curStart;
      if (isCur) curReviewCount++;
      else prevReviewCount++;
      if (!fbk || typeof fbk !== 'object') continue;
      for (const [rawKind, rawN] of Object.entries(fbk)) {
        const count = Number(rawN);
        if (!Number.isFinite(count) || count <= 0) continue;
        const kind = VALID_FINDING_KINDS.has(rawKind) ? rawKind : 'other';
        if (isCur) {
          curFindingsTotal += count;
          findingsByKind[kind] = (findingsByKind[kind] ?? 0) + count;
        } else {
          prevFindingsTotal += count;
        }
      }
    }
  }

  let graphify = null;
  try {
    graphify = readGraphifyUse({ bank, win: normWin, now });
  } catch (err) {
    console.error(`live-rules: graphify-use failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    win: normWin,
    now,
    graphify,
    invariants: {
      sessionsChecked,
      byInv: violationsByInv,
      unreliable: INVARIANT_GROUPS.flatMap((g) => g.ids).filter((id) => !invariantPrecisionGate(id).meetsBar),
      total: totalViolations,
      prevTotal: prevViolations,
      mergeWithoutApproval,
      prevMergeWithoutApproval,
      violations: violations.slice(0, 100),
    },
    guards: {
      rows: guardRows,
      errors: curGuardErrors,
      prev: prevGuardSummary,
    },
    findings: {
      total: curFindingsTotal,
      reviews: curReviewCount,
      prevTotal: prevFindingsTotal,
      prevReviews: prevReviewCount,
      byKind: findingsByKind,
    },
  };
}
