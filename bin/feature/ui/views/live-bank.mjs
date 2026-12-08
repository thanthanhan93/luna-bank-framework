// Live Bank dashboard screen: bank git sync, leftover cleanup items, session-start context, and log stubs by CLI. Used by: bin/feature/ui/views/dashboard.mjs.
import { esc } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { kpiStrip, panel, stb, scrollBox, hbars, cliC, F } from '../core/charts.mjs';
import { fmt } from '../core/dashboard.mjs';
import { registerScreen } from '../core/dashboard-shell.mjs';
import { ageShort, shapeLiveBank } from '../core/live-bank.mjs';

/** @typedef {import('../core/live-bank.mjs').LiveBankPayload} LiveBankPayload */
/** @typedef {import('../core/dashboard.mjs').CheckData} CheckData */
/** @typedef {import('../core/charts.mjs').PanelSpec} PanelSpec */

/** @type {{ win: string | null, data: LiveBankPayload | null, loading: boolean, error: string | null, checkLoaded: boolean, checkData: CheckData | null, checkLoading: boolean }} */
let liveBankState = {
  win: null,
  data: null,
  loading: false,
  error: null,
  checkLoaded: false,
  checkData: null,
  checkLoading: false,
};
/** @type {() => void} */
let onDataReady = () => {};

/** @param {() => void} fn */
export function setLiveBankRefresh(fn) {
  onDataReady = fn;
}

/**
 * @param {LiveBankPayload | null} data
 * @param {string} [win]
 * @param {CheckData | null} [checkData]
 */
export function setLiveBankData(data, win = 'today', checkData = null) {
  liveBankState = {
    win,
    data,
    loading: false,
    error: null,
    checkLoaded: checkData !== null,
    checkData,
    checkLoading: false,
  };
}

export function resetLiveBankData() {
  liveBankState = {
    win: null,
    data: null,
    loading: false,
    error: null,
    checkLoaded: false,
    checkData: null,
    checkLoading: false,
  };
}

/**
 * @param {number} w
 * @param {ReturnType<typeof shapeLiveBank>['sync']} sync
 * @param {number} now
 */
function drawBankSync(w, sync, now) {
  const h = 96;
  const L0 = 70;
  const iw = Math.max(80, w - L0 - 20);
  const pushed = sync.pushed.slice(0, 3).reverse();
  const commits = sync.commits.slice(0, 8).reverse();
  const originEnd = L0 + iw * 0.55;
  const localStart = L0 + iw * 0.66;

  let s = `<svg width="${w}" height="${h}" role="img" aria-label="Bank git sync">`;
  s += `<text class="lab" x="${L0 - 10}" y="30" text-anchor="end">origin</text>`;
  s += `<text class="lab" x="${L0 - 10}" y="70" text-anchor="end">local</text>`;
  s += `<line class="base" x1="${L0}" x2="${originEnd}" y1="26" y2="26" stroke-width="2"/>`;
  s += `<line class="base" x1="${L0}" x2="${L0 + iw}" y1="66" y2="66" stroke-width="2"/>`;
  s += `<path d="M${originEnd},26 Q${L0 + iw * 0.6},66 ${localStart},66" fill="none" stroke="var(--axis)"/>`;

  const pushedXs = pushed.length ? pushed.map((_, i) => L0 + iw * (0.15 + i * 0.15)) : [L0 + iw * 0.3];
  pushedXs.forEach((cx, i) => {
    const p = pushed[i];
    const tip = p ? `${p.sha} ${p.msg} (pushed)` : (sync.hasUpstream ? 'origin' : 'no upstream');
    s += `<circle cx="${cx}" cy="26" r="5" fill="var(--ink-3)" data-tip="${esc(tip)}"/>`;
  });

  if (commits.length) {
    const span = Math.max(0.1, 0.92 - 0.68);
    commits.forEach((c, i) => {
      const frac = commits.length === 1 ? 0.78 : 0.68 + (i / (commits.length - 1)) * span;
      const x = L0 + iw * frac;
      const age = ageShort(c.at, now);
      const tip = `${c.sha} ${c.msg}${age ? `, ${age} ago` : ''}, not pushed`;
      s += `<circle cx="${x}" cy="66" r="6" fill="var(--warn)" stroke="var(--panel)" stroke-width="2" data-tip="${esc(tip)}"/>`;
    });
  } else if (sync.hasUpstream) {
    s += `<circle cx="${L0 + iw * 0.78}" cy="66" r="5" fill="var(--good)" stroke="var(--panel)" stroke-width="2" data-tip="local matches origin"/>`;
  }

  if (sync.dirty > 0) {
    const tip = `${sync.dirty} dirty file${sync.dirty === 1 ? '' : 's'}: ${sync.dirtyFiles.slice(0, 6).map((f) => f.path).join(', ')}`;
    s += `<rect x="${L0 + iw * 0.95}" y="56" width="16" height="20" rx="3" fill="none" stroke="var(--serious)" stroke-dasharray="3 2" data-tip="${esc(tip)}"/>`;
  }

  const aheadTxt = sync.ahead == null ? 'no upstream' : `${sync.ahead} commit${sync.ahead === 1 ? '' : 's'} ahead`;
  const dirtyTxt = `${sync.dirty} dirty`;
  s += `<text class="tick" x="${L0 + iw}" y="90" text-anchor="end">${esc(`${aheadTxt}, ${dirtyTxt}`)}</text></svg>`;
  return s;
}

/** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */
function renderLiveBank({ state, drawQueue }) {
  const queue = /** @type {PanelSpec[]} */ (drawQueue);
  const win = state.win;
  const pjv = ui.$?.('pj')?.value || '';

  if (liveBankState.win !== win && !liveBankState.loading && typeof ui.api === 'function') {
    liveBankState = { ...liveBankState, win, loading: true, error: null };
    ui.api(`/api/live-bank?win=${encodeURIComponent(win)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveBankState = { ...liveBankState, win, data: await res.json(), loading: false, error: null };
        onDataReady();
      })
      .catch(() => {
        liveBankState = { ...liveBankState, win, loading: false, error: 'Failed to load live bank state.' };
        onDataReady();
      });
  }

  if (!liveBankState.checkLoaded && !liveBankState.checkLoading && typeof ui.api === 'function') {
    liveBankState = { ...liveBankState, checkLoading: true };
    ui.api(`/api/check?scope=${encodeURIComponent(pjv)}`)
      .then(async (res) => {
        if (!res?.ok) throw new Error('status ' + (res?.status || 'error'));
        liveBankState = { ...liveBankState, checkLoaded: true, checkData: await res.json(), checkLoading: false };
        onDataReady();
      })
      .catch(() => {
        liveBankState = { ...liveBankState, checkLoaded: true, checkLoading: false };
      });
  }

  const now = liveBankState.data?.now ?? Date.now();
  const shaped = shapeLiveBank({
    apiData: liveBankState.data,
    checkData: liveBankState.checkData,
    stateDirty: ui.S.dirty || 0,
    stateAhead: ui.S.ahead ?? null,
    pjv,
  });

  const kpis = kpiStrip([
    shaped.sync.ahead == null
      ? { l: 'Commits not pushed', v: '–', sub: 'no upstream' }
      : { l: 'Commits not pushed', cur: shaped.sync.ahead, prev: null, good: 'down', f: F.n },
    { l: 'Dirty files', cur: shaped.sync.dirty, prev: null, good: 'down', f: F.n },
    { l: 'Leftovers to tidy', cur: shaped.leftovers.length, prev: null, good: 'down', f: F.n, sub: shaped.leftoverSub },
    shaped.ctx.chars == null
      ? { l: 'Session-start context', v: '–', sub: 'loading check' }
      : {
        l: 'Session-start context',
        cur: shaped.ctx.chars,
        prev: null,
        good: 'down',
        f: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v))),
        sub: `${shaped.ctx.scope} · limit ${fmt(shaped.ctx.limit)}`,
      },
    shaped.stubs.pct == null
      ? {
        l: 'Log stub coverage',
        v: '–',
        sub: shaped.stubs.openTotal > 0
          ? `no ended sessions · ${shaped.stubs.openTotal} still running`
          : 'no ended sessions in window',
      }
      : {
        l: 'Log stub coverage',
        cur: shaped.stubs.pct,
        prev: null,
        good: 'up',
        f: F.pct,
        sub: `${shaped.stubs.coveredTotal} of ${shaped.stubs.endedTotal} ended sessions · ${shaped.stubs.openTotal} still running`,
      },
  ]);

  const syncTable = [
    ['what', 'count', 'detail'],
    ['commits ahead', shaped.sync.ahead == null ? '–' : String(shaped.sync.ahead), shaped.sync.commits.map((c) => `${c.sha} ${c.msg}`).join('; ') || (shaped.sync.hasUpstream ? 'none' : 'no upstream')],
    ['dirty files', String(shaped.sync.dirty), shaped.sync.dirtyFiles.map((f) => `${f.status} ${f.path}`).join('; ') || 'none'],
  ];

  const syncPanel = panel({
    id: 'live-bank-sync',
    t: 'Bank sync',
    span: 5,
    help: 'know whether your bank is safe on the remote, or holds unpushed work. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    draw: (w) => drawBankSync(w, shaped.sync, now),
    table: syncTable,
  }, queue, { lens: state.lens });

  const leftRowsHtml = shaped.leftovers.length
    ? shaped.leftovers.map((l) => (
      `<div class="row">${stb(l.tone, l.tone === 'act' ? 'act' : 'tidy')}<span class="pill">${esc(l.kind)}</span><b>${esc(l.name)}</b><span class="grow mute">${esc(l.detail)}</span><span class="mute">${esc(l.project)}</span></div>`
    )).join('')
    : '<div class="row"><span class="mute">No leftovers to tidy.</span></div>';

  const leftPanel = panel({
    id: 'live-bank-left',
    t: 'Left behind',
    span: 7,
    help: 'clean up worktrees, claims and branches that no live worker owns any more. Grain: State.',
    tools: '<span class="mute">Grain: State</span>',
    html: scrollBox([
      ['status', 'width:76px;flex:none'],
      ['kind', 'width:82px;flex:none'],
      ['item', 'min-width:14ch;flex:none'],
      ['detail', 'flex:1'],
      ['project', 'min-width:10ch;flex:none;text-align:right'],
    ], leftRowsHtml, 240),
    table: [['project', 'kind', 'name', 'detail', 'tone'], ...shaped.leftovers.map((l) => [l.project, l.kind, l.name, l.detail, l.tone])],
  }, queue, { lens: state.lens });

  const stubBars = [
    ...shaped.stubs.cliRows,
    { cli: 'unknown', ended: shaped.stubs.unknownEnded, covered: shaped.stubs.unknownCovered, pct: shaped.stubs.unknownPct },
  ]
    .filter((r) => r.ended > 0)
    .map((r) => ({
      l: r.cli,
      v: /** @type {number} */ (r.pct),
      c: cliC(r.cli),
      tip: `${r.cli}: ${r.covered} of ${r.ended} ended sessions have a session log`,
    }));

  const stubsHtml = stubBars.length
    ? hbars(stubBars, { f: F.pct, max: 1, lw: 90, vw: 54 })
    : '<div class="row"><span class="mute">No ended sessions in this window.</span></div>';

  const stubsPanel = panel({
    id: 'live-bank-stubs',
    t: 'Log stub coverage',
    span: 6,
    help: 'check what share of ended sessions wrote a session log alongside their stub, by CLI. Grain: Rollup by window.',
    tools: '<span class="mute">Grain: Rollup by window</span>',
    html: stubsHtml,
    table: [
      ['CLI', 'ended', 'covered', 'coverage %'],
      ...shaped.stubs.cliRows.map((r) => [r.cli, r.ended, r.covered, r.pct == null ? '–' : F.pct(r.pct)]),
      ['unknown', shaped.stubs.unknownEnded, shaped.stubs.unknownCovered, shaped.stubs.unknownPct == null ? '–' : F.pct(shaped.stubs.unknownPct)],
    ],
  }, queue, { lens: state.lens });

  return { say: liveBankState.error || shaped.say, html: kpis + syncPanel + leftPanel + stubsPanel };
}

registerScreen('live', 'bank', renderLiveBank);
