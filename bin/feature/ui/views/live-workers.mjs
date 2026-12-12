// Live Workers dashboard screen: per-item session Gantt, CLI liveness, silent exits, idle worker age, and account quota. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, scrollBox, legend, cliC, roleC, ROLES, stb, ST, F } from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { hm } from '../core/live-tasks.mjs';
import { GANTT_SPAN_MIN, shapeLiveWorkers } from '../core/live-workers.mjs';
import { idleWorkersPanel } from './live-tasks.mjs';
import { renderQuotaPanel } from './live-quota.mjs';

/** @typedef {import('../core/live-workers.mjs').LiveWorkersPayload} LiveWorkersPayload */
/** @typedef {import('../core/live-workers.mjs').GanttLane} GanttLane */
/** @typedef {import('../core/live-workers.mjs').GanttSession} GanttSession */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

/** @type {{ win: string | null, data: LiveWorkersPayload | null, loading: boolean, error: string | null }} */
let liveWorkersState = { win: null, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveWorkersRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {LiveWorkersPayload | null} data
 * @param {string} [win]
 */
export function setLiveWorkersData(data, win = 'today') {
  liveWorkersState = { win, data, loading: false, error: null };
}

export function resetLiveWorkersData() {
  liveWorkersState = { win: null, data: null, loading: false, error: null };
}

/** @param {number} ageH */
function ageText(ageH) {
  if (ageH < 1 / 60) return 'just now';
  if (ageH < 1) return `${Math.round(ageH * 60)}m ago`;
  if (ageH < 24) return `${Math.round(ageH)}h ago`;
  return `${Math.round(ageH / 24)}d ago`;
}

/**
 * @param {string} text
 * @param {number} maxPx
 * @param {number} [charPx]
 */
function truncateLabel(text, maxPx, charPx = 6.2) {
  const maxChars = Math.max(1, Math.floor(maxPx / charPx));
  if (text.length <= maxChars) return text;
  return maxChars <= 1 ? '…' : `${text.slice(0, maxChars - 1)}…`;
}

const GANTT_END_STATES = new Set(['ended', 'failed', 'done']);
const FINISHED_LABEL = `Finished in the last ${hm(GANTT_SPAN_MIN)}`;

const CTX_MIN_MAX = 300_000;
const CTX_STEP = 100_000;
const CTX_TICK_GAP_PX = 34;

/**
 * Shared token axis max: 300k, or the largest last-call context rounded up to 100k so a 1M-window session is not clamped.
 * @param {GanttLane[][]} laneGroups
 */
export function contextAxisMax(laneGroups) {
  let peak = 0;
  for (const lanes of laneGroups) for (const lane of lanes) for (const s of [...lane.lead, ...lane.units]) peak = Math.max(peak, s.fill?.tokens ?? 0);
  return Math.max(CTX_MIN_MAX, Math.ceil(peak / CTX_STEP) * CTX_STEP);
}

let finishedOpen = false;
let toggleBound = false;
let linkBound = false;

/** Hovering a bar or a context dot dims every other session's marks in the same chart. */
function bindSessionLink() {
  if (linkBound || typeof document === 'undefined' || !document.addEventListener) return;
  linkBound = true;
  document.addEventListener('mouseover', (e) => {
    const hit = /** @type {Element | null} */ (e.target)?.closest?.('[data-sid]');
    const svg = /** @type {Element | null} */ (e.target)?.closest?.('svg');
    document.querySelectorAll('svg .dim').forEach((n) => n.classList.remove('dim'));
    if (!hit || !svg) return;
    const sid = hit.getAttribute('data-sid');
    svg.querySelectorAll('[data-sid]').forEach((n) => { if (n.getAttribute('data-sid') !== sid) n.classList.add('dim'); });
  });
}

function bindFinishedToggle() {
  if (toggleBound || typeof document === 'undefined' || !document.addEventListener) return;
  toggleBound = true;
  document.addEventListener('toggle', (e) => {
    const t = /** @type {HTMLDetailsElement | null} */ (e.target);
    if (t?.matches?.('details.gfin')) finishedOpen = t.open;
  }, true);
}

/**
 * @param {string} id
 * @param {number} w
 * @param {GanttLane[]} lanes
 * @param {number} now
 * @param {{ running: boolean, maxT: number }} opts
 */
function drawLanes(id, w, lanes, now, { running, maxT }) {
  const narrow = w < 700;
  const compact = w < 454;
  const L0 = compact ? 84 : narrow ? 120 : 250;
  const GUT = compact ? 80 : 84;
  const CW = compact ? 150 : narrow ? 170 : 260;
  const AXW = CW - 92;
  const iw = Math.max(compact ? 60 : 80, w - L0 - GUT - CW);
  const colX = L0 + iw + GUT;
  /** @param {number} t */
  const TX = (t) => colX + 8 + (Math.min(t, maxT) / maxT) * AXW;
  /** @param {number} m */
  const X = (m) => L0 + (1 - m / GANTT_SPAN_MIN) * iw;
  const hatchId = `wk-hatch-${id}`;

  /** @param {GanttSession} s @param {number} y @param {number} h */
  const bar = (s, y, h) => {
    const x1 = X(s.startMinAgo);
    const x2 = X(s.endMinAgo);
    const wd = Math.max(3, x2 - x1);
    const faded = running && GANTT_END_STATES.has(s.state);
    const tip = `${s.id} ${s.role} on ${s.cli}${s.model ? ` (${s.model})` : ''}, ${s.durMin} min, ${s.state}${s.quiet ? `, idle ${s.idleMin} min` : ''}${s.fill ? ` · context ${F.tok(s.fill.tokens)}` : ''}`;
    let out = `<rect data-sid="${esc(s.id)}" x="${x1}" y="${y}" width="${wd}" height="${h}" rx="2" fill="${roleC(s.role)}"${faded ? ' fill-opacity=".5"' : ''} data-tip="${esc(tip)}"/>`;
    if (s.quiet) {
      const hw = Math.min(wd, (s.idleMin / GANTT_SPAN_MIN) * iw);
      out += `<rect data-sid="${esc(s.id)}" x="${x1 + wd - hw}" y="${y}" width="${hw}" height="${h}" fill="url(#${hatchId})" data-tip="${esc(`idle ${s.idleMin} min since its last event`)}"/>`;
      out += `<text class="tick" x="${x1 + wd + 4}" y="${y + h - 1}" style="fill:var(--serious);font-weight:600">idle ${esc(hm(s.idleMin))}</text>`;
    }
    return out;
  };

  /** @param {GanttLane} lane @param {number} cy */
  const contextStrip = (lane, cy) => {
    const sessions = [...lane.lead, ...lane.units];
    let out = `<line class="grid" x1="${TX(0)}" x2="${TX(maxT)}" y1="${cy}" y2="${cy}" style="stroke:var(--line)"/>`;
    for (const s of sessions.filter((x) => !x.fill)) {
      out += `<circle data-sid="${esc(s.id)}" cx="${TX(0) - 6}" cy="${cy}" r="3.5" fill="none" stroke="var(--ink-3)" stroke-width="1.2" data-tip="${esc(`${s.id} ${s.role}: no context data (${s.noFill || s.state})`)}"/>`;
    }
    const withFill = sessions.flatMap((x) => (x.fill ? [{ s: x, fill: x.fill }] : [])).sort((a, b) => a.fill.tokens - b.fill.tokens);
    for (const { s, fill } of withFill) {
      const cx = TX(fill.tokens);
      const compTxt = fill.compactions === 1 ? '1 compaction' : `${fill.compactions} compactions`;
      const tip = `${s.id} ${s.role}: ${F.tok(fill.tokens)} last-call context${fill.compactions > 0 ? `, ${compTxt}` : ''} (${s.state})`;
      const op = running && GANTT_END_STATES.has(s.state) ? ' fill-opacity=".5"' : '';
      if (fill.compactions > 0) out += `<circle data-sid="${esc(s.id)}" cx="${cx}" cy="${cy}" r="7.5" fill="none" stroke="var(--serious)" stroke-width="1.5"/>`;
      out += s.role === 'lead'
        ? `<rect data-sid="${esc(s.id)}" x="${cx - 5}" y="${cy - 5}" width="10" height="10" rx="1.5" fill="${roleC(s.role)}" stroke="var(--panel)" stroke-width="1"${op} data-tip="${esc(tip)}"/>`
        : `<circle data-sid="${esc(s.id)}" cx="${cx}" cy="${cy}" r="4.2" fill="${roleC(s.role)}" stroke="var(--panel)" stroke-width="1"${op} data-tip="${esc(tip)}"/>`;
    }
    const peak = withFill[withFill.length - 1];
    if (peak) {
      out += `<text class="tick" x="${TX(maxT) + 10}" y="${cy + 4}" style="fill:var(--ink-2)">${esc(F.tok(peak.fill.tokens))}</text>`;
      out += `<text class="tick" x="${TX(maxT) + 10}" y="${cy + 17}">${esc(truncateLabel(peak.s.role, CW - AXW - 18, 6.2))}</text>`;
    }
    return out;
  };

  let y = 22;
  let body = '';
  for (const lane of lanes) {
    const laneH = 46;
    const title = lane.itemTitle.toUpperCase().startsWith(`${lane.item.toUpperCase()} `) ? lane.itemTitle.slice(lane.item.length + 1) : lane.itemTitle;
    body += `<text class="lab" x="0" y="${y + 11}" style="font-weight:650" data-tip="${esc(lane.itemTitle ? `${lane.item} ${title}` : lane.item)}">${esc(truncateLabel(lane.item, L0 - 8, 6.5))}</text>`;
    if (title) body += `<text class="tick" x="0" y="${y + 27}">${esc(truncateLabel(title, L0 - 8, 6.2))}</text>`;
    for (const s of lane.lead) body += bar(s, y + 2, 14);
    for (const s of lane.units) body += bar(s, y + 22, 10);
    body += contextStrip(lane, y + 16);
    y += laneH;
    body += `<line class="grid" x1="0" x2="${w}" y1="${y - 2}" y2="${y - 2}"/>`;
  }

  const d = new Date(now);
  const nowClk = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const ticks = [270, 180, 120, 60, 0].map((m) => {
    const label = m === 0 ? `now ${nowClk}` : m === 270 ? '-4h 30m' : `-${hm(m)}`;
    const anchor = m === 270 ? 'start' : m === 0 ? 'end' : 'middle';
    const x = X(m);
    const tw = label.length * 6.2;
    const x0 = anchor === 'end' ? x - tw : anchor === 'middle' ? x - tw / 2 : x;
    return { m, label, anchor, x, x0, x1: x0 + tw };
  });
  /** @type {Array<{ x0: number, x1: number }>} */
  const placed = [];
  const labelByMin = new Map();
  for (const idx of [0, ticks.length - 1, 1, 2, 3]) {
    const t = ticks[idx];
    if (!placed.some((p) => t.x0 - 4 < p.x1 && t.x1 + 4 > p.x0)) {
      placed.push({ x0: t.x0, x1: t.x1 });
      labelByMin.set(t.m, t);
    }
  }

  let axis = '';
  for (const t of ticks) {
    axis += `<line class="grid" x1="${t.x}" x2="${t.x}" y1="14" y2="${y}"/>`;
    if (labelByMin.has(t.m)) axis += `<text class="tick" x="${t.x}" y="10" text-anchor="${t.anchor}">${esc(t.label)}</text>`;
  }
  const units = maxT / CTX_STEP;
  let every = units;
  for (let k = 1; k < units; k++) {
    if (units % k === 0 && (AXW * k) / units >= CTX_TICK_GAP_PX) {
      every = k;
      break;
    }
  }
  for (let t = 0; t <= maxT; t += every * CTX_STEP) {
    axis += `<line class="grid tgrid" x1="${TX(t)}" x2="${TX(t)}" y1="14" y2="${y}"/><text class="tick" x="${TX(t)}" y="10" text-anchor="middle">${t ? F.tok(t) : '0'}</text>`;
  }
  const defs = `<defs><pattern id="${hatchId}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="var(--panel)"/><line x1="0" y1="0" x2="0" y2="5" stroke="var(--serious)" stroke-width="2.5"/></pattern></defs>`;
  return `<svg width="${w}" height="${y + 4}" role="img" aria-label="Sessions on a time axis, one lane per item">${defs}${axis}${body}</svg>`;
}

/**
 * @param {number} w
 * @param {GanttLane[]} running
 * @param {GanttLane[]} finished
 * @param {number} now
 */
function drawGantt(w, running, finished, now) {
  if (!running.length && !finished.length) {
    return `<svg width="${w}" height="60" role="img" aria-label="Sessions Gantt"><text class="tick" x="${Math.round(w / 2)}" y="34" text-anchor="middle">No active or recent sessions in the last ${hm(GANTT_SPAN_MIN)}.</text></svg>`;
  }
  const maxT = contextAxisMax([running, finished]);
  const head = `<div class="mute" style="font-size:12px;margin:4px 0">Running · ${running.length} item${running.length === 1 ? '' : 's'}</div>`;
  const runSvg = running.length ? drawLanes('run', w, running, now, { running: true, maxT }) : '';
  const fin = finished.length
    ? `<details class="gfin"${finishedOpen ? ' open' : ''}><summary>${FINISHED_LABEL} · ${finished.length} item${finished.length === 1 ? '' : 's'}</summary>${drawLanes('fin', w, finished, now, { running: false, maxT })}</details>`
    : '';
  return head + runSvg + fin;
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveWorkers({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win || 'today';
  if (liveWorkersState.win !== win && !liveWorkersState.loading && typeof ui.api === 'function') {
    liveWorkersState = { win, data: liveWorkersState.data, loading: true, error: null };
    ui.api(`/api/live-workers?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveWorkersState = { win, data: await res.json(), loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveWorkersState = { win, data: liveWorkersState.data, loading: false, error: 'Failed to load live worker events.' };
        onDataReady();
      });
  }

  const pjv = ui.$?.('pj')?.value || '';
  const snapNow = liveWorkersState.data?.now;
  const now = typeof snapNow === 'number' && Number.isFinite(snapNow) && snapNow > 0 ? snapNow : Date.now();
  const shaped = shapeLiveWorkers({ files: ui.S.files, apiData: liveWorkersState.data, win, pjv, now });
  const vs = vsPreviousLabel(state);

  const kpis = kpiStrip([
    { l: 'Sessions alive', cur: shaped.counts.alive, prev: null, good: 'flat', f: F.n },
    { l: 'Sessions started', cur: shaped.counts.started, prev: shaped.counts.prevStarted, good: 'flat', f: F.n },
    { l: 'Silent exits', cur: shaped.counts.silentExits, prev: shaped.counts.prevSilentExits, good: 'down', f: F.n },
    { l: 'Idle >= 15 min', cur: shaped.counts.idle15, prev: null, good: 'down', f: F.n },
  ], vs);

  bindFinishedToggle();
  bindSessionLink();
  /** @type {Array<[string, string]>} */
  const ganttLegendItems = [...ROLES.map((r) => /** @type {[string, string]} */ ([r, roleC(r)])), ['other', 'var(--c-other)']];
  const ganttLegend = legend(ganttLegendItems)
    + '<div class="mute" style="font-size:11.5px;margin:-2px 0 6px">faded = ended, in a running lane · hatched = idle · right: last-call context of every session · ■ lead ● unit ◯ no data · orange ring = compacted</div>';
  const ganttPanel = panel({
    id: 'workers-gantt',
    t: 'Sessions on a time axis, by item',
    span: 12,
    help: 'see which items have a worker running now, which one has gone quiet, and how much context it holds. One lane per item: the lead on top, its units below. Bar colour is the role; the CLI is in the tooltip and the Table. Items whose sessions have all ended fold away. Grain: State.',
    leg: ganttLegend,
    tools: '<span class="mute">Grain: State</span>',
    draw: (w) => drawGantt(w, shaped.ganttLanes, shaped.finishedLanes, shaped.now),
    table: () => [
      ['item', 'session', 'role', 'cli', 'model', 'state', 'minutes', 'context tokens', 'compactions'],
      ...shaped.ganttSessions.map((s) => [s.item, s.id, s.role, s.cli, s.model || '–', s.state, s.durMin, s.fill?.tokens ?? '–', s.fill?.compactions ?? '–']),
    ],
  }, queue, { lens: state.lens });

  const livenessHtml = shaped.livenessByCli.map((l) => {
    const srcNote = l.cli === 'claude' ? 'from ledger / workers' : 'worker state';
    const dots = [
      ...l.alive.map((s) => `<i class="ud" style="background:${cliC(l.cli)}" data-tip="${esc(`${s.id} ${s.role}: alive`)}"></i>`),
      ...l.idle.map((s) => `<i class="ud" style="border:2px solid ${cliC(l.cli)}" data-tip="${esc(`${s.id} ${s.role}: idle ${s.idleMin}m`)}"></i>`),
      ...l.ended.map((s) => `<i class="ud" style="background:var(--c-other)" data-tip="${esc(`${s.id} ${s.role}: ended (no done signal)`)}"></i>`),
      ...l.failed.map((s) => `<i class="ud" style="background:var(--crit)" data-tip="${esc(`${s.id} ${s.role}: failed`)}"></i>`),
    ].join('');
    const failedTxt = l.failed.length ? stb('act', `${l.failed.length} failed`) : '0 failed';
    return `<div style="margin-bottom:12px"><div style="display:flex;align-items:center;gap:7px;margin-bottom:5px"><i class="cliDot" style="background:${cliC(l.cli)}"></i><b>${esc(l.cli)}</b><span class="mute" style="font-size:12px">${srcNote}</span></div><div class="unitdots">${dots || '<span class="mute">none</span>'}</div><div style="font-size:12px;color:var(--ink-2);margin-top:3px">${l.alive.length} alive, ${l.idle.length} idle, ${l.ended.length} ended, ${failedTxt}</div></div>`;
  }).join('') + legend([
    ['alive', 'var(--ink-2)'],
    ['idle (ring)', 'var(--ink-2)', false, '○'],
    ['ended (no done signal)', 'var(--c-other)'],
    ['failed', 'var(--crit)', false, ST.act[0]],
  ]) + '<div class="mute" style="font-size:11.5px;margin-top:6px">failed = Orca reported failed or stopped</div>';

  const livenessPanel = panel({
    id: 'workers-liveness',
    t: 'Liveness by CLI',
    span: 6,
    help: 'tell at a glance whether one CLI is dying while the others run. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    html: livenessHtml,
    table: [['CLI', 'alive', 'idle', 'ended', 'failed'], ...shaped.livenessByCli.map((l) => [l.cli, l.alive.length, l.idle.length, l.ended.length, l.failed.length])],
  }, queue, { lens: state.lens });

  const SILENT_COLS = {
    item: 'flex:3 1 0;min-width:0',
    role: 'width:96px;flex:none',
    cli: 'width:72px;flex:none',
    sign: 'flex:2 1 0;min-width:0',
    when: 'width:58px;flex:none;text-align:right',
  };
  const silentRowsHtml = shaped.silentExits.length
    ? shaped.silentExits.map((s) => (
      `<div class="row"><span style="${SILENT_COLS.item};overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-tip="${esc(s.title ? `${s.item} ${s.title}` : s.item)}"><b>${esc(s.item)}</b>${s.title ? ` <span class="mute">${esc(s.title)}</span>` : ''}</span><span style="${SILENT_COLS.role}"><i class="cliDot" style="background:${roleC(s.role)}"></i> ${esc(s.role)}</span><span style="${SILENT_COLS.cli}"><i class="cliDot" style="background:${cliC(s.cli)}"></i> ${esc(s.cli)}</span><span style="${SILENT_COLS.sign};overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-tip="${esc(s.lastSign)}">${esc(s.lastSign)}</span><span class="mute" style="${SILENT_COLS.when}">${esc(ageText(s.ageH))}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">None in this window.</span></div>';

  const silentPanel = panel({
    id: 'workers-silent',
    t: 'Silent exits',
    span: 6,
    help: 'catch workers that ended without worker_done (unit:done), so their item does not sit forever; re-dispatch the unit. Grain: Event.',
    tools: `<span class="mute">${shaped.silentExits.length} · Grain: Event</span>`,
    html: scrollBox([
      ['item', SILENT_COLS.item],
      ['role', SILENT_COLS.role],
      ['CLI', SILENT_COLS.cli],
      ['last sign', SILENT_COLS.sign],
      ['when', SILENT_COLS.when],
    ], silentRowsHtml, 260),
    table: [['session', 'item', 'title', 'role', 'CLI', 'last sign', 'when'], ...shaped.silentExits.map((s) => [s.id, s.item, s.title, s.role, s.cli, s.lastSign, ageText(s.ageH)])],
  }, queue, { lens: state.lens });

  const idlePanel = idleWorkersPanel(shaped.idleWorkers, {
    id: 'workers-idle',
    span: 6,
    queue,
    lens: state.lens,
    raceTrack: false,
  });
  const quota = renderQuotaPanel({ state, drawQueue: queue, span: 6 });

  return { say: shaped.say, html: kpis + ganttPanel + silentPanel + idlePanel + livenessPanel + quota.panelHtml };
}

registerScreen('live', 'workers', renderLiveWorkers);
