// Live Tasks dashboard screen: race track by phase, item swimlane drawer, idle workers, open PRs, and window merges. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, stb, scrollBox, tableHTML, legend, cliLegend, cliC, roleC, F } from '../core/charts.mjs';
import { vsPreviousLabel, registerScreen } from '../core/dashboard-shell.mjs';
import { PHASES, IDLE_ALARM_MIN, hm, shapeLiveTasks } from '../core/live-tasks.mjs';

/** @typedef {import('../core/live-tasks.mjs').LiveTasksPayload} LiveTasksPayload */
/** @typedef {import('../core/live-tasks.mjs').ShapedTaskItem} ShapedTaskItem */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

/** @type {{ win: 'today' | '7d' | null, data: LiveTasksPayload | null, loading: boolean, error: string | null }} */
let liveTasksState = { win: null, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};
/** @type {ShapedTaskItem[]} */
let lastItems = [];
let eventsBound = false;

/** @param {() => void} fn */
export function setLiveTasksRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {LiveTasksPayload | null} data
 * @param {'today' | '7d'} [win]
 */
export function setLiveTasksData(data, win = 'today') {
  liveTasksState = { win, data, loading: false, error: null };
}

export function resetLiveTasksData() {
  liveTasksState = { win: null, data: null, loading: false, error: null };
}

/** @param {number} ageH */
function ageText(ageH) {
  if (ageH < 1 / 60) return 'just now';
  if (ageH < 1) return `${Math.round(ageH * 60)}m ago`;
  if (ageH < 24) return `${Math.round(ageH)}h ago`;
  return `${Math.round(ageH / 24)}d ago`;
}

/** @param {ShapedTaskItem} it @param {number} p */
function phaseCell(it, p) {
  const cls = p < it.ph ? 'done' : p === it.ph ? 'cur' : 'todo';
  let mk = '';
  let cap = '';
  let tip = '';
  const xs = it.rounds.filter((r) => r.verdict === 'x').length;
  const oks = it.rounds.filter((r) => r.verdict === 'ok').length;
  if (p === 0) {
    mk = `<span class="rb" style="background:${roleC('lead')}"></span>`;
    cap = 'lead started';
    tip = `Lead dispatched ${hm(it.totalMin)} ago`;
  } else if (p === 1) {
    mk = it.rounds.map((r, i) => (
      `<span class="rb${r.status === 'live' ? ' live' : ''}${r.status === 'dead' || r.status === 'stuck' ? ' fade' : ''}" style="background:${cliC(r.cli)}" data-tip="${esc(`Implement round ${i + 1} on ${r.cli}`)}"></span>`
    )).join('');
    cap = it.rounds.length ? `${it.rounds.length} round${it.rounds.length > 1 ? 's' : ''}` : '';
    tip = `${it.rounds.length} implement rounds`;
  } else if (p === 2) {
    const verdicts = it.rounds.filter((r) => r.verdict);
    mk = verdicts.map((r, i) => (r.verdict === 'x'
      ? `<span class="vx" data-tip="${esc(`Review ${i + 1}: CHANGES`)}">✗</span>`
      : `<span class="vok" data-tip="${esc(`Review ${i + 1}: APPROVE`)}">✓</span>`)).join('');
    cap = verdicts.length ? `${xs ? `${xs} ✗ ` : ''}${oks ? `${oks} ✓` : ''}`.trim() : '';
    tip = `${verdicts.length} review verdicts`;
  } else if (p === 3) {
    const ciMark = it.ciState === 'failed'
      ? '<span class="ci red">CI ✖</span>'
      : it.ciState === 'green'
        ? '<span class="ci green">CI ✓</span>'
        : it.ciState === 'pending'
          ? '<span class="ci">CI …</span>'
          : it.ciState === 'no-run'
            ? '<span class="ci">CI ○</span>'
            : '';
    mk = (it.pr ? `<b style="font-size:11.5px">#${it.pr}</b>` : '') + ciMark;
    tip = it.pr ? `PR #${it.pr}` : 'no PR yet';
  } else if (p === 4 && p === it.ph) {
    mk = '<span class="vok" style="color:var(--warn-ink,var(--ink-2))">…</span>';
    cap = 'waits for you';
  }
  return `<div class="pc ${cls}"${tip ? ` data-tip="${esc(`${PHASES[p]}: ${tip}`)}"` : ''}><div class="mk">${mk}</div>${cap ? `<div class="cap">${esc(cap)}</div>` : ''}</div>`;
}

/** @param {ShapedTaskItem[]} items */
function raceTrackHtml(items) {
  if (!items.length) return '<div class="row"><span class="mute">No running or review items.</span></div>';
  const hd = `<div class="rtr hd"><div>item</div><div data-tip="Minutes from dispatch to the first commit">dispatch → 1st commit</div>${PHASES.map((p) => `<div>${esc(p)}</div>`).join('')}<div>time in phase, state</div></div>`;
  const rows = items.map((it) => {
    const lagTxt = it.lagMin != null ? `${it.lagMin}m` : '–';
    const lagBar = it.lagMin != null ? `<i style="width:${Math.min(60, it.lagMin * 2)}px;${it.lagMin > 15 ? 'background:var(--serious)' : ''}"></i>` : '';
    return `<div class="rtr" data-item="${esc(it.key)}" tabindex="0" role="button" aria-label="${esc(`Open timeline of ${it.key}`)}"><div class="itm"><b><i class="cliDot" style="background:${cliC(it.cli)}"></i>${esc(it.key)}</b><span title="${esc(it.title)}">${esc(it.title)}</span></div><div class="lagc"><span>${lagTxt}</span>${lagBar}</div>${PHASES.map((_, p) => phaseCell(it, p)).join('')}<div class="nowc"><b>${esc(it.age)}</b><span>${stb(it.st, it.word)}</span><span class="cap">in ${esc(PHASES[it.ph])}</span></div></div>`;
  }).join('');
  return `<div class="rt">${hd}${rows}</div>`;
}

/**
 * @param {number} totalMin
 * @param {number} [maxTicks]
 * @returns {Array<{ m: number, agoMin: number, anchor: 'start' | 'middle' | 'end', isNow: boolean }>}
 */
export function itemLaneTicks(totalMin, maxTicks = 5) {
  const T = Math.max(1, totalMin);
  const cap = Math.max(2, Math.min(5, maxTicks));
  const count = Math.min(cap, T < 10 ? 2 : T < 30 ? 3 : 5);
  return Array.from({ length: count }, (_, i) => {
    const m = Math.round((i * T) / (count - 1));
    const isNow = i === count - 1;
    return {
      m,
      agoMin: Math.max(0, T - m),
      anchor: i === 0 ? 'start' : isNow ? 'end' : 'middle',
      isNow,
    };
  });
}

/** @param {ShapedTaskItem} it @param {number} w */
function drawItemLanes(it, w) {
  const lanes = ['lead', 'implementer', 'reviewer'];
  const L0 = 96;
  const R0 = 16;
  const iw = Math.max(80, w - L0 - R0);
  const lh = 44;
  const top = 16;
  const h = top + lanes.length * lh + 30;
  const T = Math.max(1, it.totalMin);
  /** @param {number} m */
  const X = (m) => L0 + (m / T) * iw;
  const ticks = itemLaneTicks(T, iw < 260 ? 3 : 5);
  /** @param {number} m */
  const clk = (m) => {
    const d = new Date(it.t0Ms + m * 60_000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  let s = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(`${it.key} timeline`)}">`;
  for (const tk of ticks) {
    if (!tk.isNow) s += `<line class="grid" x1="${X(tk.m)}" x2="${X(tk.m)}" y1="${top}" y2="${top + lanes.length * lh}"/>`;
    const txt = tk.isNow ? `now ${clk(tk.m)}` : `-${hm(tk.agoMin)}`;
    s += `<text class="tick" x="${X(tk.m)}" y="${h - 8}" text-anchor="${tk.anchor}" data-tip="${esc(clk(tk.m))}">${esc(txt)}</text>`;
  }
  s += `<line x1="${X(T)}" x2="${X(T)}" y1="${top}" y2="${top + lanes.length * lh}" stroke="var(--accent)" stroke-dasharray="3 3"/>`;
  lanes.forEach((ln, j) => {
    const y = top + j * lh;
    s += `<text class="lab" x="${L0 - 10}" y="${y + lh / 2 + 4}" text-anchor="end">${ln}</text><line class="base" x1="${L0}" x2="${L0 + iw}" y1="${y + lh}" y2="${y + lh}"/>`;
  });
  for (const ev of it.tl) {
    const j = lanes.indexOf(ev.lane);
    if (j < 0) continue;
    const cy = top + j * lh + lh / 2;
    const tip = esc(`${ev.label}, ${clk(ev.startMin)}${ev.endMin > ev.startMin ? ` to ${clk(ev.endMin)} (${hm(ev.endMin - ev.startMin)})` : ''}`);
    const c = ev.lane === 'lead' ? roleC('lead') : ev.lane === 'reviewer' ? roleC('reviewer') : cliC(it.cli);
    if (ev.kind === 'run') {
      s += `<rect x="${X(ev.startMin)}" y="${cy - 8}" width="${Math.max(2, X(ev.endMin) - X(ev.startMin) - 1)}" height="16" rx="3" fill="${c}" ${ev.lane === 'lead' ? 'fill-opacity=".35"' : ''} data-tip="${tip}"/>`;
    } else if (ev.kind === 'silent') {
      s += `<rect x="${X(ev.startMin)}" y="${cy - 8}" width="${Math.max(2, X(ev.endMin) - X(ev.startMin))}" height="16" rx="3" fill="${c}" fill-opacity=".12" stroke="${c}" stroke-dasharray="3 3" data-tip="${tip}"/>`;
    } else {
      const mark = ev.kind === 'x' ? ['✗', 'var(--bad-ink)'] : ev.kind === 'ok' ? ['✓', 'var(--good-ink)'] : ev.kind === 'pr' ? ['PR', 'var(--ink)'] : ev.kind === 'ci-red' ? ['CI ✖', 'var(--bad-ink)'] : ev.kind === 'ci-green' ? ['CI ✓', 'var(--good-ink)'] : ['⇢ merge', 'var(--good-ink)'];
      const x = X(ev.startMin);
      s += `<line x1="${x}" x2="${x}" y1="${cy - 12}" y2="${cy + 12}" stroke="${mark[1]}" stroke-width="2"/><text class="labb" x="${x + (x > L0 + iw - 50 ? -4 : 4)}" y="${cy - 13}" text-anchor="${x > L0 + iw - 50 ? 'end' : 'start'}" style="fill:${mark[1]}" data-tip="${tip}">${mark[0]}</text>`;
    }
  }
  return s + '</svg>';
}

function ensureDrawerDom() {
  if (typeof document === 'undefined' || !document.body) return null;
  let scrim = document.getElementById('mon-scrim');
  let drawer = document.getElementById('mon-drawer');
  if (!scrim) {
    scrim = document.createElement('div');
    scrim.id = 'mon-scrim';
    scrim.className = 'mon-scrim';
    scrim.hidden = true;
    document.body.append(scrim);
  }
  if (!drawer) {
    drawer = document.createElement('aside');
    drawer.id = 'mon-drawer';
    drawer.className = 'mon-drawer';
    drawer.setAttribute('aria-label', 'Item timeline');
    drawer.hidden = true;
    document.body.append(drawer);
  }
  return { scrim, drawer };
}

/** @param {string} key */
export function openTaskDrawer(key) {
  const it = lastItems.find((x) => x.key === key);
  const dom = ensureDrawerDom();
  if (!it || !dom) return;
  const { scrim, drawer } = dom;
  const width = Math.min(680, (drawer.clientWidth || 640) - 40);
  const rows = [['lane', 'from', 'to', 'event'], ...it.tl.map((e) => [e.lane, hm(e.startMin), e.endMin > e.startMin ? hm(e.endMin) : '–', e.label])];
  drawer.innerHTML = `<button type="button" class="x" id="mon-dclose" aria-label="Close">✕</button><h2>${esc(it.key)} ${esc(it.title)}</h2><div class="sub">${stb(it.st, it.word)} in ${esc(PHASES[it.ph])} for ${esc(it.age)}; ${it.rounds.length} implement round${it.rounds.length === 1 ? '' : 's'}, ${hm(it.totalMin)} since dispatch</div>${legend([['lead', roleC('lead')], [`implementer on ${it.cli}`, cliC(it.cli)], ['reviewer', roleC('reviewer')], ['silent', 'var(--ink-3)', true]])}<div id="mon-dlanes">${drawItemLanes(it, width)}</div><div class="tbl" style="display:block;margin-top:10px;max-height:none;overflow-x:auto;overflow-y:visible">${tableHTML(rows)}</div>`;
  drawer.hidden = false;
  scrim.hidden = false;
  document.getElementById('mon-dclose')?.focus?.();
}

export function closeTaskDrawer() {
  if (typeof document === 'undefined') return;
  const drawer = document.getElementById('mon-drawer');
  const scrim = document.getElementById('mon-scrim');
  if (drawer) drawer.hidden = true;
  if (scrim) scrim.hidden = true;
}

function bindTaskEvents() {
  if (eventsBound || typeof document === 'undefined' || !document.addEventListener) return;
  eventsBound = true;
  document.addEventListener('click', (e) => {
    const t = /** @type {Element | null} */ (e.target);
    if (!t) return;
    if (t.closest?.('#mon-dclose') || t.id === 'mon-scrim') { closeTaskDrawer(); return; }
    const row = t.closest?.('.rtr[data-item]');
    if (row) { openTaskDrawer(/** @type {HTMLElement} */ (row).dataset.item || ''); return; }
    const idl = t.closest?.('.idl[data-item]');
    if (idl) {
      const key = /** @type {HTMLElement} */ (idl).dataset.item || '';
      for (const el of document.querySelectorAll?.('.rtr.pick') || []) el.classList.remove('pick');
      const target = [...(document.querySelectorAll?.('.rtr[data-item]') || [])].find((el) => /** @type {HTMLElement} */ (el).dataset.item === key);
      if (target) {
        target.classList.add('pick');
        target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTaskDrawer();
    if (e.key === 'Enter' && /** @type {Element | null} */ (e.target)?.matches?.('.rtr[data-item]')) {
      openTaskDrawer(/** @type {HTMLElement} */ (e.target).dataset.item || '');
    }
  });
}

/**
 * @param {import('../core/live-tasks.mjs').IdleWorkerRow[]} idleWorkers
 * @param {{ id?: string, span?: number, queue: PanelSpec[], lens: string, raceTrack?: boolean }} opts `raceTrack: false` drops the click-to-highlight hint on a screen with no race track.
 */
export function idleWorkersPanel(idleWorkers, { id = 'tasks-idle', span = 5, queue, lens, raceTrack = true }) {
  const mxIdle = Math.max(30, ...idleWorkers.map((w) => w.idleMin));
  const idleRowsHtml = idleWorkers.length
    ? idleWorkers.map((w) => (
      `<div class="idl" data-item="${esc(w.item)}" data-tip="${esc(`${w.id} ${w.role} on ${w.item}: idle ${w.idleMin}m.${raceTrack ? ' Click to highlight on the race track.' : ''}`)}"><span class="who"><i class="cliDot" style="background:${cliC(w.cli)}"></i><b>${esc(w.item)}</b> <span class="mute">${esc(w.id.slice(0, 12))}</span></span><span class="idl-role">${esc(w.role)}</span><span class="bar"><i style="width:${Math.min(100, (w.idleMin / mxIdle) * 100)}%;background:${w.stuck ? 'var(--serious)' : 'var(--seq-2)'}"></i></span><span class="v">${w.stuck ? '▲ ' : ''}${esc(hm(w.idleMin))}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">No active workers.</span></div>';

  return panel({
    id,
    t: 'Idle worker age',
    span,
    help: `find the worker that went quiet before it costs you an hour; ${IDLE_ALARM_MIN} minutes is the alarm line. ${raceTrack ? 'An item with no worker alarms at its idle tier. Click a row to highlight its item on the race track.' : 'Lists worker sessions only; an item with no worker is on Tasks.'} Grain: State.`,
    tools: '<span class="mute">Grain: State</span>',
    html: scrollBox([
      ['session', 'flex:1;min-width:14ch'],
      ['role', 'min-width:14ch;flex:none'],
      ['idle', 'width:90px;flex:none'],
      ['age', 'min-width:8ch;flex:none;text-align:right'],
    ], idleRowsHtml, 260),
    table: [['session', 'role', 'item', 'idle min'], ...idleWorkers.map((w) => [w.id, w.role, w.item, w.idleMin])],
  }, queue, { lens });
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveTasks({ state, drawQueue }) {
  bindTaskEvents();
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win === '7d' ? '7d' : 'today';
  if (liveTasksState.win !== win && !liveTasksState.loading && typeof ui.api === 'function') {
    liveTasksState = { win, data: liveTasksState.data, loading: true, error: null };
    ui.api(`/api/live-tasks?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveTasksState = { win, data: await res.json(), loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveTasksState = { win, data: liveTasksState.data, loading: false, error: 'Failed to load ledger task events.' };
        onDataReady();
      });
  }

  const pjv = ui.$?.('pj')?.value || '';
  const shaped = shapeLiveTasks({ files: ui.S.files, apiData: liveTasksState.data, win, pjv });
  lastItems = shaped.items;

  const vs = vsPreviousLabel(state);
  const kpis = kpiStrip([
    { l: 'Items live', cur: shaped.counts.live, prev: null, f: F.n },
    { l: 'Stuck or dead', cur: shaped.counts.stuck, prev: null, good: 'down', f: F.n },
    { l: 'Open PRs', cur: shaped.counts.openPrs, prev: null, f: F.n },
    { l: 'Pending', cur: shaped.counts.pending, prev: null, f: F.n },
    { l: 'PRs merged', cur: shaped.counts.merged, prev: shaped.counts.prevMerged, good: 'up', f: F.n },
    { l: 'Dispatch → 1st commit, median', cur: shaped.counts.lagMed, prev: null, f: (v) => `${Math.round(v)}m` },
  ], vs);

  const racePanel = panel({
    id: 'tasks-race',
    t: 'Race track by phase',
    span: 12,
    help: 'see where every live item is and how many rounds it took: one block per implement round in its CLI colour, ✗ per review CHANGES, ✓ per APPROVE, CI marks in PR/CI. Click a row for its timeline. Grain: Item.',
    leg: cliLegend(),
    tools: '<span class="mute">Grain: Item</span>',
    html: raceTrackHtml(shaped.items),
    table: [['item', 'phase', 'time in phase', 'dispatch → 1st commit', 'implement rounds', 'review ✗', 'review ✓', 'CI', 'state'], ...shaped.items.map((i) => [
      i.key, PHASES[i.ph], i.age, i.lagMin != null ? `${i.lagMin} min` : '–',
      i.rounds.length, i.reviewVerdicts.filter((v) => v === 'x').length,
      i.reviewVerdicts.filter((v) => v === 'ok').length, i.ciState || '–', i.word,
    ])],
  }, queue, { lens: state.lens });

  const idlePanel = idleWorkersPanel(shaped.idleWorkers, { id: 'tasks-idle', span: 5, queue, lens: state.lens });

  const prRowsHtml = shaped.openPrs.length
    ? shaped.openPrs.map((p) => (
      `<div class="row"><b style="width:52px;flex:none;font-family:var(--font-mono)">#${p.pr}</b><span class="grow"><span class="mute">${esc(p.key)}</span> ${esc(p.title)}</span>${stb(p.ciTone, p.ciWord)}${stb(p.reviewTone, p.reviewWord)}<span style="width:64px;text-align:right;flex:none;font-variant-numeric:tabular-nums" class="mute">${esc(p.p2g)}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">No open PRs in backlog sync cache.</span></div>';

  const prsPanel = panel({
    id: 'tasks-live-ci',
    t: 'Open PRs and merge gate',
    span: 7,
    help: 'spot failed, pending, or unrun CI on open PRs and track push-to-green time alongside review verdicts. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    html: scrollBox([
      ['PR', 'width:52px;flex:none'],
      ['Item', 'flex:1'],
      ['CI', 'width:96px;flex:none'],
      ['Review', 'width:116px;flex:none'],
      ['Push → green', 'width:64px;text-align:right;flex:none'],
    ], prRowsHtml, 260),
    table: [['PR', 'Item', 'Title', 'CI', 'Review', 'Push to green', 'Gate'], ...shaped.openPrs.map((p) => [`#${p.pr}`, p.key, p.title, p.ciWord, p.reviewWord, p.p2g, p.gate])],
  }, queue, { lens: state.lens });

  const doneRowsHtml = shaped.done.rows.length
    ? shaped.done.rows.map((d) => (
      `<div class="row">${stb('ok', 'merged')}<b style="font-family:var(--font-mono)">${d.pr != null ? `#${d.pr}` : esc(d.key)}</b><span class="grow">${esc(d.title)}</span><span class="mute">${esc(ageText(d.ageH))}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">No merged PRs in this window.</span></div>';

  const donePanel = panel({
    id: 'tasks-done',
    t: 'Done in this window',
    span: 12,
    help: 'see what shipped in the selected window from done items and ledger merge rows. Grain: Rollup by window.',
    tools: `<span class="mute">${shaped.counts.merged} merged · Grain: Rollup by window</span>`,
    draw: (w) => {
      const h = 44;
      const L0 = 6;
      const iw = Math.max(40, w - 12);
      const spanH = shaped.done.winHours;
      /** @param {number} a */
      const X = (a) => L0 + iw * (1 - Math.min(1, Math.max(0, a / spanH)));
      let s = `<svg width="${w}" height="${h}" role="img"><line class="base" x1="${L0}" x2="${L0 + iw}" y1="20" y2="20"/>`;
      for (const d of shaped.done.rows) {
        s += `<circle cx="${X(d.ageH)}" cy="20" r="5" fill="var(--good)" stroke="var(--panel)" stroke-width="1.5" data-tip="${esc(`${d.pr != null ? `#${d.pr} ` : ''}${d.key}: ${d.title}, ${ageText(d.ageH)}`)}"/>`;
      }
      s += `<text class="tick" x="${L0}" y="${h - 4}">${win === 'today' ? '00:00' : '7d ago'}</text><text class="tick" x="${L0 + iw}" y="${h - 4}" text-anchor="end">now</text></svg>`;
      return s;
    },
    html: `<div class="lst">${scrollBox(null, doneRowsHtml, 200)}</div>`,
    table: [['PR', 'item', 'title', 'when'], ...shaped.done.rows.map((d) => [d.pr != null ? `#${d.pr}` : '–', d.key, d.title, ageText(d.ageH)])],
  }, queue, { lens: state.lens });

  return { say: shaped.say, html: kpis + racePanel + idlePanel + prsPanel + donePanel };
}

registerScreen('live', 'tasks', renderLiveTasks);
