// Server-side reader for Live Curate dashboard data: in-flight run, run funnel, extractor batch times, and recent runs. Used by: bin/feature/live/serve.mjs.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from '../../entity/cache.mjs';
import { RUN_RE, runDate, runDir, runProject } from '../../entity/run.mjs';
import { readStatus, runState, STATES } from '../../entity/run-state.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { BANK } from '../../infra/roots.mjs';
import { readCurateCache } from '../audit/curate-cache.mjs';
import { readRunArtifacts } from '../../entity/curate-artifacts.mjs';

const WIN_DAYS = /** @type {Record<string, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });

/** @type {Record<string, 'extract' | 'ground' | 'draft' | 'write' | 'verify'>} */
const STEP_MAP = {
  extract: 'extract',
  validate: 'ground',
  grep: 'ground',
  inputs: 'ground',
  draft: 'draft',
  write: 'write',
  verify: 'verify',
  apply: 'verify',
  commit: 'verify',
};

/**
 * @param {string} step
 * @returns {'extract' | 'ground' | 'draft' | 'write' | 'verify'}
 */
function mapCurateStep(step) {
  return STEP_MAP[String(step || '').toLowerCase()] || 'extract';
}

/**
 * @param {string} root
 * @returns {string[]}
 */
function listRunDirs(root) {
  if (!existsSync(root)) return [];
  try {
    const entries = /** @type {import('node:fs').Dirent[]} */ (readdirSync(root, { withFileTypes: true }));
    return entries
      .filter((ent) => ent.isDirectory() && RUN_RE.test(ent.name))
      .map((ent) => ent.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * @param {string} bank
 * @param {string} runId
 * @param {Map<string, ReturnType<typeof readRunArtifacts>>} memo
 */
function getArtifacts(bank, runId, memo) {
  if (!memo.has(runId)) memo.set(runId, readRunArtifacts(runDir(bank, runId)));
  return /** @type {ReturnType<typeof readRunArtifacts>} */ (memo.get(runId));
}

/**
 * @param {string} bank
 * @param {Array<Record<string, any>>} rows
 * @param {Map<string, ReturnType<typeof readRunArtifacts>>} memo
 */
function summarizeRuns(bank, rows, memo) {
  let failed = 0;
  let spendUsd = 0;
  let accepted = 0;
  for (const r of rows) {
    const ok = r.state === STATES.ready || r.state === STATES.closed || r.state === 'ok';
    if (!ok) failed++;
    if (Number.isFinite(r.costUsd)) spendUsd += Number(r.costUsd);
    if (typeof r.run === 'string' && RUN_RE.test(r.run)) {
      accepted += getArtifacts(bank, r.run, memo).appliedCount;
    }
  }
  return {
    runs: rows.length,
    failed,
    spendUsd,
    accepted,
    acceptedPerRun: rows.length ? accepted / rows.length : null,
  };
}

/**
 * Read live curate state, funnel, extractor batch times, and windowed run history.
 *
 * @param {{ bank?: string, win?: string, now?: number }} [opts]
 */
export function readLiveCurate({ bank = BANK, win = 'today', now = Date.now() } = {}) {
  const normWin = win === '7d' || win === '2w' || win === '1m' ? win : 'today';
  const days = WIN_DAYS[normWin] ?? 1;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const curStart = d.getTime() - (days - 1) * DAY_MS;
  const prevStart = curStart - days * DAY_MS;

  const root = curateDir(bank);
  const cache = readCurateCache(bank, now);
  const latestByRun = /** @type {Map<string, Record<string, any>>} */ (new Map());
  for (const r of /** @type {Array<Record<string, any>>} */ (cache.runs || [])) {
    const prior = latestByRun.get(r.run);
    if (!prior || !(Number(prior.at) > Number(r.at))) latestByRun.set(r.run, r);
  }
  const allRuns = [...latestByRun.values()];

  const winRuns = allRuns
    .filter((r) => typeof r.at === 'number' && r.at >= curStart && r.at <= now)
    .sort((a, b) => Number(a.at) - Number(b.at));
  const prevRuns = allRuns
    .filter((r) => typeof r.at === 'number' && r.at >= prevStart && r.at < curStart);

  /** @type {Map<string, ReturnType<typeof readRunArtifacts>>} */
  const memo = new Map();
  const curSum = summarizeRuns(bank, winRuns, memo);
  const prevSum = prevRuns.length ? summarizeRuns(bank, prevRuns, memo) : null;

  const runDirs = listRunDirs(root);
  let inFlight = null;
  for (let i = runDirs.length - 1; i >= 0; i--) {
    const run = runDirs[i];
    const dir = join(root, run);
    if (runState(dir, now) !== STATES.running) continue;
    const status = readStatus(dir) || {};
    const step = String(status.step || 'extract');
    const startedAt = runDate(run)?.getTime() ?? (typeof status.at === 'number' ? status.at : null);
    inFlight = {
      run,
      project: String(status.project || runProject(run) || ''),
      step,
      stepKey: mapCurateStep(step),
      elapsedMs: startedAt != null ? Math.max(0, now - startedAt) : 0,
      costUsd: Number.isFinite(status.costUsd) ? Number(status.costUsd) : null,
      costUnknown: Number.isFinite(status.costUnknown) ? Number(status.costUnknown) : 0,
      startedAt,
      manual: Boolean(status.manual),
    };
    break;
  }

  const latestLogged = allRuns.length
    ? allRuns.slice().sort((a, b) => Number(b.at || 0) - Number(a.at || 0))[0]
    : null;
  let lastRun = latestLogged
    ? {
        run: String(latestLogged.run || ''),
        project: String(latestLogged.project || ''),
        state: String(latestLogged.state || ''),
        step: String(latestLogged.step || ''),
        class: String(latestLogged.class || ''),
        durationMs: Number.isFinite(latestLogged.durationMs) ? Number(latestLogged.durationMs) : null,
        costUsd: Number.isFinite(latestLogged.costUsd) ? Number(latestLogged.costUsd) : null,
        at: typeof latestLogged.at === 'number' ? latestLogged.at : null,
      }
    : null;
  if (!lastRun && runDirs.length) {
    const fallbackRun = runDirs[runDirs.length - 1];
    const dir = join(root, fallbackRun);
    const st = runState(dir, now);
    const status = readStatus(dir);
    if (st && st !== STATES.running) {
      lastRun = {
        run: fallbackRun,
        project: String(status?.project || runProject(fallbackRun) || ''),
        state: st,
        step: String(status?.step || ''),
        class: String(status?.class || ''),
        durationMs: null,
        costUsd: Number.isFinite(status?.costUsd) ? Number(status.costUsd) : null,
        at: typeof status?.at === 'number' ? status.at : null,
      };
    }
  }

  const targetRun = inFlight?.run || (runDirs.length ? runDirs[runDirs.length - 1] : lastRun?.run || null);
  const targetArtifacts = targetRun && RUN_RE.test(targetRun) ? getArtifacts(bank, targetRun, memo) : null;

  const notesWritten = targetArtifacts ? targetArtifacts.notesNew + targetArtifacts.notesUpdated : 0;
  const funnelUnits = targetArtifacts ? targetArtifacts.draftsNonSkip + notesWritten : 0;
  const funnelApplied = targetArtifacts ? targetArtifacts.appliedCount + notesWritten : 0;
  const funnel = targetArtifacts
    ? {
        run: targetRun,
        claims: targetArtifacts.claimsFact + targetArtifacts.claimsLesson,
        grouped: targetArtifacts.manifestTotal + targetArtifacts.draftsTotal,
        drafts: funnelUnits,
        applied: funnelApplied,
        committed: targetArtifacts.committed ? funnelApplied : 0,
      }
    : { run: null, claims: 0, grouped: 0, drafts: 0, applied: 0, committed: 0 };

  const batches = (targetArtifacts?.roles || [])
    .filter((rr) => rr.role === 'extractor')
    .map((rr, idx) => ({
      attempt: Number(rr.attempt ?? idx + 1),
      durationMs: Number.isFinite(rr.durationMs) ? Number(rr.durationMs) : 0,
      ok: Boolean(rr.ok),
      running: false,
    }));
  if (inFlight && inFlight.stepKey === 'extract') {
    batches.push({
      attempt: batches.length + 1,
      durationMs: inFlight.elapsedMs,
      ok: true,
      running: true,
    });
  }

  const runs = winRuns.slice(-30).map((r) => {
    const runId = String(r.run || '');
    const ok = r.state === STATES.ready || r.state === STATES.closed || r.state === 'ok';
    const applied = RUN_RE.test(runId) ? getArtifacts(bank, runId, memo).appliedCount : 0;
    return {
      run: runId,
      project: String(r.project || ''),
      state: String(r.state || ''),
      ok,
      step: String(r.step || ''),
      failClass: String(r.class || ''),
      durationMs: Number.isFinite(r.durationMs) ? Number(r.durationMs) : 0,
      costUsd: Number.isFinite(r.costUsd) ? Number(r.costUsd) : 0,
      applied,
      at: Number(r.at || 0),
    };
  });

  return {
    win: normWin,
    now,
    inFlight,
    lastRun,
    summary: {
      runs: curSum.runs,
      prevRuns: prevSum ? prevSum.runs : null,
      failed: curSum.failed,
      prevFailed: prevSum ? prevSum.failed : null,
      spendUsd: curSum.spendUsd,
      prevSpendUsd: prevSum ? prevSum.spendUsd : null,
      accepted: curSum.accepted,
      acceptedPerRun: curSum.acceptedPerRun,
      prevAcceptedPerRun: prevSum ? prevSum.acceptedPerRun : null,
    },
    funnel,
    batches,
    runs,
  };
}
