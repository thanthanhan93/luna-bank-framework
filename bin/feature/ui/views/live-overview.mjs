// Live Overview dashboard screen: needs you, since you last looked, who worked when, and area status rows. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import {
  panel, stb, scrollBox, spark, badge, legend, cliC, CLIS, ST, F,
} from '../core/charts.mjs';
import { vsPreviousLabel, windowLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { hm } from '../core/live-tasks.mjs';
import { shapeLiveOverview } from '../core/live-overview.mjs';

/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

const LAST_VISIT_KEY = 'bank-ui-overview-last-visit';
let sessionLastVisitMs = /** @type {number | null} */ (null);
let stampRead = false;

/** @returns {number | null} */
function getLastVisitMs() {
  if (!stampRead) {
    stampRead = true;
    try {
      const store = typeof window !== 'undefined' ? window.localStorage : null;
      const raw = store?.getItem?.(LAST_VISIT_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) sessionLastVisitMs = parsed;
    } catch {}
  }
  return sessionLastVisitMs;
}

/** @param {number} now */
function saveLastVisitMs(now) {
  try {
    const store = typeof window !== 'undefined' ? window.localStorage : null;
    store?.setItem?.(LAST_VISIT_KEY, String(now));
  } catch {}
}

/** @type {{ win: string | null, overviewData: any, costData: any, questions: any[], loading: boolean }} */
let liveOverviewState = { win: null, overviewData: null, costData: null, questions: [], loading: false };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveOverviewRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {{ overviewData?: any, costData?: any, questions?: any[] } | null} data
 * @param {string} [win]
 */
export function setLiveOverviewData(data, win = 'today') {
  liveOverviewState = {
    win,
    overviewData: data?.overviewData ?? null,
    costData: data?.costData ?? null,
    questions: Array.isArray(data?.questions) ? data.questions : [],
    loading: false,
  };
}

export function resetLiveOverviewData() {
  liveOverviewState = { win: null, overviewData: null, costData: null, questions: [], loading: false };
  sessionLastVisitMs = null;
  stampRead = false;
}

/** @param {number} ms */
function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveOverview>['since']} since
 */
function drawSinceTimeline(w, since) {
  const h = 76;
  const L0 = 8;
  const R0 = 8;
  const iw = Math.max(80, w - L0 - R0);
  const span = Math.max(60_000, since.now - since.sinceMs);
  /** @param {number} ms */
  const X = (ms) => L0 + Math.max(0, Math.min(1, (ms - since.sinceMs) / span)) * iw;

  let s = `<svg width="${w}" height="${h}" role="img" aria-label="Changes since last visit"><g transform="translate(0,26)"><line class="base" x1="${L0}" x2="${w - R0}" y1="30" y2="30"/>`;
  const ticks = [
    [hhmm(since.sinceMs), since.sinceMs, 'start'],
    [hhmm(since.sinceMs + span * 0.5), since.sinceMs + span * 0.5, 'middle'],
    ['now', since.now, 'end'],
  ];
  for (const [lbl, ms, an] of ticks) {
    const x = X(Number(ms));
    s += `<line class="base" x1="${x}" x2="${x}" y1="26" y2="34"/><text class="tick" x="${x}" y="${h - 30}" text-anchor="${an}">${esc(String(lbl))}</text>`;
  }
  /** @type {number[]} */
  const levels = [];
  for (const ev of since.evs) {
    const x = Math.round(X(ev.ms));
    let k = 0;
    while (levels[k] != null && x - levels[k] < 14) k++;
    levels[k] = x;
    const y = 24 - k * 13;
    const agoM = Math.max(0, Math.round((since.now - ev.ms) / 60_000));
    s += `<text x="${x}" y="${y}" text-anchor="middle" class="labb" data-tip="${esc(`${ev.label}, ${agoM}m ago`)}" style="cursor:default">${esc(ev.glyph)}</text>`;
  }
  return s + '</g></svg>';
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveOverview>['river']} river
 * @param {ReturnType<typeof shapeLiveOverview>['since']} since
 * @param {string} win
 */
function drawRiver(w, river, since, win) {
  const { buckets: b, lanes, ev } = river;
  if (!b.n) return '';
  const L0 = 88;
  const R0 = 12;
  const iw = Math.max(80, w - L0 - R0);
  const lh = 58;
  const eh = 16;
  const top = 6;
  const evTop = top;
  const laneTop = top + ev.length * (eh + 4) + 8;
  const h = laneTop + lanes.length * (lh + 8) + 20;
  /** @param {number} i */
  const X = (i) => L0 + (i * iw) / b.n;
  const bw = iw / b.n;
  const mx = Math.max(1, ...lanes.flatMap((l) => l.v.filter((v) => v != null)));

  let s = `<svg width="${w}" height="${h}" role="img" aria-label="CLI sessions and events over ${esc(win)}">`;
  ev.forEach((e, k) => {
    const y = evTop + k * (eh + 4);
    const m = Math.max(1, ...e.v);
    s += `<text class="lab" x="${L0 - 8}" y="${y + eh - 3}" text-anchor="end">${esc(e.label)}</text><line class="grid" x1="${L0}" x2="${L0 + iw}" y1="${y + eh}" y2="${y + eh}"/>`;
    e.v.forEach((v, i) => {
      if (!v) return;
      const hh = Math.max(2, (v / m) * eh);
      s += `<rect x="${X(i) + bw * 0.15}" y="${y + eh - hh}" width="${Math.max(1.5, bw * 0.7)}" height="${hh}" rx="1" fill="${e.c}" data-tip="${esc(`${e.label}, ${b.labels[i]}: ${v}`)}"/>`;
    });
  });

  lanes.forEach((l, k) => {
    const y0 = laneTop + k * (lh + 8);
    const base = y0 + lh;
    let d = '';
    let started = false;
    let lastI = 0;
    l.v.forEach((v, i) => {
      if (v == null) return;
      const x = X(i) + bw / 2;
      const y = base - (v / mx) * (lh - 4);
      d += (started ? 'L' : `M${X(i)},${base}L`) + `${x.toFixed(1)},${y.toFixed(1)}`;
      started = true;
      lastI = i;
    });
    if (started) d += `L${X(lastI + 1)},${base}Z`;
    const c = cliC(l.cli);
    s += `<text class="labb" x="${L0 - 8}" y="${y0 + lh / 2 + 4}" text-anchor="end">${esc(l.cli)}</text><line class="base" x1="${L0}" x2="${L0 + iw}" y1="${base}" y2="${base}"/>`;
    if (d) s += `<path d="${d}" fill="${c}" fill-opacity=".22" stroke="${c}" stroke-width="1.5"/>`;
    l.v.forEach((v, i) => {
      if (v == null) return;
      const x = X(i) + bw / 2;
      const y = base - (v / mx) * (lh - 4);
      s += `<circle cx="${x}" cy="${y}" r="${bw > 14 ? 3 : 2}" fill="${c}" stroke="var(--panel)" stroke-width="1"/><rect class="hit" x="${X(i)}" y="${y0}" width="${bw}" height="${lh}" data-tip="${esc(`${l.cli}, ${b.labels[i]}: ${v} sessions`)}"/>`;
    });
  });

  for (let i = 0; i < b.n; i++) {
    if (!b.major(i)) continue;
    const x = X(i);
    s += `<line x1="${x}" x2="${x}" y1="${laneTop - 4}" y2="${h - 18}" stroke="var(--grid)"/><text class="tick" x="${x + 3}" y="${h - 5}">${esc(b.labels[i])}</text>`;
  }

  if (win === 'today' && since.now >= b.startMs) {
    const totalMs = 24 * 3600_000;
    const xn = L0 + Math.min(1, (since.now - b.startMs) / totalMs) * iw;
    const xv = L0 + Math.max(0, Math.min(1, (since.sinceMs - b.startMs) / totalMs)) * iw;
    if (xn > xv) {
      s += `<rect x="${xv}" y="${top}" width="${xn - xv}" height="${h - top - 18}" fill="var(--accent)" opacity=".12" data-tip="Since you last looked (${hhmm(since.sinceMs)})"/>`;
    }
    s += `<line x1="${xn}" x2="${xn}" y1="${top}" y2="${h - 18}" stroke="var(--accent)" stroke-width="1.5"/><circle cx="${xn}" cy="${h - 18}" r="4" fill="var(--accent)"/><text class="tick" x="${xn - 4}" y="${h - 5}" text-anchor="end">now ${hhmm(since.now)}</text>`;
  }
  return s + '</svg>';
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveOverview({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win || 'today';
  const costWin = win === '7d' || win === '2w' || win === '1m' ? win : 'today';

  if (liveOverviewState.win !== win && !liveOverviewState.loading && typeof ui.api === 'function') {
    liveOverviewState = { ...liveOverviewState, win, loading: true };
    const safeJson = async (/** @type {string} */ url) => {
      try {
        const res = await ui.api(url);
        return res?.ok ? await res.json() : null;
      } catch {
        return null;
      }
    };
    Promise.all([
      safeJson(`/api/live-overview?win=${encodeURIComponent(win)}`),
      safeJson(`/api/live-cost?win=${encodeURIComponent(costWin)}`),
      safeJson('/api/questions'),
    ]).then(([overviewData, costData, qPayload]) => {
      liveOverviewState = {
        win,
        overviewData,
        costData,
        questions: Array.isArray(qPayload?.rows) ? qPayload.rows : [],
        loading: false,
      };
      saveLastVisitMs(Date.now());
      onDataReady();
    });
  }

  const pjv = ui.$?.('pj')?.value || '';
  const now = Number(liveOverviewState.overviewData?.now) || Number(liveOverviewState.costData?.now) || Date.now();
  const shaped = shapeLiveOverview({
    files: ui.S.files || [],
    freshness: ui.S.freshness || null,
    curate: ui.S.curate || '',
    dirty: ui.S.dirty || 0,
    ahead: ui.S.ahead ?? null,
    overviewData: liveOverviewState.overviewData,
    costData: liveOverviewState.costData,
    questions: liveOverviewState.questions,
    win,
    pjv,
    lastVisitMs: getLastVisitMs(),
    now,
  });

  const needsRows = shaped.needs.length
    ? shaped.needs.map((n) => (
      n.runKind
        ? `<div class="need need-run"><i class="sev ${esc(n.lv)}"></i><div style="min-width:0"><div>${stb(n.lv, n.lv)} <span class="k">${esc(n.kind)}</span></div><div class="m needs-you-text">${esc(n.msg)}</div><div class="needs-you-run-row"><code class="needs-you-cmd">${esc(n.command || '')}</code><span class="needs-you-status"></span><button type="button" class="btn btn-accent needs-you-run" data-run-kind="${esc(n.runKind)}">Run now</button></div></div><div class="age">${esc(hm(n.ageM))}<div class="agebar"><i style="width:${Math.min(100, (n.ageM / 60) * 100)}%"></i></div></div></div>`
        : `<a class="need" href="#live/${esc(n.to)}"><i class="sev ${esc(n.lv)}"></i><div style="min-width:0"><div>${stb(n.lv, n.lv)} <span class="k">${esc(n.kind)}</span></div><div class="m">${esc(n.msg)}</div></div><div class="age">${esc(hm(n.ageM))}<div class="agebar"><i style="width:${Math.min(100, (n.ageM / 60) * 100)}%"></i></div></div></a>`
    )).join('')
    : '<div class="row"><span class="mute">Nothing needs you right now.</span></div>';

  const needsPanel = panel({
    id: 'ov-needs',
    t: 'Needs you',
    span: 5,
    help: 'see what is waiting on you, oldest act first; click opens the screen that owns it. Grain: State.',
    tools: `<span class="mute">${shaped.needs.length} open</span>`,
    html: scrollBox([['severity, kind, message', 'flex:1'], ['age', '']], needsRows, 360),
  }, queue, { lens: state.lens });

  const c = shaped.since.counts;
  const sinceItems = [
    [c.merged, 'PRs merged', 0],
    [c.viol, 'violations', 1],
    [c.silent, 'silent exits', 1],
    [c.err, 'errors', 1],
    [c.q, 'new questions', 0],
  ];
  const sinceHeader = `<div class="deltas">${sinceItems.map(([v, l, bad]) => (
    `<div class="delta" data-tip="${esc(`${v} ${l} since ${hhmm(shaped.since.sinceMs)}`)}"><b class="${bad && Number(v) > 0 ? 'st-watch' : ''}">+${F.n(Number(v))}</b><span>${esc(String(l))}</span></div>`
  )).join('')}</div>`;

  const sincePanel = panel({
    id: 'ov-since',
    t: 'Since you last looked',
    span: 12,
    help: `catch up in one glance: only what changed after ${hhmm(shaped.since.sinceMs)}. Grain: Event.`,
    tools: `<span class="mute">${esc(`${hhmm(shaped.since.sinceMs)} to ${hhmm(shaped.since.now)}`)}</span>`,
    html: sinceHeader,
    draw: (w) => drawSinceTimeline(w, shaped.since),
    table: () => [
      ['Time', 'Kind', 'Detail'],
      ...(shaped.since.evs.length
        ? shaped.since.evs.map((e) => [hhmm(e.ms), e.kind, e.label])
        : [['–', '–', 'No events since last visit']]),
    ],
  }, queue, { lens: state.lens });

  const vs = vsPreviousLabel(state);
  const wLabel = windowLabel(state.win);
  const areasHtml = shaped.areas.map((a) => {
    const f = a.fmt === 'usd' ? F.usd : F.n;
    const stWord = a.st === 'none' ? 'no data' : ST[a.st][1];
    const dBadge = a.prev != null ? badge(a.cur ?? 0, a.prev, a.good, vs) : '';
    return `<a class="area-row" href="#live/${esc(a.id)}"><span class="nm">${esc(a.name)}</span>${stb(a.st, stWord)}<span class="num"><b>${esc(f(a.cur))}</b> ${dBadge}<small>${esc(`${a.unit}, ${wLabel}`)}</small></span>${spark(a.sparkVals, 'var(--seq-3)', 96, 26, a.st === 'none')}<span class="alert" title="${esc(a.worst)}">${esc(a.worst)}</span></a>`;
  }).join('');

  const areasPanel = panel({
    id: 'ov-areas',
    t: 'Each area',
    span: 12,
    help: 'spot which topic is in trouble and jump into it; one row per screen with its trend and worst issue. Grain: Rollup by window.',
    html: areasHtml,
  }, queue, { lens: state.lens });

  const riverPanel = panel({
    id: 'ov-river',
    t: 'Who worked when',
    span: 12,
    help: 'see how busy each CLI was across the window and where merges, violations and errors landed; flat lanes mean a CLI went quiet. Grain: Rollup by window.',
    leg: legend(/** @type {Array<[string, string]>} */ ([...CLIS.map((cli) => [`${cli} sessions`, cliC(cli)]), ['merged', 'var(--good)'], ['violations', 'var(--warn)'], ['errors', 'var(--crit)']])),
    draw: (w) => drawRiver(w, shaped.river, shaped.since, win),
    table: () => [
      ['Bucket', ...CLIS.map((cli) => `${cli} sessions`), ...shaped.river.ev.map((e) => e.label)],
      ...shaped.river.buckets.labels.map((lbl, i) => [
        lbl,
        ...shaped.river.lanes.map((l) => (l.v[i] == null ? '–' : String(l.v[i]))),
        ...shaped.river.ev.map((e) => String(e.v[i] ?? 0)),
      ]),
    ],
  }, queue, { lens: state.lens });

  return {
    say: shaped.say,
    html: `${needsPanel}<div class="s7 col">${sincePanel}${areasPanel}</div>${riverPanel}`,
  };
}

registerScreen('live', 'overview', renderLiveOverview);
