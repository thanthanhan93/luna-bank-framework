// Pure shaper for Live Overview screen: needs-you queue, since-last-visit deltas, CLI activity river, and area rows. Used by: bin/feature/ui/views/live-overview.mjs.
import { CLIS } from './charts.mjs';
import { aggregateLiveCost, freshnessState, needsYouLines } from './dashboard.mjs';
import { sc } from './files.mjs';
import { buildIdleWorkers, shapeLiveTasks } from './live-tasks.mjs';
import { FAILED_ORCA_STATES } from './live-workers.mjs';

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const WIN_DAYS = /** @type {Record<string, number>} */ ({ today: 1, '7d': 7, '2w': 14, '1m': 30 });

/** @param {number} ms */
function localDateKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * @param {string} win
 * @param {number} now
 */
function buildBuckets(win, now) {
  const days = WIN_DAYS[win] ?? 1;
  const base = new Date(now);
  base.setHours(0, 0, 0, 0);
  if (win === 'today') {
    const startMs = base.getTime();
    const curHour = new Date(now).getHours();
    const labels = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}:00`);
    return {
      n: 24,
      startMs,
      prevStartMs: startMs - DAY_MS,
      stepMs: HOUR_MS,
      labels,
      major: (/** @type {number} */ i) => i % 6 === 0,
      isFuture: (/** @type {number} */ i) => i > curHour,
    };
  }
  const startMs = base.getTime() - (days - 1) * DAY_MS;
  const labels = Array.from({ length: days }, (_, i) => {
    const d = new Date(startMs + i * DAY_MS);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const step = days <= 7 ? 1 : days <= 14 ? 2 : 5;
  return {
    n: days,
    startMs,
    prevStartMs: startMs - days * DAY_MS,
    stepMs: DAY_MS,
    labels,
    major: (/** @type {number} */ i) => i % step === 0,
    isFuture: () => false,
  };
}

/**
 * @param {number} ms
 * @param {ReturnType<typeof buildBuckets>} b
 */
function bucketIndex(ms, b) {
  if (!Number.isFinite(ms) || ms < b.startMs) return -1;
  const idx = Math.floor((ms - b.startMs) / b.stepMs);
  return idx >= 0 && idx < b.n ? idx : -1;
}

/**
 * @param {{
 *   files: any[],
 *   freshness: any,
 *   curate?: string,
 *   tasksShaped: ReturnType<typeof shapeLiveTasks>,
 *   questions: any[],
 *   guardSignals: any[],
 *   pjv: string,
 *   now: number,
 * }} opts
 */
function buildNeedsYou({ files, freshness, curate = '', tasksShaped, questions, guardSignals, pjv, now }) {
  /** @type {Array<{ lv: 'act' | 'watch', kind: string, msg: string, to: string, ageM: number, command?: string, runKind?: 'snapshot' | 'curate' }>} */
  const needs = [];

  const fr = freshnessState(freshness, now);
  for (const line of needsYouLines(fr)) {
    const entry = line.kind === 'snapshot' ? fr?.snapshot : fr?.curate;
    const ageM = entry?.ageMs != null ? Math.round(entry.ageMs / 60_000) : 60;
    needs.push({ lv: 'act', kind: 'Background run', msg: line.text, to: 'bank', ageM, command: line.command, runKind: line.kind });
  }

  if (curate) {
    needs.push({ lv: 'watch', kind: 'Curate notice', msg: curate, to: 'curate', ageM: 0 });
  }

  const liveFiles = files.filter((f) => (!pjv || sc(f) === pjv) && f.status === 'running');
  for (const w of buildIdleWorkers(liveFiles, now, { keepDead: true })) {
    if (w.liveness === 'dead') {
      needs.push({ lv: 'act', kind: 'Worker dead', msg: `${w.id} (${w.cli} ${w.role}) on ${w.item}`, to: 'workers', ageM: w.idleMin });
    } else if (w.idleMin >= 15) {
      needs.push({ lv: 'act', kind: 'Worker stuck', msg: `${w.id} (${w.cli} ${w.role}) idle on ${w.item}`, to: 'workers', ageM: w.idleMin });
    }
  }

  for (const pr of tasksShaped.openPrs) {
    if (pr.gate !== 'your approval') continue;
    needs.push({ lv: 'watch', kind: 'PR approval', msg: `PR #${pr.pr} (${pr.key}) waits for your merge OK`, to: 'tasks', ageM: 0 });
  }

  for (const q of questions) {
    if (pjv && q.proj && q.proj !== pjv) continue;
    const label = q.item || q.proj || 'Question';
    const text = q.q || q.question || q.text || 'waiting for answer';
    needs.push({ lv: 'watch', kind: 'Open question', msg: `${label}: ${text}`, to: 'tasks', ageM: 0 });
  }

  const todayStr = new Date(now).toISOString().slice(0, 10);
  const errSignals = guardSignals.filter((g) => g.kind === 'error' && (!g.date || g.date >= todayStr));
  for (const g of errSignals.slice(0, 3)) {
    needs.push({ lv: 'watch', kind: 'Guard error', msg: `${g.guard}: ${g.detail || 'error'}`, to: 'rules', ageM: 0 });
  }

  needs.sort((a, b) => (a.lv === b.lv ? b.ageM - a.ageM : a.lv === 'act' ? -1 : 1));
  return needs;
}

/**
 * @param {{
 *   ledgerRows: any[],
 *   dispatches: any[],
 *   idleMs: number,
 *   orcaErrors: any[],
 *   questions: any[],
 *   lastVisitMs: number | null,
 *   now: number,
 * }} opts
 */
function buildSince({ ledgerRows, dispatches, idleMs, orcaErrors, questions, lastVisitMs, now }) {
  const sinceMs = typeof lastVisitMs === 'number' && Number.isFinite(lastVisitMs) && lastVisitMs < now
    ? lastVisitMs
    : now - HOUR_MS;
  const counts = { merged: 0, viol: 0, silent: 0, err: 0, q: 0 };
  /** @type {Array<{ ms: number, glyph: string, label: string, kind: string }>} */
  const evs = [];

  for (const r of ledgerRows) {
    const ms = Date.parse(r.t);
    if (!Number.isFinite(ms) || ms <= sinceMs || ms > now) continue;
    if (r.isMerge) {
      counts.merged++;
      evs.push({ ms, glyph: '▲', label: r.detail || `${r.item || 'PR'} merged`, kind: 'merged' });
    } else if (r.action === 'violation') {
      counts.viol++;
      evs.push({ ms, glyph: '◆', label: `${r.role} ${r.detail || 'violation'}`, kind: 'viol' });
    }
  }

  const minSilentMs = idleMs > 0 ? idleMs : 10 * 60_000;
  for (const d of dispatches) {
    if (d.doneAt) continue;
    if (!FAILED_ORCA_STATES.has(String(d.orcaState || ''))) continue;
    const startMs = Date.parse(d.t);
    if (!Number.isFinite(startMs)) continue;
    const silentAt = startMs + minSilentMs;
    if (now >= silentAt && silentAt > sinceMs) {
      counts.silent++;
      evs.push({ ms: silentAt, glyph: '✖', label: `${d.session || d.dispatchId || d.role} (${d.cli}) silent`, kind: 'silent' });
    }
  }

  for (const e of orcaErrors) {
    const ms = Date.parse(e.ts);
    if (!Number.isFinite(ms) || ms <= sinceMs || ms > now) continue;
    counts.err++;
    evs.push({ ms, glyph: '!', label: `${e.class || 'error'}: ${e.error || ''}`.trim(), kind: 'err' });
  }

  for (const q of questions) {
    const ms = Date.parse(q.t || q.createdAt || '');
    if (Number.isFinite(ms) && ms > sinceMs && ms <= now) {
      counts.q++;
      evs.push({ ms, glyph: '?', label: `${q.item || q.proj || 'Question'}`, kind: 'q' });
    }
  }

  evs.sort((a, b) => a.ms - b.ms);
  return { sinceMs, now, counts, evs };
}

/**
 * @param {ReturnType<typeof buildBuckets>} b
 * @param {any[]} ledgerRows
 * @param {any[]} orcaErrors
 */
function buildRiver(b, ledgerRows, orcaErrors) {
  /** @type {Record<string, Array<Set<string>>>} */
  const sets = Object.fromEntries(CLIS.map((c) => [c, Array.from({ length: b.n }, () => new Set())]));
  const merged = Array(b.n).fill(0);
  const viol = Array(b.n).fill(0);
  const err = Array(b.n).fill(0);

  for (const r of ledgerRows) {
    const ms = Date.parse(r.t);
    const idx = bucketIndex(ms, b);
    if (idx < 0) continue;
    if (sets[r.cli]) sets[r.cli][idx].add(r.session || `${r.role}:${String(r.t).slice(0, 16)}`);
    if (r.isMerge) merged[idx]++;
    if (r.action === 'violation') viol[idx]++;
  }
  for (const e of orcaErrors) {
    const idx = bucketIndex(Date.parse(e.ts), b);
    if (idx >= 0) err[idx]++;
  }

  const lanes = CLIS.map((c) => ({
    cli: c,
    v: sets[c].map((s, i) => (b.isFuture(i) ? null : s.size)),
  }));
  const ev = [
    { key: 'merged', label: 'merged', c: 'var(--good)', v: merged },
    { key: 'viol', label: 'violations', c: 'var(--warn)', v: viol },
    { key: 'err', label: 'errors', c: 'var(--crit)', v: err },
  ];
  return { buckets: b, lanes, ev };
}

/**
 * @param {{
 *   b: ReturnType<typeof buildBuckets>,
 *   river: ReturnType<typeof buildRiver>,
 *   ledgerRows: any[],
 *   guardSignals: any[],
 *   orcaErrors: any[],
 *   curateRuns: any[],
 *   tasksShaped: ReturnType<typeof shapeLiveTasks>,
 *   costData: any,
 *   win: string,
 *   dirty: number,
 *   ahead: number | null,
 *   freshness: any,
 *   needs: ReturnType<typeof buildNeedsYou>,
 *   now: number,
 * }} opts
 */
function buildAreas({ b, river, ledgerRows, guardSignals, orcaErrors, curateRuns, tasksShaped, costData, win, dirty, ahead, freshness, needs, now }) {
  const inCur = (/** @type {number} */ ms) => ms >= b.startMs && ms <= now;
  const inPrev = (/** @type {number} */ ms) => ms >= b.prevStartMs && ms < b.startMs;

  const curMerges = river.ev[0].v.reduce((a, x) => a + x, 0);
  const prevMerges = ledgerRows.filter((r) => r.isMerge && inPrev(Date.parse(r.t))).length;
  const stuckTasks = tasksShaped.items.filter((it) => it.st === 'act').length;
  const waitPrs = tasksShaped.openPrs.filter((p) => p.gate === 'your approval').length;
  const taskSt = stuckTasks > 0 ? 'act' : waitPrs > 0 ? 'watch' : 'ok';
  const taskWorst = stuckTasks > 0
    ? `${stuckTasks} stuck item${stuckTasks > 1 ? 's' : ''}`
    : waitPrs > 0
      ? `${waitPrs} PR${waitPrs > 1 ? 's' : ''} wait for you`
      : 'all moving';

  const curSessions = new Set(ledgerRows.filter((r) => inCur(Date.parse(r.t)) && r.session).map((r) => r.session)).size;
  const prevSessions = new Set(ledgerRows.filter((r) => inPrev(Date.parse(r.t)) && r.session).map((r) => r.session)).size;
  const workerSpark = Array.from({ length: b.n }, (_, i) => river.lanes.reduce((s, l) => s + (l.v[i] ?? 0), 0));
  const deadW = needs.filter((n) => n.kind === 'Worker dead' || n.kind === 'Worker stuck').length;
  const workerSt = deadW > 0 ? 'act' : 'ok';
  const workerWorst = deadW > 0 ? `${deadW} worker${deadW > 1 ? 's' : ''} stuck/dead` : 'all healthy';

  const costWin = /** @type {'today' | '7d' | '2w' | '1m'} */ (win === '7d' || win === '2w' || win === '1m' ? win : 'today');
  const costAgg = costData ? aggregateLiveCost(costData, costWin, 'usd') : null;
  const missingRouter = (costData?.missing || []).includes('router-db');
  const costSt = !costAgg ? 'none' : missingRouter ? 'watch' : 'ok';
  const costWorst = !costAgg
    ? 'loading live session cost'
    : missingRouter
      ? 'partial (no router DB)'
      : `${costAgg.runningCount} running · ${costAgg.sessionCount} sessions`;

  const startDate = localDateKey(b.startMs);
  const endDate = localDateKey(now);
  const curGuardErrs = guardSignals.filter((g) => g.kind === 'error' && Boolean(g.date) && g.date >= startDate && g.date <= endDate).length;
  const curViol = river.ev[1].v.reduce((a, x) => a + x, 0) + curGuardErrs;
  const prevViol = ledgerRows.filter((r) => r.action === 'violation' && inPrev(Date.parse(r.t))).length;
  const rulesSt = curViol > 0 ? 'watch' : 'ok';
  const rulesWorst = curGuardErrs > 0 ? `${curGuardErrs} guard error${curGuardErrs > 1 ? 's' : ''}` : curViol > 0 ? `${curViol} violations` : 'none in window';

  const curErr = river.ev[2].v.reduce((a, x) => a + x, 0);
  const prevErr = orcaErrors.filter((e) => inPrev(Date.parse(e.ts))).length;
  const relSt = curErr > 0 ? 'act' : 'ok';
  const newestErr = orcaErrors
    .filter((e) => inCur(Date.parse(e.ts)))
    .reduce((best, e) => (!best || Date.parse(e.ts) > Date.parse(best.ts) ? e : best), null);
  const relWorst = newestErr ? `${newestErr.class}: ${newestErr.error}`.slice(0, 60) : 'no errors in window';

  const fr = freshnessState(freshness, now);
  const staleBg = (fr?.staleKinds.length || 0) > 0;
  const bankSt = dirty > 0 || (ahead ?? 0) > 0 || staleBg ? 'watch' : 'ok';
  const bankWorst = dirty > 0 ? `${dirty} dirty file${dirty > 1 ? 's' : ''}` : staleBg ? 'background run stale' : 'clean';

  const curCurate = curateRuns.filter((r) => inCur(r.at));
  const prevCurate = curateRuns.filter((r) => inPrev(r.at));
  const curCurateUsd = curCurate.reduce((s, r) => s + (r.costUsd || 0), 0);
  const prevCurateUsd = prevCurate.reduce((s, r) => s + (r.costUsd || 0), 0);
  const curateSpark = Array.from({ length: b.n }, () => 0);
  for (const r of curCurate) {
    const idx = bucketIndex(r.at, b);
    if (idx >= 0) curateSpark[idx] += r.costUsd || 0;
  }
  const lastCurate = curateRuns[curateRuns.length - 1];
  const curateSt = lastCurate?.state === 'failed' ? 'act' : fr?.curate.stale ? 'watch' : curCurate.length ? 'ok' : 'none';
  const curateWorst = lastCurate?.state === 'failed'
    ? `failed at ${lastCurate.step || 'run'}`
    : curCurate.length
      ? `${curCurate.length} run${curCurate.length > 1 ? 's' : ''} in window`
      : 'no runs in window';

  return [
    { id: 'tasks', name: 'Tasks', cur: curMerges, prev: prevMerges, good: /** @type {const} */ ('up'), unit: 'items done', fmt: /** @type {const} */ ('n'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (taskSt), sparkVals: river.ev[0].v, worst: taskWorst },
    { id: 'workers', name: 'Workers', cur: curSessions, prev: prevSessions, good: /** @type {const} */ ('flat'), unit: 'sessions', fmt: /** @type {const} */ ('n'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (workerSt), sparkVals: workerSpark, worst: workerWorst },
    { id: 'cost', name: 'Cost', cur: costAgg ? costAgg.totalUsd : null, prev: null, good: /** @type {const} */ ('down'), unit: 'USD', fmt: /** @type {const} */ ('usd'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (costSt), sparkVals: costAgg ? costAgg.series.values : [0, 0], worst: costWorst },
    { id: 'rules', name: 'Rules', cur: curViol, prev: prevViol, good: /** @type {const} */ ('down'), unit: 'violations', fmt: /** @type {const} */ ('n'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (rulesSt), sparkVals: river.ev[1].v, worst: rulesWorst },
    { id: 'reliability', name: 'Reliability', cur: curErr, prev: prevErr, good: /** @type {const} */ ('down'), unit: 'errors', fmt: /** @type {const} */ ('n'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (relSt), sparkVals: river.ev[2].v, worst: relWorst },
    { id: 'bank', name: 'Bank', cur: ahead ?? 0, prev: null, good: /** @type {const} */ ('down'), unit: 'commits ahead', fmt: /** @type {const} */ ('n'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (bankSt), sparkVals: [0, dirty, ahead ?? 0], worst: bankWorst },
    { id: 'curate', name: 'Curate', cur: curCurateUsd, prev: prevCurateUsd, good: /** @type {const} */ ('down'), unit: 'USD on curate', fmt: /** @type {const} */ ('usd'), st: /** @type {'act' | 'watch' | 'ok' | 'none'} */ (curateSt), sparkVals: curateSpark, worst: curateWorst },
  ];
}

/**
 * Shape Live Overview data for the dashboard renderer.
 *
 * @param {{
 *   files?: any[],
 *   freshness?: any,
 *   curate?: string,
 *   dirty?: number,
 *   ahead?: number | null,
 *   overviewData?: any,
 *   costData?: any,
 *   questions?: any[],
 *   win?: string,
 *   pjv?: string,
 *   lastVisitMs?: number | null,
 *   now?: number,
 * }} [opts]
 */
export function shapeLiveOverview({
  files = [],
  freshness = null,
  curate = '',
  dirty = 0,
  ahead = null,
  overviewData = null,
  costData = null,
  questions = [],
  win = 'today',
  pjv = '',
  lastVisitMs = null,
  now = Date.now(),
} = {}) {
  const b = buildBuckets(win, now);
  const ledgerRows = (Array.isArray(overviewData?.ledgerRows) ? overviewData.ledgerRows : [])
    .filter((/** @type {any} */ r) => !pjv || r.project === pjv);
  const dispatches = (Array.isArray(overviewData?.dispatches) ? overviewData.dispatches : [])
    .filter((/** @type {any} */ d) => !pjv || d.project === pjv);
  const guardSignals = (Array.isArray(overviewData?.guardSignals) ? overviewData.guardSignals : [])
    .filter((/** @type {any} */ g) => !pjv || g.project === pjv || g.project === 'global');
  const orcaErrors = (Array.isArray(overviewData?.orcaErrors) ? overviewData.orcaErrors : [])
    .filter((/** @type {any} */ e) => !pjv || e.project === pjv);
  const curateRuns = (Array.isArray(overviewData?.curateRuns) ? overviewData.curateRuns : [])
    .filter((/** @type {any} */ r) => !pjv || r.project === pjv);

  const taskWin = win === '7d' ? '7d' : 'today';
  const tasksShaped = shapeLiveTasks({ files, apiData: overviewData, win: taskWin, pjv, now });
  const needs = buildNeedsYou({ files, freshness, curate, tasksShaped, questions, guardSignals, pjv, now });
  const since = buildSince({
    ledgerRows,
    dispatches,
    idleMs: Number(overviewData?.idleMs) || 0,
    orcaErrors,
    questions,
    lastVisitMs,
    now,
  });
  const river = buildRiver(b, ledgerRows, orcaErrors);
  const areas = buildAreas({
    b,
    river,
    ledgerRows,
    guardSignals,
    orcaErrors,
    curateRuns,
    tasksShaped,
    costData,
    win,
    dirty,
    ahead,
    freshness,
    needs,
    now,
  });

  const actCount = needs.filter((n) => n.lv === 'act').length;
  const winTxt = win === 'today' ? 'today' : `in ${win}`;
  const say = `${actCount} things need you now. ${areas[0].cur} items done, ${areas[1].cur} sessions ${winTxt}.`;
  return { needs, since, river, areas, say };
}
