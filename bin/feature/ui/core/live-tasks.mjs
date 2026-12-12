// Pure shaper for Live Tasks screen: race track, idle workers, open PRs, and window merges. Used by: bin/feature/ui/views/live-tasks.mjs.
import { sc, rowName } from './files.mjs';

/** @typedef {import('./files.mjs').UiFile} UiFile */
/** @typedef {'today' | '7d'} TasksWindow */
/**
 * @typedef {{
 *   t: string,
 *   action: string,
 *   role?: string,
 *   cli?: string,
 *   detail?: string,
 *   meta?: Record<string, unknown>,
 * }} LedgerTaskEvent
 */
/**
 * @typedef {{
 *   project: string,
 *   item: string,
 *   key: string,
 *   title: string,
 *   pr: number,
 *   t: string,
 *   detail?: string,
 *   cli?: string,
 *   ownerApproved?: boolean,
 * }} MergeRecord
 */
/**
 * @typedef {{
 *   win: TasksWindow,
 *   now: number,
 *   byItem: Record<string, LedgerTaskEvent[]>,
 *   merges: MergeRecord[],
 * }} LiveTasksPayload
 */
/**
 * @typedef {{
 *   lane: 'lead' | 'implementer' | 'reviewer',
 *   startMin: number,
 *   endMin: number,
 *   kind: 'run' | 'silent' | 'x' | 'ok' | 'pr' | 'ci-red' | 'ci-green' | 'merge',
 *   label: string,
 * }} SwimlaneEntry
 */
/**
 * @typedef {{
 *   id: string,
 *   key: string,
 *   title: string,
 *   ph: number,
 *   ageMin: number | null,
 *   age: string,
 *   lagMin: number | null,
 *   st: 'ok' | 'watch' | 'act' | 'none',
 *   word: string,
 *   pr: number | null,
 *   ciState: string | null,
 *   cli: string,
 *   rounds: Array<{ cli: string, verdict: 'x' | 'ok' | null, status: 'live' | 'dead' | 'stuck' | 'done' }>,
 *   totalMin: number,
 *   t0Ms: number,
 *   tl: SwimlaneEntry[],
 *   reviewVerdicts: Array<'x' | 'ok'>,
 * }} ShapedTaskItem
 */
/** @typedef {{ id: string, item: string, role: string, cli: string, idleMin: number, liveness: string, stuck: boolean }} IdleWorkerRow */
/** @typedef {{ pr: number | null, key: string, title: string, ms: number, ageH: number, ownerApproved?: boolean }} MergedRow */

export const PHASES = /** @type {const} */ (['Dispatch', 'Implement', 'Review', 'PR/CI', 'Merge']);

/** @type {Record<string, ['ok' | 'watch' | 'act' | 'none', string, number]>} */
export const CI_DISPLAY = {
  failed: ['act', 'failed', 0],
  pending: ['watch', 'pending', 1],
  'no-run': ['none', 'no run', 2],
  green: ['ok', 'green', 3],
};

const DAY_MS = 86_400_000;
const MIN_PER_DAY = 1440;
export const IDLE_ALARM_MIN = 15;

/** @param {number | null | undefined} m */
export function hm(m) {
  if (m == null || !Number.isFinite(m)) return '–';
  const mins = Math.max(0, Math.round(m));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

/**
 * @param {string | null | undefined} pushAt
 * @param {string | null | undefined} greenAt
 */
export function formatPushToGreen(pushAt, greenAt) {
  if (!pushAt || !greenAt) return '–';
  const ms = Date.parse(greenAt) - Date.parse(pushAt);
  if (!Number.isFinite(ms) || ms < 0) return '–';
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

/**
 * @param {TasksWindow | string} win
 * @param {number} [now]
 */
export function windowBounds(win, now = Date.now()) {
  const days = win === '7d' ? 7 : 1;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const curStart = d.getTime() - (days - 1) * DAY_MS;
  const prevStart = curStart - days * DAY_MS;
  return { curStart, prevStart, winHours: days * 24 };
}

/** @param {string} p */
function itemIdFromPath(p) {
  const base = String(p || '').split('/').pop() || '';
  return base.replace(/\.md$/, '');
}

/**
 * @param {Record<string, unknown>} lead
 * @param {number} now
 */
function leadIdleMin(lead, now) {
  const startMs = Date.parse(String(lead.startedAt || ''));
  const lastActiveMs = lead.liveness === 'live'
    ? (typeof lead.lastProgressAt === 'number' ? lead.lastProgressAt : startMs)
    : Date.parse(String(lead.completedAt || '')) || startMs;
  return lastActiveMs > 0 ? Math.max(0, Math.round((now - lastActiveMs) / 60_000)) : 0;
}

export const TERMINAL_ORCA_STATES = new Set(['succeeded', 'failed', 'stopped', 'abandoned']);
const FINISHED_LIVENESS = new Set(['exited', 'dead']);

/**
 * @param {Record<string, unknown>} lead
 * @param {boolean} keepDead
 */
function isFinishedLead(lead, keepDead) {
  if (TERMINAL_ORCA_STATES.has(String(lead.state || ''))) return true;
  const liveness = String(lead.liveness || '');
  if (keepDead && liveness === 'dead') return false;
  return FINISHED_LIVENESS.has(liveness);
}

/**
 * @param {UiFile} f
 * @param {LedgerTaskEvent[]} events
 * @param {number} now
 * @returns {ShapedTaskItem}
 */
function shapeItem(f, events, now) {
  const id = itemIdFromPath(f.p);
  const key = f.key || rowName(f, false);
  const title = f.title || rowName(f, false);
  const leads = Array.isArray(f.workers?.leads) ? /** @type {Array<Record<string, any>>} */ (f.workers.leads) : [];
  const sorted = [...events].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));

  const t0Candidates = [
    ...sorted.map((e) => Date.parse(e.t)),
    ...leads.map((l) => Date.parse(String(l.startedAt || ''))),
  ].filter(Number.isFinite);
  const t0Ms = t0Candidates.length ? Math.min(...t0Candidates) : now;
  const totalMin = Math.max(10, Math.round((now - t0Ms) / 60_000));
  /** @param {number} ms */
  const toMin = (ms) => Math.max(0, Math.round((ms - t0Ms) / 60_000));

  const firstCommit = sorted.find((e) => e.action === 'commit' && Date.parse(e.t) >= t0Ms);
  const lagMin = firstCommit ? Math.max(0, Math.round((Date.parse(firstCommit.t) - t0Ms) / 60_000)) : null;

  const reviews = sorted.filter((e) => e.action === 'review');
  /** @type {Array<'x' | 'ok'>} */
  const reviewVerdicts = [];
  for (const r of reviews) {
    const v = r.meta?.verdict;
    if (v === 'APPROVE') reviewVerdicts.push('ok');
    else if (v === 'CHANGES') reviewVerdicts.push('x');
  }

  const implDispatches = sorted.filter((e) => e.action === 'dispatch' && (e.role === 'implementer' || /implement/i.test(e.detail || '')));
  const anyDead = leads.some((l) => l.liveness === 'dead');
  const anyLive = leads.some((l) => l.liveness === 'live');
  const primaryCli = String(
    implDispatches[implDispatches.length - 1]?.cli
    || leads[leads.length - 1]?.cli
    || sorted.find((e) => e.cli && e.cli !== '?')?.cli
    || 'claude',
  );

  const idleMin = (f.idle ?? 0) * MIN_PER_DAY;
  const stuck = Boolean(f.idleTier);
  const roundCount = Math.max(implDispatches.length, reviewVerdicts.length, anyLive || anyDead ? 1 : 0);
  /** @type {ShapedTaskItem['rounds']} */
  const rounds = [];
  for (let i = 0; i < roundCount; i++) {
    const cli = String(implDispatches[i]?.cli || primaryCli);
    const verdict = reviewVerdicts[i] ?? null;
    const isLast = i === roundCount - 1;
    const status = verdict ? 'done' : isLast && anyDead ? 'dead' : isLast && stuck ? 'stuck' : isLast && anyLive ? 'live' : 'done';
    rounds.push({ cli, verdict, status });
  }

  const ciState = f.ci?.state || null;
  const pr = f.pr ?? null;
  const latestVerdict = reviewVerdicts[reviewVerdicts.length - 1] ?? null;
  let ph = 0;
  if (f.state === 'done' || (pr != null && ciState === 'green' && latestVerdict === 'ok')) ph = 4;
  else if (pr != null) ph = 3;
  else if (reviews.length > 0 || f.status === 'review' || f.state === 'in review') ph = 2;
  else if (rounds.length > 0 || sorted.some((e) => e.action === 'commit') || leads.length > 0) ph = 1;

  const lastEventMs = sorted.length ? Date.parse(sorted[sorted.length - 1].t) : NaN;
  const ageMin = typeof f.idle === 'number' ? idleMin : (Number.isFinite(lastEventMs) ? Math.max(0, Math.round((now - lastEventMs) / 60_000)) : null);

  /** @type {'ok' | 'watch' | 'act' | 'none'} */
  let st = 'none';
  let word = String(f.status || f.state || 'open');
  if (ciState === 'failed') { st = 'act'; word = 'CI red'; }
  else if (anyDead) { st = 'act'; word = 'worker dead'; }
  else if (stuck) { st = 'act'; word = 'stuck'; }
  else if (ph === 4 && f.state !== 'done') { st = 'watch'; word = 'needs you'; }
  else if (ciState === 'pending') { st = 'watch'; word = 'CI pending'; }
  else if (anyLive) { st = 'ok'; word = 'moving'; }

  /** @type {SwimlaneEntry[]} */
  const tl = [];
  for (const l of leads) {
    const sMs = Date.parse(String(l.startedAt || ''));
    if (!Number.isFinite(sMs)) continue;
    const eMs = Date.parse(String(l.completedAt || '')) || now;
    const lane = l.role === 'reviewer' ? 'reviewer' : l.role === 'implementer' ? 'implementer' : 'lead';
    tl.push({
      lane,
      startMin: toMin(sMs),
      endMin: Math.max(toMin(sMs), toMin(eMs)),
      kind: l.liveness === 'dead' ? 'silent' : 'run',
      label: `${lane} ${l.cli || ''} ${String(l.dispatchId || '').slice(0, 10)}`.trim(),
    });
  }
  for (const e of sorted) {
    const ms = Date.parse(e.t);
    if (!Number.isFinite(ms)) continue;
    const m = toMin(ms);
    if (e.action === 'review') {
      const v = e.meta?.verdict;
      tl.push({ lane: 'reviewer', startMin: m, endMin: m, kind: v === 'APPROVE' ? 'ok' : 'x', label: String(v || 'review') });
    } else if (e.action === 'pr:open') {
      tl.push({ lane: 'lead', startMin: m, endMin: m, kind: 'pr', label: e.detail || (pr ? `PR #${pr}` : 'PR opened') });
    } else if (e.action === 'merge') {
      tl.push({ lane: 'lead', startMin: m, endMin: m, kind: 'merge', label: e.detail || 'merged' });
    } else if (!leads.length && (e.action === 'dispatch' || e.action === 'commit')) {
      const lane = e.role === 'reviewer' ? 'reviewer' : e.role === 'implementer' || e.action === 'commit' ? 'implementer' : 'lead';
      tl.push({ lane, startMin: m, endMin: Math.min(totalMin, m + 2), kind: 'run', label: `${e.action}${e.detail ? ': ' + e.detail.slice(0, 32) : ''}` });
    }
  }
  if (ciState === 'failed' || ciState === 'green') {
    const ciMs = Date.parse(String(f.ci?.at || f.ci?.greenAt || f.ci?.pushAt || ''));
    const m = Number.isFinite(ciMs) ? toMin(ciMs) : totalMin;
    tl.push({ lane: 'lead', startMin: m, endMin: m, kind: ciState === 'green' ? 'ci-green' : 'ci-red', label: `CI ${ciState}` });
  }

  return {
    id, key, title, ph, ageMin, age: hm(ageMin), lagMin, st, word, pr, ciState, cli: primaryCli,
    rounds, totalMin, t0Ms, tl, reviewVerdicts,
  };
}

/**
 * Lists unfinished leads; an item with no recorded lead sessions yields one `role: 'item'` row aged by its file's last change, unless `workersOnly` is set.
 * `keepDead` keeps a `dead` lead whose Orca state is not terminal.
 * `stuck`: a lead idle `IDLE_ALARM_MIN` minutes or more; an item row at an idle tier (`idle.amber_days` or more).
 * @param {UiFile[]} files
 * @param {number} [now]
 * @param {{ workersOnly?: boolean, keepDead?: boolean }} [opts]
 * @returns {IdleWorkerRow[]}
 */
export function buildIdleWorkers(files, now = Date.now(), { workersOnly = false, keepDead = false } = {}) {
  /** @type {IdleWorkerRow[]} */
  const idleWorkers = [];
  for (const f of files) {
    const key = f.key || rowName(f, false);
    const leads = Array.isArray(f.workers?.leads) ? /** @type {Array<Record<string, any>>} */ (f.workers.leads) : [];
    if (leads.length) {
      for (const l of leads) {
        if (isFinishedLead(l, keepDead)) continue;
        const idleMin = leadIdleMin(l, now);
        idleWorkers.push({
          id: String(l.dispatchId || key),
          item: key,
          role: String(l.role || 'lead'),
          cli: String(l.cli || '?'),
          idleMin,
          liveness: String(l.liveness || 'idle'),
          stuck: idleMin >= IDLE_ALARM_MIN,
        });
      }
    } else if (!workersOnly && typeof f.idle === 'number') {
      idleWorkers.push({ id: key, item: key, role: 'item', cli: '?', idleMin: f.idle * MIN_PER_DAY, liveness: 'idle', stuck: Boolean(f.idleTier) });
    }
  }
  idleWorkers.sort((a, b) => b.idleMin - a.idleMin);
  return idleWorkers;
}

/**
 * Merged PRs inside one window: ledger merges, then done files whose PR the ledger lacks.
 * @param {MergeRecord[]} merges
 * @param {Array<{ f: UiFile, ms: number }>} doneFiles
 * @param {(ms: number) => boolean} inWindow
 * @param {number} now
 * @returns {MergedRow[]}
 */
function mergedRows(merges, doneFiles, inWindow, now) {
  /** @type {MergedRow[]} */
  const rows = [];
  const seenPr = new Set();
  for (const m of merges) {
    const ms = Date.parse(m.t);
    if (!Number.isFinite(ms) || !inWindow(ms)) continue;
    seenPr.add(m.pr);
    rows.push({
      pr: m.pr,
      key: m.key || m.item || `PR #${m.pr}`,
      title: m.title || m.detail || `PR #${m.pr}`,
      ms,
      ageH: Math.max(0, (now - ms) / 3_600_000),
      ...(m.ownerApproved !== undefined ? { ownerApproved: m.ownerApproved } : {}),
    });
  }
  for (const { f, ms } of doneFiles) {
    if (!inWindow(ms) || f.pr == null || seenPr.has(f.pr)) continue;
    seenPr.add(f.pr);
    rows.push({ pr: f.pr, key: f.key || rowName(f, false), title: f.title || rowName(f, false), ms, ageH: Math.max(0, (now - ms) / 3_600_000) });
  }
  return rows;
}

/**
 * @param {{
 *   files?: UiFile[],
 *   apiData?: LiveTasksPayload | null,
 *   win?: TasksWindow | string,
 *   pjv?: string,
 *   now?: number,
 * }} [input]
 */
export function shapeLiveTasks({ files = [], apiData = null, win = 'today', pjv = '', now = Date.now() } = {}) {
  const safeWin = /** @type {TasksWindow} */ (win === '7d' ? '7d' : 'today');
  const { curStart, prevStart, winHours } = windowBounds(safeWin, now);
  const scoped = files.filter((f) => !pjv || sc(f) === pjv);

  const liveFiles = scoped.filter((f) => (
    f.state !== 'done'
    && !f.doneDate
    && (f.status === 'running' || f.status === 'review' || f.state === 'running' || f.state === 'in review' || (f.pr != null && f.ci != null))
  ));

  const items = liveFiles.map((f) => {
    const id = itemIdFromPath(f.p);
    const events = apiData?.byItem?.[id] || (f.key ? apiData?.byItem?.[f.key] : undefined) || [];
    return shapeItem(f, events, now);
  });
  const byKey = new Map(items.map((it) => [it.key, it]));

  const idleWorkers = buildIdleWorkers(liveFiles, now);

  const openPrFiles = scoped
    .filter((f) => f.pr != null && f.state !== 'done' && !f.doneDate && (f.status === 'review' || f.state === 'in review' || f.ci != null))
    .sort((a, b) => {
      const ra = a.ci?.state && CI_DISPLAY[a.ci.state] ? CI_DISPLAY[a.ci.state][2] : 4;
      const rb = b.ci?.state && CI_DISPLAY[b.ci.state] ? CI_DISPLAY[b.ci.state][2] : 4;
      return ra !== rb ? ra - rb : (a.pr || 0) - (b.pr || 0);
    });

  const openPrs = openPrFiles.map((f) => {
    const key = f.key || rowName(f, false);
    const title = f.title || rowName(f, false);
    const st = f.ci?.state || null;
    const [ciTone, ciWord] = (st && CI_DISPLAY[st]) || ['none', 'unknown'];
    const p2g = st === 'green' ? formatPushToGreen(f.ci?.pushAt, f.ci?.greenAt) : '–';
    const shaped = byKey.get(key);
    const verdicts = shaped?.reviewVerdicts || [];
    const lastV = verdicts[verdicts.length - 1];
    const reviewTone = /** @type {'ok' | 'act' | 'none'} */ (lastV === 'ok' ? 'ok' : lastV === 'x' ? 'act' : 'none');
    const reviewWord = lastV === 'ok' ? `approved · r${verdicts.length}` : lastV === 'x' ? `changes · r${verdicts.length}` : 'no review';
    let gate = 'review pending';
    if (st === 'failed') gate = 'CI failed';
    else if (st === 'pending') gate = 'CI pending';
    else if (st === 'no-run') gate = 'CI no run';
    else if (lastV === 'x') gate = 'changes requested';
    else if (st === 'green' && (lastV === 'ok' || !verdicts.length)) gate = 'your approval';
    return {
      pr: /** @type {number} */ (f.pr),
      key,
      title,
      ciState: st,
      ciTone,
      ciWord,
      p2g,
      reviewTone,
      reviewWord,
      ownerApproval: null,
      gate,
    };
  });

  const merges = (Array.isArray(apiData?.merges) ? apiData.merges : []).filter((m) => !pjv || m.project === pjv);
  const doneFiles = scoped
    .filter((f) => f.state === 'done' || f.doneDate)
    .map((f) => ({ f, ms: Date.parse(f.finishedAt || (f.doneDate ? `${f.doneDate}T12:00:00` : '')) }))
    .filter((d) => Number.isFinite(d.ms));
  /** @param {number} ms */
  const inCur = (ms) => ms >= curStart && ms <= now;
  /** @param {number} ms */
  const inPrev = (ms) => ms >= prevStart && ms < curStart;
  const doneRows = mergedRows(merges, doneFiles, inCur, now).sort((a, b) => b.ms - a.ms);
  const prevMergedCount = mergedRows(merges, doneFiles, inPrev, now).filter((d) => d.pr != null).length;
  const curDoneFiles = doneFiles.filter((d) => inCur(d.ms)).length;
  const prevDoneFiles = doneFiles.filter((d) => inPrev(d.ms)).length;

  const lags = items.map((i) => i.lagMin).filter((v) => v != null).sort((a, b) => a - b);
  const mid = Math.floor(lags.length / 2);
  const lagMed = lags.length ? (lags.length % 2 ? lags[mid] : (lags[mid - 1] + lags[mid]) / 2) : null;
  const stuck = items.filter((i) => i.st === 'act').length;
  const pending = openPrs.filter((p) => p.ciState === 'pending').length;
  const waitForYou = openPrs.filter((p) => p.gate === 'your approval').length;
  const mergedCount = doneRows.filter((d) => d.pr != null).length;

  const counts = {
    live: items.length,
    stuck,
    openPrs: openPrs.length,
    pending,
    waitForYou,
    merged: mergedCount,
    done: Math.max(curDoneFiles, doneRows.length),
    prevMerged: apiData ? prevMergedCount : null,
    prevDone: apiData ? prevDoneFiles : null,
    lagMed,
  };

  const parts = [];
  if (counts.live) parts.push(`${counts.live} item${counts.live === 1 ? '' : 's'} live`);
  if (stuck) parts.push(`${stuck} stuck`);
  if (openPrs.length) parts.push(`${openPrs.length} open PR${openPrs.length === 1 ? '' : 's'} (${pending} pending)`);
  const say = parts.length ? `${parts.join(', ')}.` : 'No live items or open PRs.';

  return {
    items,
    idleWorkers,
    openPrs,
    done: { rows: doneRows, winHours },
    counts,
    say,
  };
}
