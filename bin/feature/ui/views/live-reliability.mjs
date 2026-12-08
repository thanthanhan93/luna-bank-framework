// Live reliability dashboard screen: CLI x hook-event trace matrix, adapter errors per CLI, and errors by kind. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, hbars, scrollBox, ekBadge, ekLegend, gapTag, EKINDS, EKC, cliC, legend, CLIS, F } from '../core/charts.mjs';
import { registerScreen } from '../core/dashboard-shell.mjs';
import { TRACE_CODES, TRACE_LABELS, EVENT_SHORT, shortAge, cellLabel, cellTooltip } from '../core/adapters.mjs';
import { liveHookLatencyRows, drawHookLatency, liveHookLatencyTable } from '../core/hook-latency.mjs';
import { ORCA_ERROR_CLASSES, ORCA_CLASS_LABELS, shapeLiveOrcaErrors } from '../core/orca-errors.mjs';

/** @typedef {import('../core/adapters.mjs').MatrixCell} MatrixCell */
/** @typedef {{ ts: string, cli: string, event: string, detail: string, project: string }} AdapterError */
/** @typedef {{ clis: string[], events: string[], matrix: Record<string, Record<string, MatrixCell>>, errors: { byCli: Record<string, number>, total: number, recent: AdapterError[] } }} AdapterPayload */
/** @typedef {import('../core/orca-errors.mjs').OrcaErrorsPayload} OrcaErrorsPayload */
/** @typedef {import('../core/hook-latency.mjs').HookLatencyPayload} HookLatencyPayload */
/** @typedef {{ win: string, tool: { total: number, byCli: Record<string, number>, recent: Array<{ ts: string, cli: string, tool: string, error: string }> }, adapter: { total: number, byCli: Record<string, number>, recent: Array<{ ts: string, cli: string, event: string, detail: string }> } }} ErrorKindsPayload */
/** @typedef {import('../core/dashboard-shell.mjs').DashShellState} DashShellState */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

const MATRIX_HELP = 'see when an adapter change silences a hook on claude, opencode or agy, and whether its expected traces (guard signal, ledger row, stub) landed. Grain: State.';
const ERRORS_HELP = 'spot adapter exceptions per CLI so a broken adapter change shows at once. Grain: Event.';
const ERRKIND_HELP = 'see which error kind and Orca failure class is spiking in this window, then read the latest messages below. Dashed kinds are not collected yet. Grain: Event.';
const HOOKLAT_HELP = 'see which hook slows every session down; the bar runs from p50 to p95 on a log scale, the dot is p50 and the hollow dot is p95. Grain: Rollup by window.';
const STATUS_WORD = /** @type {Record<string, string>} */ ({ ok: 'fresh', watch: 'late (>24h)', act: 'silent', gh: 'no trace', na: 'n/a' });
const EMPTY_CELL = /** @type {MatrixCell} */ ({ status: 'gh', lastTs: '', expected: [], landed: {} });

/** @type {{ loaded: boolean, data: AdapterPayload | null, loading: boolean, error: string | null }} */
let adapterState = { loaded: false, data: null, loading: false, error: null };
/** @type {{ loaded: boolean, data: OrcaErrorsPayload | null, loading: boolean, error: string | null }} */
let orcaErrorsState = { loaded: false, data: null, loading: false, error: null };
/** @type {{ win: string | null, data: HookLatencyPayload | null, loading: boolean, error: string | null }} */
let hookLatState = { win: null, data: null, loading: false, error: null };
/** @type {{ win: string | null, data: ErrorKindsPayload | null, loading: boolean, error: string | null }} */
let errKindsState = { win: null, data: null, loading: false, error: null };
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveReliabilityRefresh(fn) {
  onDataReady = fn;
}

/** @param {AdapterPayload | null} data */
export function setLiveReliabilityData(data) {
  adapterState = { loaded: true, data, loading: false, error: null };
}

export function resetLiveReliabilityData() {
  adapterState = { loaded: false, data: null, loading: false, error: null };
}

/** @param {OrcaErrorsPayload | null} data */
export function setLiveOrcaErrorsData(data) {
  orcaErrorsState = { loaded: true, data, loading: false, error: null };
}

export function resetLiveOrcaErrorsData() {
  orcaErrorsState = { loaded: false, data: null, loading: false, error: null };
}

/**
 * @param {HookLatencyPayload | null} data
 * @param {string} win
 */
export function setLiveHookLatencyData(data, win = 'today') {
  hookLatState = { win, data, loading: false, error: null };
}

export function resetLiveHookLatencyData() {
  hookLatState = { win: null, data: null, loading: false, error: null };
}

/**
 * @param {ErrorKindsPayload | null} data
 * @param {string} win
 */
export function setLiveErrorKindsData(data, win = 'today') {
  errKindsState = { win, data, loading: false, error: null };
}

export function resetLiveErrorKindsData() {
  errKindsState = { win: null, data: null, loading: false, error: null };
}

/** @param {string} cli */
const cliName = (cli) => `<span class="cli-name"><i class="sw" style="background:${cliC(cli)}"></i><b>${esc(cli)}</b></span>`;

/** @param {AdapterPayload} d @param {string} cli @param {string} ev */
const cellOf = (d, cli, ev) => d.matrix[cli]?.[ev] ?? EMPTY_CELL;

/** @param {AdapterPayload} d */
function matrixHtml(d) {
  const head = `<tr><th>CLI</th>${d.events.map((ev) => `<th title="${esc(ev)}">${esc(EVENT_SHORT[ev] || ev)}</th>`).join('')}</tr>`;
  const rows = d.clis.map((cli) => {
    const cells = d.events.map((ev) => {
      const c = cellOf(d, cli, ev);
      const traces = c.expected.length && c.status !== 'na'
        ? `<span class="mx-traces">${c.expected.map((k) => `<i class="mx-tr ${c.landed[k] ? 'landed' : 'miss'}">${esc(TRACE_CODES[k] || k[0].toUpperCase())}</i>`).join('')}</span>`
        : '';
      return `<td class="mx-cell mx-${esc(c.status)}" data-tip="${esc(cellTooltip(cli, ev, c))}"><span class="mx-val">${esc(cellLabel(c))}</span>${traces}</td>`;
    }).join('');
    return `<tr><th scope="row">${cliName(cli)}</th>${cells}</tr>`;
  }).join('');
  const legend = [['mx-ok', '✓ fresh'], ['mx-watch', '▲ late (>24h)'], ['mx-act', '✖ silent'], ['mx-gh', '– no trace'], ['mx-na', 'n/a']]
    .map(([cls, text]) => `<span class="mx-leg-item ${cls}">${esc(text)}</span>`).join('');
  return `<table class="mx-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`
    + `<div class="mx-legend">${legend}<span class="mx-leg-traces">G guard · L ledger · S stub</span></div>`;
}

/** @param {AdapterPayload} d */
function matrixTable(d) {
  const out = [['CLI', 'Event', 'Status', 'Last fire', ...Object.values(TRACE_LABELS)]];
  for (const cli of d.clis) {
    for (const ev of d.events) {
      const c = cellOf(d, cli, ev);
      const trace = (/** @type {string} */ k) => (c.expected.includes(k) ? (c.landed[k] ? 'landed' : 'missing') : '–');
      out.push([cli, ev, STATUS_WORD[c.status] || c.status, c.lastTs || '–', ...Object.keys(TRACE_LABELS).map(trace)]);
    }
  }
  return out;
}

/** @param {AdapterPayload} d */
function errorsHtml(d) {
  const pills = d.clis.map((cli) => `<span class="err-cli-pill">${cliName(cli)}<b class="err-cli-num">${F.n(d.errors.byCli[cli] ?? 0)}</b></span>`).join('');
  const list = d.errors.recent.length
    ? `<div class="scrollbox"><div class="lh"><span class="err-cli">CLI</span><span class="err-ev">Event</span><span class="grow">Message</span><span>When</span></div>${d.errors.recent.map((e) => (
      `<div class="row"><span class="err-cli">${cliName(e.cli)}</span><span class="err-ev">${esc(e.event || '–')}</span><span class="grow" data-tip="${esc(e.detail || '')}">${esc(e.detail || '–')}</span><span class="mute" data-tip="${esc(e.ts)}">${esc(shortAge(e.ts) || e.ts.slice(0, 10))}</span></div>`
    )).join('')}</div>`
    : '<div class="row"><span class="grow mute">No adapter errors recorded.</span></div>';
  return `<div class="err-cli-counts">${pills}</div>${list}`;
}

const COLLECTED_KINDS = new Set(['orca', 'tool', 'adapter']);

/**
 * @param {DashShellState['win']} win
 * @param {PanelSpec[]} queue
 * @param {DashShellState['lens']} lens
 */
function errorsKindPanel(win, queue, lens) {
  if (orcaErrorsState.loading || !orcaErrorsState.data) {
    const msg = orcaErrorsState.error || 'Reading Orca errors…';
    return panel({
      id: 'live-errors-kind',
      t: 'Errors by kind',
      span: 12,
      help: ERRKIND_HELP,
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
      table: () => [['Kind', 'Class / Status', 'Count', 'Gap']],
    }, queue, { lens });
  }

  const shaped = shapeLiveOrcaErrors(orcaErrorsState.data, win);
  const errKindsReady = Boolean(errKindsState.data && errKindsState.win === win);
  const toolTotal = errKindsReady ? (errKindsState.data?.tool?.total ?? 0) : null;
  const adapterTotal = errKindsReady ? (errKindsState.data?.adapter?.total ?? 0) : null;
  const maxCount = Math.max(
    1,
    ...(errKindsReady ? [toolTotal ?? 0, adapterTotal ?? 0] : []),
    ...ORCA_ERROR_CLASSES.map((c) => shaped.byClass[c] ?? 0),
  );
  const orcaBarRows = ORCA_ERROR_CLASSES.map((cls) => ({
    l: ORCA_CLASS_LABELS[cls] || cls,
    v: shaped.byClass[cls] ?? 0,
    c: EKC.orca,
    pre: `${ekBadge('orca')} `,
    tip: `Orca error · ${ORCA_CLASS_LABELS[cls] || cls}: ${F.n(shaped.byClass[cls] ?? 0)}`,
  }));
  const ghostKindRow = (/** @type {'tool' | 'adapter'} */ k, /** @type {string} */ label) => (
    `<div class="row ghost" data-tip="${esc(`${label}: ${errKindsState.error || 'Reading error kinds…'}`)}"><span style="width:230px;flex:none" class="grow">${ekBadge(k)}</span><span style="flex:1;height:10px;position:relative;border-radius:4px;border:1px dashed var(--ghost)"></span><span style="width:56px;text-align:right" class="mute">–</span></div>`
  );
  const barsHtml = errKindsReady
    ? hbars([
      { l: '', v: /** @type {number} */ (toolTotal), c: EKC.tool, pre: `${ekBadge('tool')} `, tip: `Tool error: ${F.n(/** @type {number} */ (toolTotal))}` },
      ...orcaBarRows,
      { l: '', v: /** @type {number} */ (adapterTotal), c: EKC.adapter, pre: `${ekBadge('adapter')} `, tip: `Adapter error: ${F.n(/** @type {number} */ (adapterTotal))}` },
    ], { f: F.n, max: maxCount, lw: 230, vw: 56 })
    : `${ghostKindRow('tool', 'Tool error')}${hbars(orcaBarRows, { f: F.n, max: maxCount, lw: 230, vw: 56 })}${ghostKindRow('adapter', 'Adapter error')}`;

  const placeholderRows = EKINDS.filter(([k]) => !COLLECTED_KINDS.has(k)).map(([k, label, gap]) => (
    `<div class="row ghost" data-tip="${esc(label + (gap ? ' (needs ' + gap + ')' : ' (no collector)'))}"><span style="width:230px;flex:none" class="grow">${ekBadge(k)}</span><span style="flex:1;height:10px;position:relative;border-radius:4px;border:1px dashed var(--ghost)"></span><span style="width:56px;text-align:right" class="mute">–</span>${gap ? gapTag(gap) : ''}</div>`
  )).join('');

  const msgRowsHtml = shaped.messages.length
    ? shaped.messages.map((m) => (
      `<div class="row"><span style="width:110px;flex:none">${ekBadge('orca')}</span><span style="width:130px;flex:none" class="mute">${esc(m.label)}</span><span class="grow" data-tip="${esc(m.error)}">${esc(m.error)}</span><span class="mute" data-tip="${esc(m.ts)}">${esc(shortAge(m.ts) || m.ts.slice(0, 10))}</span></div>`
    )).join('')
    : '<div class="row"><span class="grow mute">No Orca errors in this window.</span></div>';

  const listHtml = scrollBox([
    ['Kind', 'width:110px;flex:none'],
    ['Class', 'width:130px;flex:none'],
    ['Latest message', 'flex:1'],
    ['When', ''],
  ], msgRowsHtml, 200);

  return panel({
    id: 'live-errors-kind',
    t: 'Errors by kind',
    span: 12,
    help: ERRKIND_HELP,
    leg: ekLegend(),
    html: `${barsHtml}${placeholderRows}<div style="margin-top:8px">${listHtml}</div>`,
    table: () => [
      ['Kind', 'Class / Status', 'Count', 'Gap'],
      ['Tool error', 'all', toolTotal == null ? '–' : F.n(toolTotal), '–'],
      ...ORCA_ERROR_CLASSES.map((cls) => ['Orca error', ORCA_CLASS_LABELS[cls] || cls, F.n(shaped.byClass[cls] ?? 0), '–']),
      ['Adapter error', 'all', adapterTotal == null ? '–' : F.n(adapterTotal), '–'],
      ...EKINDS.filter(([k]) => !COLLECTED_KINDS.has(k)).map(([, label, gap]) => [label, 'uncollected', '–', gap ? `needs ${gap}` : '–']),
    ],
  }, queue, { lens });
}

/**
 * @param {DashShellState} state
 * @param {PanelSpec[]} queue
 */
function hookLatencyPanel(state, queue) {
  const base = { id: 'live-hooklat', t: 'Hook latency, p50 to p95', span: 7, help: HOOKLAT_HELP };
  if (hookLatState.loading || !hookLatState.data) {
    const msg = hookLatState.error || 'Reading hook latency…';
    return panel({ ...base, html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`, table: () => [['cli', 'hook', 'p50 ms', 'p95 ms', 'n']] }, queue, { lens: state.lens });
  }
  const rows = liveHookLatencyRows(hookLatState.data);
  return panel({
    ...base,
    leg: legend(CLIS.map((c) => [c, cliC(c)])),
    draw: (w) => drawHookLatency(w, rows),
    table: () => liveHookLatencyTable(rows),
  }, queue, { lens: state.lens });
}

/** @param {DashShellState} state */
function refreshRenderedScreen(state) {
  const root = ui.$?.('r');
  const grid = root?.querySelector?.('.mon-grid');
  if (!grid || (!grid.querySelector?.('#p-live-adapters-status') && !grid.querySelector?.('#p-live-adapters'))) return;
  const next = renderLiveReliability({ state, drawQueue: [] });
  grid.innerHTML = next.html;
  const sayEl = root.querySelector?.('.mon-head .say');
  if (sayEl) sayEl.textContent = next.say;
  for (const tb of grid.querySelectorAll?.('button[data-tbl]') || []) {
    /** @type {HTMLButtonElement} */ (tb).onclick = () => {
      const pid = tb.getAttribute('data-tbl');
      const pn = pid ? grid.querySelector(`#p-${pid}`) : null;
      if (!pn) return;
      const on = !pn.classList.contains('showtbl');
      pn.classList.toggle('showtbl', on);
      tb.setAttribute('aria-pressed', String(on));
    };
  }
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveReliability({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  if (!adapterState.loaded && !adapterState.loading) {
    adapterState = { loaded: false, data: null, loading: true, error: null };
    ui.api('/api/adapters')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        adapterState = { loaded: true, data: /** @type {AdapterPayload} */ (await res.json()), loading: false, error: null };
      })
      .catch(() => {
        adapterState = { loaded: true, data: null, loading: false, error: 'Failed to load adapter status.' };
      })
      .finally(() => {
        refreshRenderedScreen(state);
        onDataReady();
      });
  }

  if (!orcaErrorsState.loaded && !orcaErrorsState.loading) {
    orcaErrorsState = { loaded: false, data: null, loading: true, error: null };
    ui.api('/api/orca-errors')
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        orcaErrorsState = { loaded: true, data: /** @type {OrcaErrorsPayload} */ (await res.json()), loading: false, error: null };
      })
      .catch(() => {
        orcaErrorsState = { loaded: true, data: null, loading: false, error: 'Failed to load Orca errors.' };
      })
      .finally(() => {
        refreshRenderedScreen(state);
        onDataReady();
      });
  }

  const win = state.win;
  if (hookLatState.win !== win && !hookLatState.loading) {
    hookLatState = { win, data: null, loading: true, error: null };
    ui.api(`/api/hook-latency?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        hookLatState = { win, data: /** @type {HookLatencyPayload} */ (await res.json()), loading: false, error: null };
      })
      .catch(() => {
        hookLatState = { win, data: null, loading: false, error: 'Failed to load hook latency.' };
      })
      .finally(() => {
        refreshRenderedScreen(state);
        onDataReady();
      });
  }

  if (errKindsState.win !== win && !errKindsState.loading) {
    errKindsState = { win, data: null, loading: true, error: null };
    ui.api(`/api/error-kinds?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        errKindsState = { win, data: /** @type {ErrorKindsPayload} */ (await res.json()), loading: false, error: null };
      })
      .catch(() => {
        errKindsState = { win, data: null, loading: false, error: 'Failed to load error kinds.' };
      })
      .finally(() => {
        refreshRenderedScreen(state);
        onDataReady();
      });
  }

  if (adapterState.loading || !adapterState.data) {
    const msg = adapterState.error || 'Reading adapter traces…';
    const kpis = kpiStrip([
      { l: 'Silent hooks', v: '–' },
      { l: 'Late hooks (>24h)', v: '–' },
      { l: 'Adapter errors', v: '–' },
    ]);
    const pHtml = panel({
      id: 'live-adapters-status',
      t: 'Hooks firing per CLI, and expected traces',
      span: 12,
      help: MATRIX_HELP,
      html: `<div class="row"><span class="grow mute">${esc(msg)}</span></div>`,
    }, queue, { lens: state.lens });
    const errKindHtml = errorsKindPanel(state.win, queue, state.lens);
    return { say: msg, html: kpis + pHtml + errKindHtml };
  }

  const d = adapterState.data;
  const cells = d.clis.flatMap((cli) => d.events.map((ev) => ({ cli, c: cellOf(d, cli, ev) })));
  const silent = cells.filter(({ c }) => c.status === 'act');
  const late = cells.filter(({ c }) => c.status === 'watch');
  const silentClis = [...new Set(silent.map(({ cli }) => cli))];

  const kpis = kpiStrip([
    { l: 'Silent hooks', cur: silent.length, prev: null, f: F.n, sub: silentClis.length ? silentClis.join(', ') : 'none while active' },
    { l: 'Late hooks (>24h)', cur: late.length, prev: null, f: F.n, sub: late.length ? 'core events' : 'none' },
    { l: 'Adapter errors', cur: d.errors.total, prev: null, f: F.n, sub: 'all recorded' },
  ]);

  const matrixPanel = panel({
    id: 'live-adapters',
    t: 'Hooks firing per CLI, and expected traces',
    span: 12,
    help: MATRIX_HELP,
    html: matrixHtml(d),
    table: () => matrixTable(d),
  }, queue, { lens: state.lens });

  const errorsPanel = panel({
    id: 'live-adapter-errors',
    t: 'Adapter errors per CLI',
    span: 5,
    help: ERRORS_HELP,
    html: errorsHtml(d),
    table: () => [['When', 'CLI', 'Event', 'Project', 'Message'], ...d.errors.recent.map((e) => [e.ts, e.cli, e.event || '–', e.project || '–', e.detail || '–'])],
  }, queue, { lens: state.lens });

  const errKindPanel = errorsKindPanel(state.win, queue, state.lens);
  const say = `${silent.length} silent hook${silent.length === 1 ? '' : 's'} · ${d.errors.total} adapter error${d.errors.total === 1 ? '' : 's'}`;
  return { say, html: kpis + matrixPanel + hookLatencyPanel(state, queue) + errorsPanel + errKindPanel };
}

registerScreen('live', 'reliability', renderLiveReliability);
