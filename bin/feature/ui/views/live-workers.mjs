// Live Workers dashboard screen: session Gantt, CLI liveness, silent exits, idle worker age, and account quota. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, scrollBox, legend, cliLegend, cliC, gapTag, stb, ST, F } from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { hm } from '../core/live-tasks.mjs';
import { GANTT_SPAN_MIN, shapeLiveWorkers } from '../core/live-workers.mjs';
import { idleWorkersPanel } from './live-tasks.mjs';
import { renderQuotaPanel } from './live-quota.mjs';

/** @typedef {import('../core/live-workers.mjs').LiveWorkersPayload} LiveWorkersPayload */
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
 * @param {number} w
 * @param {GanttSession[]} sessions
 * @param {number} now
 */
function drawGantt(w, sessions, now) {
  if (!sessions.length) {
    return `<svg width="${w}" height="60" role="img" aria-label="Sessions Gantt"><text class="tick" x="${Math.round(w / 2)}" y="34" text-anchor="middle">No active or recent sessions in the last 4h 30m.</text></svg>`;
  }
  const gwBox = 150;
  const L0 = 190;
  const R0 = gwBox + 24;
  const iw = Math.max(80, w - L0 - R0);
  const span = GANTT_SPAN_MIN;
  /** @param {number} m */
  const X = (m) => L0 + (1 - m / span) * iw;
  const gx = L0 + iw + 20;
  const gw = gwBox - 46;
  const groups = [...new Set(sessions.map((s) => s.item || 'no item'))];
  const bh = 14;
  const rowH = 24;
  const gh = 20;
  let y = 24;
  let body = `<text class="tick" x="${gx}" y="12">context fill (needs G7)</text>`;

  for (const g of groups) {
    const ss = sessions.filter((s) => (s.item || 'no item') === g);
    body += `<text class="lab" x="4" y="${y + 14}" style="font-weight:650">${esc(g)}</text>`;
    y += gh;
    for (const s of ss) {
      const x1 = X(s.startMinAgo);
      const x2 = X(s.endMinAgo);
      const c = cliC(s.cli);
      const tip = `${s.id} ${s.role} on ${s.cli}${s.model ? ` (${s.model})` : ''}, ${s.durMin} min, ${s.state}`;
      body += `<text class="lab" x="14" y="${y + 11}">${esc(s.role)} <tspan class="tick">${esc(s.id.slice(0, 12))}</tspan></text>`;
      body += `<rect x="${x1}" y="${y}" width="${Math.max(2, x2 - x1)}" height="${bh}" rx="3" fill="${c}"${s.state === 'ended' || s.state === 'failed' ? ' fill-opacity=".45"' : ''} data-tip="${esc(tip)}"/>`;
      if (s.endMinAgo > 0) {
        body += `<rect x="${x2}" y="${y + 3}" width="${Math.max(2, X(0) - x2)}" height="${bh - 6}" rx="2" fill="none" stroke="var(--ink-3)" stroke-dasharray="3 3" data-tip="${esc(`${s.id} silent for ${s.idleMin} min (${s.state})`)}"/>`;
      }
      body += `<g data-tip="Context fill and compactions per session: needs G7"><rect x="${gx}" y="${y + 2}" width="${gw}" height="10" rx="3" fill="none" stroke="var(--ghost)" stroke-dasharray="3 3"/><text class="tick" x="${gx + gw + 6}" y="${y + 11}">–</text></g>`;
      y += rowH;
    }
    y += 4;
  }

  const d = new Date(now);
  const nowClk = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  let s = `<svg width="${w}" height="${y + 22}" role="img" aria-label="Sessions on a time axis">`;
  for (const m of [270, 240, 180, 120, 60, 0]) {
    const label = m === 0 ? `now ${nowClk}` : m === 270 ? '-4h 30m' : `-${hm(m)}`;
    const anchor = m === 270 ? 'start' : m === 0 ? 'end' : 'middle';
    s += `<line class="grid" x1="${X(m)}" x2="${X(m)}" y1="18" y2="${y}"/><text class="tick" x="${X(m)}" y="${y + 14}" text-anchor="${anchor}">${esc(label)}</text>`;
  }
  s += `<line class="base" x1="${gx - 10}" x2="${gx - 10}" y1="0" y2="${y}"/>`;
  return s + body + '</svg>';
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
  const shaped = shapeLiveWorkers({ files: ui.S.files, apiData: liveWorkersState.data, win, pjv });
  const vs = vsPreviousLabel(state);

  const kpis = kpiStrip([
    { l: 'Sessions alive', cur: shaped.counts.alive, prev: null, good: 'flat', f: F.n },
    { l: 'Sessions started', cur: shaped.counts.started, prev: shaped.counts.prevStarted, good: 'flat', f: F.n },
    { l: 'Silent exits', cur: shaped.counts.silentExits, prev: shaped.counts.prevSilentExits, good: 'down', f: F.n },
    { l: 'Idle >= 15 min', cur: shaped.counts.idle15, prev: null, good: 'down', f: F.n },
  ], vs);

  const ganttPanel = panel({
    id: 'workers-gantt',
    t: 'Sessions on a time axis, by item',
    span: 12,
    help: 'see who runs what and when, grouped by item; the dashed tail is time since its last event. Context fill column needs G7. Grain: State.',
    leg: `${cliLegend()}${legend([['silent since last event', 'var(--ink-3)', true], ['context fill (needs G7)', 'var(--ghost)', true]])}`,
    tools: `${gapTag('G7')}<span class="mute">Grain: State</span>`,
    draw: (w) => drawGantt(w, shaped.ganttSessions, shaped.now),
    table: () => [
      ['item', 'session', 'role', 'cli', 'model', 'state', 'minutes', 'context %'],
      ...shaped.ganttSessions.map((s) => [s.item, s.id, s.role, s.cli, s.model || '–', s.state, s.durMin, 'needs G7']),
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
    span: 3,
    help: 'tell at a glance whether one CLI is dying while the others run. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    html: livenessHtml,
    table: [['CLI', 'alive', 'idle', 'ended', 'failed'], ...shaped.livenessByCli.map((l) => [l.cli, l.alive.length, l.idle.length, l.ended.length, l.failed.length])],
  }, queue, { lens: state.lens });

  const silentRowsHtml = shaped.silentExits.length
    ? shaped.silentExits.map((s) => (
      `<div class="row"><i class="cliDot" style="background:${cliC(s.cli)}" data-tip="${esc(s.cli)}"></i><b style="width:68px;flex:none;overflow:hidden;text-overflow:ellipsis">${esc(s.item)}</b><span class="grow" title="${esc(s.lastSign)}">${esc(s.role)}: ${esc(s.lastSign)}</span><span class="mute">${esc(ageText(s.ageH))}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">None in this window.</span></div>';

  const silentPanel = panel({
    id: 'workers-silent',
    t: 'Silent exits',
    span: 3,
    help: 'catch workers that ended without worker_done (unit:done), so their item does not sit forever. Grain: Event.',
    tools: `<span class="mute">${shaped.silentExits.length} · Grain: Event</span>`,
    html: scrollBox([
      ['item', 'width:70px;flex:none'],
      ['role: last sign', 'flex:1'],
      ['when', 'text-align:right'],
    ], silentRowsHtml, 260),
    table: [['session', 'CLI', 'role', 'item', 'last sign', 'when'], ...shaped.silentExits.map((s) => [s.id, s.cli, s.role, s.item, s.lastSign, ageText(s.ageH)])],
  }, queue, { lens: state.lens });

  const idlePanel = idleWorkersPanel(shaped.idleWorkers, { id: 'workers-idle', span: 3, queue, lens: state.lens });
  const quota = renderQuotaPanel({ state, drawQueue: queue, span: 3 });

  return { say: shaped.say, html: kpis + ganttPanel + livenessPanel + silentPanel + idlePanel + quota.panelHtml };
}

registerScreen('live', 'workers', renderLiveWorkers);
