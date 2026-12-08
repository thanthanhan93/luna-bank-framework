// Live Workers dashboard screen: session Gantt, CLI liveness, silent exits, idle worker age, and account quota. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, scrollBox, legend, cliLegend, cliC, stb, ST, F } from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { hm } from '../core/live-tasks.mjs';
import { GANTT_SPAN_MIN, shapeLiveWorkers } from '../core/live-workers.mjs';
import { idleWorkersPanel } from './live-tasks.mjs';
import { renderQuotaPanel } from './live-quota.mjs';

/** @typedef {import('../core/live-workers.mjs').LiveWorkersPayload} LiveWorkersPayload */
/** @typedef {import('../core/live-workers.mjs').GanttRow} GanttRow */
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

/**
 * @param {number} w
 * @param {GanttRow[]} rows
 * @param {number} now
 */
function drawGantt(w, rows, now) {
  if (!rows.length) {
    return `<svg width="${w}" height="60" role="img" aria-label="Sessions Gantt"><text class="tick" x="${Math.round(w / 2)}" y="34" text-anchor="middle">No active or recent sessions in the last 4h 30m.</text></svg>`;
  }
  const L0 = 240;
  const R0 = 148;
  const iw = Math.max(80, w - L0 - R0);
  const fillX = L0 + iw + 10;
  const span = GANTT_SPAN_MIN;
  /** @param {number} m */
  const X = (m) => L0 + (1 - m / span) * iw;
  const bh = 14;
  const rowH = 24;
  const gh = 20;
  let y = 10;
  let body = '';

  /** @type {Map<string, GanttRow[]>} */
  const groups = new Map();
  for (const r of rows) {
    const list = groups.get(r.item);
    if (list) list.push(r);
    else groups.set(r.item, [r]);
  }

  for (const [item, groupRows] of groups) {
    const title = groupRows[0]?.itemTitle;
    const headerRaw = !title || item === 'no item'
      ? item
      : title.toUpperCase().startsWith(`${item.toUpperCase()} `)
        ? title
        : `${item} ${title}`;
    const headerText = truncateLabel(headerRaw, w - 12, 6.5);
    body += `<text class="lab" x="4" y="${y + 14}" style="font-weight:650">${esc(headerText)}</text>`;
    y += gh;
    for (const r of groupRows) {
      const rowText = truncateLabel(r.label, L0 - 22, 6.2);
      body += `<text class="lab" x="14" y="${y + 11}">${esc(rowText)}</text>`;
      for (const s of r.runs) {
        const x1 = X(s.startMinAgo);
        const x2 = X(s.endMinAgo);
        const c = cliC(s.cli);
        const tip = `${s.id} ${s.role} on ${s.cli}${s.model ? ` (${s.model})` : ''}, ${s.durMin} min, ${s.state}`;
        body += `<rect x="${x1}" y="${y}" width="${Math.max(2, x2 - x1)}" height="${bh}" rx="3" fill="${c}"${s.state === 'ended' || s.state === 'failed' ? ' fill-opacity=".45"' : ''} data-tip="${esc(tip)}"/>`;
      }
      const latest = r.runs[r.runs.length - 1];
      if (latest && latest.state !== 'live' && latest.endMinAgo > 0) {
        const lx2 = X(latest.endMinAgo);
        body += `<rect x="${lx2}" y="${y + 3}" width="${Math.max(2, X(0) - lx2)}" height="${bh - 6}" rx="2" fill="none" stroke="var(--ink-3)" stroke-dasharray="3 3" data-tip="${esc(`${latest.id} silent for ${latest.idleMin} min (${latest.state})`)}"/>`;
      }
      if (r.fill) {
        const compTxt = r.fill.compactions === 1 ? '1 compaction' : `${r.fill.compactions} compactions`;
        const fillTxt = truncateLabel(`${F.tok(r.fill.tokens)} · ${compTxt}`, R0 - 14, 6.2);
        const fillTip = `${F.tok(r.fill.tokens)} last-call context tokens, ${compTxt}`;
        body += `<text class="tick" x="${fillX}" y="${y + 11}" data-tip="${esc(fillTip)}">${esc(fillTxt)}</text>`;
      } else {
        body += `<text class="tick" x="${fillX}" y="${y + 11}" data-tip="no session id recorded yet (unit:done not written)">–</text>`;
      }
      y += rowH;
    }
    y += 4;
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

  let s = `<svg width="${w}" height="${y + 58}" role="img" aria-label="Sessions on a time axis">`;
  for (const t of ticks) {
    s += `<line class="grid" x1="${t.x}" x2="${t.x}" y1="4" y2="${y}"/>`;
    if (labelByMin.has(t.m)) {
      s += `<text class="tick" x="${t.x}" y="${y + 14}" text-anchor="${t.anchor}">${esc(t.label)}</text>`;
    }
  }
  s += `<rect x="12" y="${y + 24}" width="14" height="8" rx="2" fill="var(--c1)"/><text class="lab" x="32" y="${y + 32}">Bar = a session run (colour = CLI).</text>`;
  s += `<rect x="12" y="${y + 40}" width="14" height="8" rx="2" fill="none" stroke="var(--ink-3)" stroke-dasharray="3 3"/><text class="lab" x="32" y="${y + 48}">Dashed tail = silent since its last event.</text>`;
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

  const ganttPanel = panel({
    id: 'workers-gantt',
    t: 'Sessions on a time axis, by item',
    span: 12,
    help: 'see who runs what and when, grouped by item; the dashed tail is time since its last event; the right column shows last-call context tokens and compactions. Grain: State.',
    leg: cliLegend(),
    tools: '<span class="mute">Grain: State</span>',
    draw: (w) => drawGantt(w, shaped.ganttRows, shaped.now),
    table: () => [
      ['item', 'session', 'role', 'cli', 'model', 'state', 'minutes'],
      ...shaped.ganttSessions.map((s) => [s.item, s.id, s.role, s.cli, s.model || '–', s.state, s.durMin]),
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
