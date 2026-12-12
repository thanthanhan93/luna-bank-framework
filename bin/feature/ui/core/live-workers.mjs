// Pure shaper for Live Workers screen: per-item Gantt lanes, CLI liveness, silent exits, and idle workers. Used by: bin/feature/ui/views/live-workers.mjs.
import { sc, rowName } from './files.mjs';
import { buildIdleWorkers } from './live-tasks.mjs';

/** @typedef {import('./files.mjs').UiFile} UiFile */
/** @typedef {'today' | '7d' | '2w' | '1m'} WorkersWindow */
/**
 * @typedef {{
 *   t: string,
 *   project: string,
 *   item: string,
 *   key: string,
 *   role: string,
 *   cli: string,
 *   session?: string,
 *   childSession?: string,
 *   actor?: string,
 *   detail?: string,
 *   via?: string,
 *   dispatchId: string,
 *   doneAt: string | null,
 *   orcaState?: string,
 *   lastSign?: string,
 * }} WorkerDispatchRow
 */
/**
 * @typedef {{
 *   session: string,
 *   cli: string,
 *   tokens: number,
 *   compactions: number,
 * }} ContextFillRow
 */
/**
 * @typedef {{
 *   win: string,
 *   now: number,
 *   idleMs: number,
 *   dispatches: WorkerDispatchRow[],
 *   contextFill?: ContextFillRow[],
 * }} LiveWorkersPayload
 */
/**
 * @typedef {{
 *   id: string,
 *   item: string,
 *   itemTitle: string,
 *   role: string,
 *   cli: string,
 *   model: string,
 *   state: 'live' | 'idle' | 'ended' | 'failed' | 'done',
 *   startMinAgo: number,
 *   endMinAgo: number,
 *   durMin: number,
 *   idleMin: number,
 *   quiet: boolean,
 *   fill: { tokens: number, compactions: number } | null,
 *   noFill: string,
 * }} GanttSession
 */
/**
 * One lane per item: the lead sessions form the top track, every other role the unit track below.
 * @typedef {{
 *   item: string,
 *   itemTitle: string,
 *   lead: GanttSession[],
 *   units: GanttSession[],
 * }} GanttLane
 */

export const GANTT_SPAN_MIN = 270;
const DAY_MS = 86_400_000;
const DEFAULT_IDLE_MS = 15 * 60_000;
const IDLE_ALARM_MIN = 15;
const ITEM_ID_RE = /^([a-z]+-\d+)-(.+)$/i;
const KNOWN_CLIS = ['claude', 'opencode', 'agy'];
export const FAILED_ORCA_STATES = new Set(['failed', 'stopped']);
const TERMINAL_ORCA_STATES = new Set(['succeeded', 'failed', 'stopped', 'abandoned']);
const NO_FILL_ORCA = 'Orca exposes no session id while the worker runs; the id reaches the ledger at worker_done';
const NO_FILL_TRANSCRIPT = 'no transcript with a usage record found for this session yet';
const NO_FILL_NO_ID = 'no session id recorded for this dispatch';

/** @param {Record<string, any>} lead */
function classifyLeadState(lead) {
  const orcaState = String(lead.state || '');
  const liveness = String(lead.liveness || 'idle');
  if (FAILED_ORCA_STATES.has(orcaState)) return 'failed';
  if (liveness === 'live') return 'live';
  if (TERMINAL_ORCA_STATES.has(orcaState) || liveness === 'exited' || liveness === 'unverifiable' || liveness === 'dead') return 'ended';
  return 'idle';
}

/** @param {string | undefined} raw */
function normalizeCli(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.startsWith('claude')) return 'claude';
  if (s === 'opencode' || s === 'agy') return s;
  return raw || '?';
}

/**
 * @param {string} win
 * @param {number} [now]
 */
export function workersWindowBounds(win, now = Date.now()) {
  const days = win === '1m' ? 30 : win === '2w' ? 14 : win === '7d' ? 7 : 1;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  const curStart = d.getTime() - (days - 1) * DAY_MS;
  const prevStart = curStart - days * DAY_MS;
  const label = win === '1m' ? '1 month' : win === '2w' ? '2 weeks' : win === '7d' ? '7 days' : 'today';
  return { curStart, prevStart, label };
}

/**
 * @param {{
 *   files?: UiFile[],
 *   apiData?: LiveWorkersPayload | null,
 *   win?: WorkersWindow | string,
 *   pjv?: string,
 *   now?: number,
 * }} [input]
 */
export function shapeLiveWorkers({ files = [], apiData = null, win = 'today', pjv = '', now = Date.now() } = {}) {
  const { curStart, prevStart, label } = workersWindowBounds(win, now);
  const idleMs = Number(apiData?.idleMs) > 0 ? Number(apiData?.idleMs) : DEFAULT_IDLE_MS;
  const scoped = files.filter((f) => !pjv || sc(f) === pjv);
  /** @type {Map<string, string>} */
  const slugTitle = new Map();
  /**
   * An item id is `<key>-<title slug>`: a ledger row that carries the id splits into the item key and, when no file gives a title, the slug as words.
   * @param {string} item
   */
  const itemKey = (item) => {
    const m = ITEM_ID_RE.exec(item);
    if (!m) return item;
    const key = m[1].toUpperCase();
    if (!slugTitle.has(key)) slugTitle.set(key, m[2].replace(/-/g, ' '));
    return key;
  };
  /** @type {Map<string, string>} */
  const titleByKey = new Map();
  for (const f of scoped) {
    const title = typeof f.title === 'string' ? f.title.trim() : '';
    if (!title) continue;
    if (f.key) titleByKey.set(f.key, title);
    const rn = rowName(f, false);
    if (rn) {
      titleByKey.set(rn, title);
      titleByKey.set(itemKey(rn), title);
    }
  }
  /** @param {string} item */
  const titleOf = (item) => titleByKey.get(item) || slugTitle.get(item) || '';
  const liveFiles = scoped.filter((f) => (
    f.state !== 'done'
    && !f.doneDate
    && (f.status === 'running' || f.status === 'review' || f.state === 'running' || f.state === 'in review' || (Array.isArray(f.workers?.leads) && f.workers.leads.length > 0))
  ));

  const leadWorkers = buildIdleWorkers(liveFiles, now, { workersOnly: true });
  const idleById = new Map(leadWorkers.map((w) => [w.id, w.idleMin]));

  /** @type {Map<string, { id: string, item: string, role: string, cli: string, model: string, state: 'live' | 'idle' | 'ended' | 'failed' | 'done', startMs: number, endMs: number, idleMin: number }>} */
  const sessionMap = new Map();

  for (const f of liveFiles) {
    const key = itemKey(f.key || rowName(f, false));
    const leads = Array.isArray(f.workers?.leads) ? /** @type {Array<Record<string, any>>} */ (f.workers.leads) : [];
    for (const l of leads) {
      const id = String(l.dispatchId || `${key}-${l.role || 'lead'}`);
      const startMs = Date.parse(String(l.startedAt || ''));
      if (!Number.isFinite(startMs)) continue;
      const state = classifyLeadState(l);
      const rows = Array.isArray(l.rows) ? l.rows : [];
      const lastRowMs = rows.reduce((mx, r) => Math.max(mx, Date.parse(r?.t || '') || 0), 0);
      const completedMs = Date.parse(String(l.completedAt || ''));
      const endMs = state === 'live' ? now : (Number.isFinite(completedMs) ? completedMs : lastRowMs || startMs);
      sessionMap.set(id, {
        id,
        item: key,
        role: String(l.role || 'lead'),
        cli: normalizeCli(String(l.cli || '?')),
        model: String(l.modelShort || l.model || ''),
        state,
        startMs,
        endMs: Math.max(startMs, endMs),
        idleMin: idleById.get(id) ?? 0,
      });
    }
  }

  const dispatches = (Array.isArray(apiData?.dispatches) ? apiData.dispatches : [])
    .filter((d) => !pjv || d.project === pjv);

  let curStarted = 0;
  let prevStarted = 0;
  let prevSilentExits = 0;
  /** @type {Array<{ id: string, cli: string, role: string, item: string, title: string, lastSign: string, ageH: number, ms: number }>} */
  const silentExits = [];

  /** @type {Map<string, string>} */
  const childSessionById = new Map();
  /** @type {Map<string, string>} */
  const viaById = new Map();

  for (const d of dispatches) {
    const startMs = Date.parse(d.t);
    if (!Number.isFinite(startMs)) continue;
    if (startMs >= curStart && startMs <= now) curStarted++;
    else if (startMs >= prevStart && startMs < curStart) prevStarted++;

    const doneMs = d.doneAt ? Date.parse(d.doneAt) : NaN;
    const finished = Number.isFinite(doneMs) && doneMs >= startMs;
    const orcaState = String(d.orcaState || '');
    const subagentId = d.via === 'subagent' ? d.childSession || (d.session ? `${d.session}-${d.t}` : '') : '';
    const id = d.dispatchId || subagentId || d.session || `${d.item}-${d.t}`;
    if (d.childSession) childSessionById.set(id, d.childSession);
    if (!viaById.has(id)) viaById.set(id, d.via || '');
    const isAliveWorker = sessionMap.get(id)?.state === 'live';
    const running = isAliveWorker || (!finished && !TERMINAL_ORCA_STATES.has(orcaState) && (now - startMs) < idleMs);
    const cli = normalizeCli(d.cli);
    const item = itemKey(d.key || d.item || '–');

    if (d.via === 'orca' && !finished && !running) {
      if (startMs >= curStart && startMs <= now) {
        silentExits.push({
          id,
          cli,
          role: d.role || '?',
          item,
          title: titleOf(item),
          lastSign: d.lastSign || d.detail || 'no unit:done',
          ageH: Math.max(0, (now - startMs) / 3_600_000),
          ms: startMs,
        });
      } else if (startMs >= prevStart && startMs < curStart) {
        prevSilentExits++;
      }
    }

    const priorState = sessionMap.get(id)?.state;
    const resumed = !finished && running && (priorState === 'done' || priorState === 'ended') && d.via === 'subagent';
    if (!sessionMap.has(id) || resumed) {
      const state = finished ? 'done' : FAILED_ORCA_STATES.has(orcaState) ? 'failed' : running ? 'live' : 'ended';
      const endMs = finished ? doneMs : running ? now : Math.min(now, startMs + 60_000);
      sessionMap.set(id, {
        id,
        item,
        role: d.role || '?',
        cli,
        model: '',
        state,
        startMs,
        endMs: Math.max(startMs, endMs),
        idleMin: state === 'live' ? 0 : Math.max(0, Math.round((now - endMs) / 60_000)),
      });
    }
  }

  silentExits.sort((a, b) => b.ms - a.ms);
  const allSessions = [...sessionMap.values()];
  const idleWorkers = leadWorkers.filter((w) => {
    const st = sessionMap.get(w.id)?.state;
    return st === 'live' || st === 'idle';
  });
  if (!apiData) curStarted = allSessions.filter((s) => s.startMs >= curStart && s.startMs <= now).length;

  /** @type {Map<string, { tokens: number, compactions: number }>} */
  const fillBySession = new Map();
  for (const f of Array.isArray(apiData?.contextFill) ? apiData.contextFill : []) {
    if (f && typeof f.session === 'string' && typeof f.tokens === 'number') {
      fillBySession.set(f.session, { tokens: f.tokens, compactions: Number(f.compactions || 0) });
    }
  }

  const ganttCutoff = now - GANTT_SPAN_MIN * 60_000;
  /** @type {GanttSession[]} */
  const ganttSessions = allSessions
    .filter((s) => s.state === 'live' || s.state === 'idle' || s.endMs >= ganttCutoff || s.startMs >= ganttCutoff)
    .sort((a, b) => a.item.localeCompare(b.item) || a.startMs - b.startMs)
    .map((s) => {
      const item = s.item && s.item !== '–' ? s.item : 'no item';
      const itemTitle = item === 'no item' ? '' : titleOf(item);
      const startMinAgo = Math.min(GANTT_SPAN_MIN, Math.max(0, (now - s.startMs) / 60_000));
      const reachesNow = s.state === 'live' || s.state === 'idle';
      const endMinAgo = reachesNow ? 0 : Math.min(GANTT_SPAN_MIN, Math.max(0, (now - s.endMs) / 60_000));
      const childSession = childSessionById.get(s.id);
      const fill = (childSession && fillBySession.get(childSession)) || null;
      const noFill = fill ? '' : childSession ? NO_FILL_TRANSCRIPT : viaById.get(s.id) === 'orca' ? NO_FILL_ORCA : NO_FILL_NO_ID;
      return {
        id: s.id,
        item,
        itemTitle,
        role: s.role,
        cli: s.cli,
        model: s.model,
        state: s.state,
        startMinAgo: Math.max(endMinAgo + 1, startMinAgo),
        endMinAgo,
        durMin: Math.max(1, Math.round((s.endMs - s.startMs) / 60_000)),
        idleMin: s.idleMin,
        quiet: reachesNow && s.idleMin >= IDLE_ALARM_MIN,
        fill,
        noFill,
      };
    });

  /** @type {Map<string, GanttLane>} */
  const laneMap = new Map();
  for (const s of ganttSessions) {
    let lane = laneMap.get(s.item);
    if (!lane) laneMap.set(s.item, lane = { item: s.item, itemTitle: s.itemTitle, lead: [], units: [] });
    (s.role === 'lead' ? lane.lead : lane.units).push(s);
  }
  const lanes = [...laneMap.values()];
  /** @param {GanttLane} lane */
  const allEnded = (lane) => [...lane.lead, ...lane.units].every((s) => s.state === 'ended' || s.state === 'failed' || s.state === 'done');
  const ganttLanes = lanes.filter((l) => !allEnded(l));
  const finishedLanes = lanes.filter(allEnded);

  const activePool = allSessions.filter((s) => s.state === 'live' || s.endMs >= curStart);
  const livenessByCli = KNOWN_CLIS.map((cli) => {
    const ss = activePool.filter((s) => s.cli === cli);
    return {
      cli,
      alive: ss.filter((s) => s.state === 'live'),
      idle: ss.filter((s) => s.state === 'idle'),
      ended: ss.filter((s) => s.state === 'ended'),
      failed: ss.filter((s) => s.state === 'failed'),
    };
  });

  const aliveCount = allSessions.filter((s) => s.state === 'live').length;
  const idle15 = idleWorkers.filter((w) => w.idleMin >= IDLE_ALARM_MIN).length;
  const counts = {
    alive: aliveCount,
    started: curStarted,
    prevStarted: apiData ? prevStarted : null,
    silentExits: silentExits.length,
    prevSilentExits: apiData ? prevSilentExits : null,
    idle15,
  };

  const say = `${aliveCount} session${aliveCount === 1 ? '' : 's'} alive; ${silentExits.length} silent exit${silentExits.length === 1 ? '' : 's'} in ${label}.`;

  return {
    ganttSessions,
    ganttLanes,
    finishedLanes,
    livenessByCli,
    silentExits,
    idleWorkers,
    counts,
    now,
    say,
  };
}
