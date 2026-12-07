// Bank UI dashboard shell, check card, and context switches. Used by: bin/feature/ui/main.mjs.
import { el, esc } from '../core/api.mjs';
import { chip, stateChips } from '../core/chips.mjs';
import { sc, isOpenWork, rowName, workType, sumOf } from '../core/files.mjs';
import { ui } from '../core/state.mjs';
import { fmt, CTX_LIMIT, CTX_SUB, PARTS, partChars, scopeRow, sumParts, freshnessState, needsYouLines } from '../core/dashboard.mjs';
import { kpiStrip, panel, lineChart, barChart, segBars, stb, scrollBox, F } from '../core/charts.mjs';
import {
  TOPICS, LIVE_WINDOWS, AUDIT_PERIODS,
  createShellState, formatDashHash, vsPreviousLabel, getScreen, registerScreen,
} from '../core/dashboard-shell.mjs';
import { scopeChip, draw, show } from './files.mjs';
import { setLiveCostData, resetLiveCostData, setLiveCostRefresh } from './live-cost.mjs';
import { setAuditRulesData, resetAuditRulesData, setAuditRulesRefresh, setAuditRulesCli } from './audit-rules.mjs';
import './live-quota.mjs';
import { setLiveReliabilityRefresh } from './live-reliability.mjs';
import { setAuditReliabilityRefresh } from './audit-reliability.mjs';

/** @typedef {import('../core/files.mjs').UiFile} UiFile */
/** @typedef {import('../core/dashboard.mjs').AlwaysPart} AlwaysPart */
/** @typedef {import('../core/dashboard.mjs').SwitchPart} SwitchPart */
/** @typedef {import('../core/dashboard.mjs').DashPart} DashPart */
/** @typedef {import('../core/dashboard.mjs').CheckSize} CheckSize */
/** @typedef {import('../core/dashboard.mjs').CheckData} CheckData */
/** @typedef {import('../core/dashboard.mjs').ContextData} ContextData */
/** @typedef {import('../core/dashboard-shell.mjs').DashLens} DashLens */
/** @typedef {import('../core/dashboard-shell.mjs').LiveWindow} LiveWindow */
/** @typedef {import('../core/dashboard-shell.mjs').AuditPeriod} AuditPeriod */
/** @typedef {{ selectKindTab?: (val: string, opts?: { nav?: boolean }) => void, onRunStarted?: (kind: 'snapshot' | 'curate') => void }} DashboardCallbacks */

/** @type {DashboardCallbacks} */
let cb = {};
const shellState = createShellState();
let tipBound = false;
/** @type {(() => void) | null} */
let stopChartResize = null;

/** @param {DashboardCallbacks} callbacks */
export function init(callbacks) {
  cb = callbacks;
}

/** @returns {import('../core/dashboard-shell.mjs').DashShellState} */
export const getDashState = () => shellState;

/**
 * @param {DashLens} lens
 * @param {string} topic
 */
export function setDashRoute(lens, topic) {
  shellState.lens = lens === 'audit' ? 'audit' : 'live';
  if (TOPICS.some(([k]) => k === topic)) shellState.topic = topic;
}

/**
 * @param {UiFile} f
 * @param {HTMLElement | HTMLElement[] | null} [extra]
 * @returns {HTMLElement}
 */
export function dashItem(f, extra) {
  const item = el('div', null, 'dash-item');
  item.tabIndex = 0;
  item.setAttribute('role', 'button');
  item.setAttribute('aria-label', f.p);
  item.onclick = () => { ui.fromDash = true; show(f.p); };
  item.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.fromDash = true; show(f.p); } };

  const main = el('div', rowName(f, false), 'dash-item-main');
  const sub = el('div', null, 'dash-item-sub');
  sub.append(scopeChip(f));
  if (sumOf(f)) sub.append(el('span', f.summary ?? '', 'dash-item-sum'));
  if (Array.isArray(extra)) sub.append(...extra);
  else if (extra) sub.append(extra);
  item.append(main, sub);
  return item;
}

/** @param {string} txt @param {string} [cls] @returns {HTMLElement} */
export const hbadge = (txt, cls) => el('span', txt, 'hbadge' + (cls ? ' ' + cls : ''));

/** @param {DashPart} p @returns {HTMLElement} */
export const partDot = (p) => { const d = el('span', null, 'dot'); d.style.background = `var(${p.css})`; return d; };

/**
 * @param {CheckData} c
 * @param {ContextData} x
 * @param {CheckSize} z
 * @param {string} scope
 * @returns {HTMLElement}
 */
export function checkCard(c, x, z, scope) {
  const card = el('div', null, 'dash-card'), head = el('div', null, 'card-head'), badges = el('div', null, 'hbadges');
  const sh = c.shared;
  badges.append(hbadge(`${c.bad.length} error`, c.bad.length ? 'bad' : ''), hbadge(`${c.warn.length} warn`, c.warn.length ? 'warn' : ''));
  head.append(el('div', 'Bank check', 'dash-card-label'), badges);
  card.append(head, el('div', `What the next session in ${scope} receives: ${fmt(z.session)} chars.`, 'hnote'));
  const stack = el('div', null, 'stack'), legend = el('div', null, 'legend');
  for (const p of PARTS) {
    const n = partChars(p, sh, z), off = p.group === 'switch' && x.off.includes(p.key);
    if (n > 0) { const seg = el('i'); seg.style.width = `${n / z.session * 100}%`; seg.style.background = `var(${p.css})`; seg.title = `${p.label} ${fmt(n)}`; stack.append(seg); }
    const item = el('span', null, 'leg-item' + (off ? ' off' : ''));
    item.append(partDot(p), p.label, el('b', off ? 'off' : fmt(n)));
    legend.append(item);
  }
  const limit = el('div', null, 'limit'), left = CTX_LIMIT - z.session;
  limit.append(`Limit ${fmt(CTX_LIMIT)} counts the whole session-start load: `, el('strong', fmt(z.session)), ' ');
  limit.append(left < 0 ? el('span', `over by ${fmt(-left)}`, 'over') : el('span', `${fmt(left)} left`));
  card.append(stack, legend, limit);
  const msgs = [...c.bad.map((m) => [m, 'bad']), ...c.warn.map((m) => [m, ''])];
  if (msgs.length) {
    const det = el('details'), sum = el('summary', `Show ${msgs.length} message${msgs.length === 1 ? '' : 's'}`);
    det.append(sum); for (const [m, k] of msgs) det.append(el('div', m.replace(/^warn: /, ''), 'hmsg' + (k ? ' ' + k : '')));
    card.append(det);
  }
  card.append(el('div', 'Same data as `bank check` for the selected scope; guard fixtures run only in the CLI; warnings never fail it.', 'dash-card-hint'));
  return card;
}

/**
 * @param {ContextData} x
 * @param {(next: ContextData) => void} onChange
 * @param {CheckSize} z
 * @param {string} scope
 * @returns {HTMLElement}
 */
export function contextCard(x, onChange, z, scope) {
  const card = el('div', null, 'dash-card'), head = el('div', null, 'card-head'), badges = el('div', null, 'hbadges');
  const offN = x.off.length + x.subagent.off.length;
  const sw = /** @type {SwitchPart[]} */ (PARTS.filter((p) => p.group === 'switch'));
  const al = /** @type {AlwaysPart[]} */ (PARTS.filter((p) => p.group === 'always'));
  badges.append(hbadge(scope), hbadge(`${offN} off`, offN ? 'warn' : ''));
  head.append(el('div', 'Session context', 'dash-card-label'), badges);
  const total = el('div', null, 'ctx-total'); total.append(el('strong', fmt(z.session)), ' chars next session');
  card.append(head, total);
  /** @param {string} title @param {number} n */
  const grp = (title, n) => { const h = el('div', null, 'grp-head'); h.append(el('span', title), el('span', fmt(n), 'kv-val')); card.append(h); };
  grp('Always loaded (no switch)', sumParts(al, x.shared, z));
  for (const p of al) { const kv = el('div', null, 'kv'); kv.append(partDot(p), el('span', p.label, 'kv-key'), el('span', fmt(x.shared[p.src]), 'kv-val')); card.append(kv); }
  grp(`Switchable (${scope})`, sumParts(sw, x.shared, z));
  /** @param {string} n @param {boolean} off @param {'main' | 'subagent'} group */
  const toggle = (n, off, group) => {
    const t = /** @type {HTMLButtonElement} */ (el('button', null, 'toggle'));
    t.setAttribute('role', 'switch'); t.setAttribute('aria-checked', off ? 'false' : 'true'); t.setAttribute('aria-label', group === 'subagent' ? `subagent ${n}` : n);
    t.onclick = async () => { t.disabled = true; const r = await ui.api(`/api/context?name=${n}&set=${off ? 'on' : 'off'}${group === 'subagent' ? '&group=subagent' : ''}`, 'POST'); t.disabled = false; if (r.ok) onChange(await r.json()); };
    return t;
  };
  for (const n of x.switchable) {
    const p = sw.find((q) => q.key === n), off = x.off.includes(n), row = el('div', null, 'sw-row' + (off ? ' off' : '')), nm = el('div', null, 'sw-name');
    if (p) nm.append(partDot(p), n);
    const info = el('div'); info.append(nm, el('div', CTX_SUB[n], 'sw-sub'));
    row.append(toggle(n, off, 'main'), info, el('div', fmt(off ? z[n] : z.parts[n]), 'sw-chars')); card.append(row);
  }
  const subRow = el('div', null, 'sub-row');
  subRow.append(el('div', 'Subagents', 'sw-name sub-label'));
  for (const n of x.subagent.switchable) {
    const off = x.subagent.off.includes(n), s = el('span', null, 'sub-sw' + (off ? ' off' : ''));
    s.append(toggle(n, off, 'subagent'), el('span', n, 'sw-name'), el('span', fmt(z[n]), 'sw-chars'));
    subRow.append(s);
  }
  card.append(subRow, el('div', 'What a subagent gets at start: project rules, then project skills.', 'hnote'));
  const foot = el('div', null, 'ctx-foot');
  foot.append(el('div', `Takes effect at the next session start, /clear or /compact. Applies to the whole bank, not one project. Scope shown: ${scope}.`, 'hnote'), el('div', 'Subagent switches apply at the next subagent start.', 'hnote'));
  card.append(foot);
  return card;
}

/** @returns {HTMLElement} */
export function healthRow() {
  const row = el('div', null, 'health');
  /** @param {CheckData} c */
  const selScope = (c) => { const pj = ui.$('pj').value; return c.sizes.some((z) => z.scope === pj) ? pj : c.scope; };
  const checkApi = () => ui.api(`/api/check?scope=${encodeURIComponent(ui.$('pj').value)}`);
  /** @param {CheckData} c @param {ContextData} x */
  const renderHealth = (c, x) => { const scope = selScope(c), z = scopeRow(c, scope); row.replaceChildren(...(z ? [checkCard(c, x, z, scope), contextCard(x, async (nx) => renderHealth(await (await checkApi()).json(), nx), z, scope)] : [])); };
  Promise.all([checkApi(), ui.api('/api/context')]).then(async ([a, b]) => { if (a.ok && b.ok) renderHealth(await a.json(), await b.json()); }).catch(() => {});
  return row;
}

/**
 * @returns {HTMLElement | null}
 */
export function needsYouCard() {
  const st = freshnessState(ui.S.freshness);
  const lines = needsYouLines(st);
  if (!lines.length) return null;
  const box = el('section', null, 'needs-you');
  box.id = 'needs-you';
  box.setAttribute('role', 'status');
  const head = el('div', null, 'needs-you-head');
  head.append(el('span', '⚠ Needs you', 'needs-you-title'), el('span', `${lines.length} missed run${lines.length === 1 ? '' : 's'}`, 'hbadge warn'));
  box.append(head);
  for (const line of lines) {
    const row = el('div', null, 'needs-you-row');
    const copy = el('div', null, 'needs-you-copy');
    copy.append(el('span', line.text, 'needs-you-text'), el('code', line.command, 'needs-you-cmd'));
    const btn = /** @type {HTMLButtonElement} */ (el('button', 'Run now', 'btn btn-accent needs-you-run'));
    btn.type = 'button';
    btn.setAttribute('data-run-kind', line.kind);
    const status = el('span', '', 'needs-you-status');
    btn.onclick = async () => {
      btn.disabled = true;
      btn.textContent = 'Starting…';
      status.textContent = '';
      status.classList.remove('err');
      try {
        const res = await ui.api(`/api/run-bg?kind=${encodeURIComponent(line.kind)}`, 'POST');
        const raw = await res.text().catch(() => '');
        /** @type {{ started?: boolean, reason?: string, message?: string } | null} */
        let body = null;
        if (raw.trim().startsWith('{')) {
          try { body = JSON.parse(raw); } catch (err) { console.error(err); }
        }
        if (res.ok && body?.started) {
          btn.textContent = 'Started';
          status.textContent = 'Running in background';
          if (ui.S.freshness?.[line.kind]) ui.S.freshness[line.kind].running = true;
          cb.onRunStarted?.(line.kind);
        } else {
          btn.disabled = false;
          btn.textContent = 'Run now';
          status.textContent = body?.message || (body?.reason ? `Skipped: ${body.reason}` : raw) || `Failed (${res.status})`;
          status.classList.add('err');
        }
      } catch (e) {
        btn.disabled = false;
        btn.textContent = 'Run now';
        status.textContent = e instanceof Error ? e.message : String(e);
        status.classList.add('err');
      }
    };
    const act = el('div', null, 'needs-you-actions');
    act.append(status, btn);
    row.append(copy, act);
    box.append(row);
  }
  return box;
}

/** @returns {HTMLElement} */
function workspaceSection() {
  const ws = el('div', null, 'dash-ws');
  const ny = needsYouCard();
  if (ny) ws.append(ny);
  if (ui.S.curate) ws.append(el('div', ui.S.curate, 'dash-notice'));

  const pjv = ui.$('pj').value;
  /** @param {UiFile} f */
  const pf = (f) => !pjv || sc(f) === pjv;
  const uncurated = ui.S.files.filter((f) => pf(f) && f.curated === false && workType(f.p) !== 'stub');
  const openWork = ui.S.files.filter(pf).filter(isOpenWork);
  const blockedCount = openWork.filter((f) => f.status === 'blocked').length;
  const deadKnowledge = ui.S.files.filter(pf).filter((f) => f.dead);

  const stats = el('div', null, 'dash-stats');
  const c1 = el('div', null, 'dash-card');
  c1.tabIndex = 0; c1.setAttribute('role', 'button'); c1.setAttribute('aria-label', `Uncurated logs: ${uncurated.length}`);
  c1.append(el('div', 'Uncurated logs', 'dash-card-label'));
  c1.append(el('div', String(uncurated.length), 'dash-card-val stat-uncurated'), el('div', 'Filter tree to uncurated logs', 'dash-card-hint'));
  c1.onclick = () => { cb.selectKindTab?.('work'); ui.$('uc').checked = true; ui.$('uc').dispatchEvent(new Event('input')); };
  c1.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c1.click(); } };

  const c2 = el('div', null, 'dash-card');
  c2.tabIndex = 0; c2.setAttribute('role', 'button'); c2.setAttribute('aria-label', `Open work: ${openWork.length}${blockedCount ? `, ${blockedCount} blocked` : ''}`);
  c2.append(el('div', 'Open work', 'dash-card-label'));
  const v2 = el('div', String(openWork.length), 'dash-card-val stat-open');
  if (blockedCount > 0) v2.append(el('span', `${blockedCount} blocked`, 'dash-card-sub'));
  c2.append(v2, el('div', 'Open work pinned group', 'dash-card-hint'));
  c2.onclick = () => {
    ui.opened.add('#open');
    draw();
    const pin = /** @type {HTMLDetailsElement | null} */ (ui.$('t').querySelector('.pin'));
    if (pin) { pin.open = true; pin.scrollIntoView({ block: 'nearest' }); }
  };
  c2.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c2.click(); } };

  const c3 = el('div', null, 'dash-card');
  c3.tabIndex = 0; c3.setAttribute('role', 'button'); c3.setAttribute('aria-label', `Dead knowledge: ${deadKnowledge.length}`);
  c3.append(el('div', 'Dead knowledge', 'dash-card-label'));
  c3.append(el('div', String(deadKnowledge.length), 'dash-card-val stat-dead'), el('div', 'Switch to knowledge tab', 'dash-card-hint'));
  c3.onclick = () => { cb.selectKindTab?.('knowledge'); ui.$('hd').checked = false; ui.$('hd').dispatchEvent(new Event('input')); };
  c3.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c3.click(); } };

  stats.append(c1, c2, c3);
  ws.append(stats, healthRow());

  const secs = el('div', null, 'dash-sections');
  const s1 = el('div', null, 'dash-sec');
  const h1 = el('div', null, 'dash-sec-head');
  h1.append(el('h3', 'Open work', 'dash-sec-title'), el('span', String(openWork.length), 'badge'));
  const l1 = el('div', null, 'dash-list');
  const sortedOpen = [...openWork].sort((a, b) => -(a.created || '0000').localeCompare(b.created || '0000')).slice(0, 6);
  if (!sortedOpen.length) l1.append(el('div', 'none', 'dash-empty'));
  else for (const f of sortedOpen) l1.append(dashItem(f, (f.status || f.state || f.drift) ? stateChips(f) : chip('open', 'chip-open')));
  s1.append(h1, l1);

  const s2 = el('div', null, 'dash-sec');
  const h2 = el('div', null, 'dash-sec-head');
  h2.append(el('h3', 'Uncurated logs', 'dash-sec-title'), el('span', String(uncurated.length), 'badge'));
  const l2 = el('div', null, 'dash-list');
  const sortedUncurated = [...uncurated].sort((a, b) => (a.created || '9999').localeCompare(b.created || '9999')).slice(0, 6);
  if (!sortedUncurated.length) l2.append(el('div', 'none', 'dash-empty'));
  else for (const f of sortedUncurated) l2.append(dashItem(f, el('span', f.created || '', 'f-date')));
  s2.append(h2, l2);

  const s3 = el('div', null, 'dash-sec');
  const h3 = el('div', null, 'dash-sec-head');
  h3.append(el('h3', 'Recently modified', 'dash-sec-title'), el('span', String(ui.S.files.filter(pf).length), 'badge'));
  const l3 = el('div', null, 'dash-list');
  const sortedRecent = ui.S.files.filter(pf).sort((a, b) => -(a.mtime || '').localeCompare(b.mtime || '')).slice(0, 6);
  if (!sortedRecent.length) l3.append(el('div', 'none', 'dash-empty'));
  else for (const f of sortedRecent) l3.append(dashItem(f, el('span', f.mtime || '', 'f-date')));
  s3.append(h3, l3);

  secs.append(s1, s2, s3);
  ws.append(secs);
  return ws;
}

/**
 * @param {import('../core/dashboard-shell.mjs').DashShellState} state
 * @param {import('../core/charts.mjs').PanelSpec[]} drawQueue
 * @returns {{ say: string, html: string }}
 */
function defaultShellScreen(state, drawQueue) {
  const topicRow = TOPICS.find(([k]) => k === state.topic) || TOPICS[0];
  const vs = vsPreviousLabel(state);
  const lensTag = state.lens === 'live' ? 'Live lens (LBF-133)' : 'Audit lens (LBF-132)';
  const kpis = kpiStrip([
    { l: `${topicRow[1]} status`, v: 'Shell ready', tip: `${topicRow[1]} measures land in ${lensTag}` },
    { l: 'Active files', cur: ui.S.files.length, prev: null, f: F.n },
  ], vs);
  const pHtml = panel({
    id: `shell-${state.lens}-${state.topic}`,
    t: `${topicRow[1]} · ${state.lens === 'live' ? 'Live' : 'Audit'}`,
    span: 12,
    help: `inspect ${topicRow[1].toLowerCase()} in ${state.lens} mode; real measures attach via registerScreen().`,
    now: state.lens === 'audit' ? state.topic : undefined,
    html: `<div class="row"><span class="grow">Dashboard UI shell is active for <b>${esc(topicRow[1])}</b> (${esc(lensTag)}).</span><span class="mute">${esc(state.lens === 'live' ? state.win : state.per)}</span></div>`,
    table: [['topic', 'lens', 'window'], [topicRow[1], state.lens, state.lens === 'live' ? state.win : state.per]],
  }, drawQueue, { lens: state.lens });
  return { say: `${topicRow[1]} shell ready (${lensTag}).`, html: kpis + pHtml };
}

setLiveCostRefresh(() => {
  if (shellState.lens === 'live' && shellState.topic === 'cost' && ui.$('r')) dash();
});

setLiveReliabilityRefresh(() => {
  if (shellState.lens === 'live' && shellState.topic === 'reliability' && ui.$('r')) dash();
});

setAuditReliabilityRefresh(() => {
  if (shellState.lens === 'audit' && shellState.topic === 'reliability' && ui.$('r')) dash();
});

setAuditRulesRefresh(() => {
  if (shellState.lens === 'audit' && shellState.topic === 'rules' && ui.$('r')) dash();
});

export { setLiveCostData, resetLiveCostData, setAuditRulesData, resetAuditRulesData };

/** @type {Record<string, ['ok' | 'watch' | 'act' | 'none', string, number]>} */
const CI_DISPLAY = {
  failed: ['act', 'failed', 0],
  pending: ['watch', 'pending', 1],
  'no-run': ['none', 'no run', 2],
  green: ['ok', 'green', 3],
};

/** @param {string | null | undefined} pushAt @param {string | null | undefined} greenAt */
function formatPushToGreen(pushAt, greenAt) {
  if (!pushAt || !greenAt) return '–';
  const ms = Date.parse(greenAt) - Date.parse(pushAt);
  if (!Number.isFinite(ms) || ms < 0) return '–';
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

/**
 * @param {{ state: import('../core/dashboard-shell.mjs').DashShellState, drawQueue: import('../core/charts.mjs').PanelSpec[] }} ctx
 * @returns {{ say: string, html: string }}
 */
function tasksLiveScreen({ state, drawQueue }) {
  const pjv = ui.$('pj')?.value || '';
  /** @param {UiFile} f @returns {number} */
  const ciRank = (f) => { const row = f.ci?.state ? CI_DISPLAY[f.ci.state] : undefined; return row ? row[2] : 4; };
  const openPrs = ui.S.files
    .filter((f) => (!pjv || sc(f) === pjv) && f.pr != null && f.state !== 'done' && !f.doneDate && (f.state === 'in review' || f.ci != null))
    .sort((a, b) => {
      const ra = ciRank(a), rb = ciRank(b);
      return ra !== rb ? ra - rb : (a.pr || 0) - (b.pr || 0);
    });

  const counts = { green: 0, failed: 0, pending: 0, noRun: 0 };
  for (const f of openPrs) {
    const s = f.ci?.state;
    if (s === 'green') counts.green++;
    else if (s === 'failed') counts.failed++;
    else if (s === 'pending') counts.pending++;
    else if (s === 'no-run') counts.noRun++;
  }

  const vs = vsPreviousLabel(state);
  const kpis = kpiStrip([
    { l: 'Open PRs', cur: openPrs.length, prev: null, f: F.n },
    { l: 'Green', cur: counts.green, prev: null, f: F.n },
    { l: 'Pending', cur: counts.pending, prev: null, f: F.n },
    { l: 'Failed', cur: counts.failed, prev: null, f: F.n },
    { l: 'No run', cur: counts.noRun, prev: null, f: F.n },
  ], vs);

  const tableRows = [['Item', 'PR', 'Title', 'CI', 'Push to green']];
  const rowsHtml = openPrs.length
    ? openPrs.map((f) => {
      const st = f.ci?.state;
      const [tone, word] = (st && CI_DISPLAY[st]) || ['none', 'unknown'];
      const p2g = st === 'green' ? formatPushToGreen(f.ci?.pushAt, f.ci?.greenAt) : '–';
      const itemLabel = f.key || rowName(f, false);
      const title = f.title || rowName(f, false);
      tableRows.push([itemLabel, `#${f.pr}`, title, word, p2g]);
      return `<div class="row"><span style="width:100px;flex:none;font-family:var(--font-mono)">${esc(itemLabel)}</span><span style="width:64px;flex:none;font-family:var(--font-mono)">#${esc(String(f.pr))}</span><span class="grow">${esc(title)}</span><span style="width:100px;flex:none">${stb(tone, word)}</span><span style="width:96px;text-align:right;flex:none;font-variant-numeric:tabular-nums">${esc(p2g)}</span></div>`;
    }).join('')
    : '<div class="row"><span class="mute">No open PRs in backlog sync cache.</span></div>';

  const bodyHtml = openPrs.length
    ? scrollBox([
      ['Item', 'width:100px;flex:none'],
      ['PR', 'width:64px;flex:none'],
      ['Title', 'flex:1'],
      ['CI', 'width:100px;flex:none'],
      ['Push → green', 'width:96px;text-align:right;flex:none'],
    ], rowsHtml, 320)
    : rowsHtml;

  const pHtml = panel({
    id: 'tasks-live-ci',
    t: 'Open PR CI status',
    span: 12,
    help: 'spot failed, pending, or unrun CI on open PRs and track push-to-green time.',
    tools: '<span class="mute">Grain: State</span>',
    html: bodyHtml,
    table: tableRows,
  }, drawQueue, { lens: state.lens });

  const say = openPrs.length
    ? `${openPrs.length} open PR${openPrs.length === 1 ? '' : 's'}: ${counts.green} green, ${counts.pending} pending, ${counts.failed} failed, ${counts.noRun} no run.`
    : 'No open PRs.';
  return { say, html: kpis + pHtml };
}

registerScreen('live', 'tasks', /** @type {import('../core/dashboard-shell.mjs').ScreenRenderer} */ (tasksLiveScreen));

function bindTooltip() {
  if (tipBound || !document.body || !document.addEventListener) return;
  tipBound = true;
  let tip = document.getElementById('mon-tip');
  if (!tip) {
    tip = el('div', null);
    tip.id = 'mon-tip';
    tip.hidden = true;
    document.body.append(tip);
  }
  const hide = () => { if (tip) tip.hidden = true; };
  document.addEventListener('mouseover', (e) => {
    const t = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target)?.closest?.('[data-tip]'));
    if (!t || !tip) { hide(); return; }
    tip.textContent = t.dataset.tip || '';
    tip.hidden = false;
  });
  document.addEventListener('mousemove', (e) => {
    if (!tip || tip.hidden) return;
    const x = Math.min((window?.innerWidth || 1000) - (tip.offsetWidth || 160) - 8, e.clientX + 14);
    const y = e.clientY + 18 + (tip.offsetHeight || 40) > (window?.innerHeight || 800) ? e.clientY - (tip.offsetHeight || 40) - 10 : e.clientY + 18;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  });
  document.addEventListener('focusin', (e) => {
    const t = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target)?.closest?.('[data-tip]'));
    if (!t || !tip) return;
    const r = t.getBoundingClientRect();
    tip.textContent = t.dataset.tip || '';
    tip.hidden = false;
    tip.style.left = Math.min((window?.innerWidth || 1000) - 330, r.left) + 'px';
    tip.style.top = (r.bottom + 6) + 'px';
  });
  document.addEventListener('focusout', hide);
}

/**
 * @param {HTMLElement} root
 * @param {import('../core/charts.mjs').PanelSpec[]} drawQueue
 */
function renderCharts(root, drawQueue) {
  stopChartResize?.();
  stopChartResize = null;
  /** @type {Map<string, number>} */
  const lastW = new Map();
  /** @type {Array<{ spec: import('../core/charts.mjs').PanelSpec, box: Element }>} */
  const boxes = [];
  /** @param {import('../core/charts.mjs').PanelSpec} spec @param {Element} box */
  const drawBox = (spec, box) => {
    if (!spec.draw) return;
    const w = Math.max(120, Math.floor(box.clientWidth || 560));
    if (lastW.get(spec.id) === w) return;
    lastW.set(spec.id, w);
    box.innerHTML = spec.draw(w);
  };
  for (const spec of drawQueue) {
    if (!spec.draw) continue;
    const box = root.querySelector(`[data-v="${spec.id}"]`);
    if (!box) continue;
    boxes.push({ spec, box });
    drawBox(spec, box);
  }
  if (!boxes.length) return;
  const redraw = () => {
    for (const { spec, box } of boxes) drawBox(spec, box);
  };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(redraw);
    for (const { box } of boxes) ro.observe(box);
    stopChartResize = () => ro.disconnect();
  } else if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', redraw);
    stopChartResize = () => window.removeEventListener('resize', redraw);
  }
}

export function dash() {
  bindTooltip();
  const root = el('div', null, 'dash mon-shell');

  const top = el('div', null, 'mon-top');
  const lensSeg = el('div', null, 'seg lens');
  lensSeg.id = 'mon-lens';
  lensSeg.setAttribute('role', 'group');
  lensSeg.setAttribute('aria-label', 'Lens');
  for (const [k, label] of /** @type {const} */ ([['live', 'Live'], ['audit', 'Audit']])) {
    const b = el('button', label);
    b.setAttribute('type', 'button');
    b.setAttribute('data-lens', k);
    b.setAttribute('aria-pressed', String(shellState.lens === k));
    b.onclick = () => {
      shellState.lens = k;
      const nextHash = formatDashHash(shellState.lens, shellState.topic);
      if (typeof location !== 'undefined' && location.hash !== '#' + nextHash) {
        location.hash = nextHash;
      } else {
        dash();
      }
    };
    lensSeg.append(b);
  }

  const winSeg = el('div', null, 'seg');
  winSeg.id = 'mon-wins';
  winSeg.setAttribute('role', 'group');
  winSeg.setAttribute('aria-label', shellState.lens === 'live' ? 'Window' : 'Period');
  const isLiveCost = shellState.lens === 'live' && shellState.topic === 'cost';
  if (isLiveCost && shellState.win !== 'today' && shellState.win !== '7d') shellState.win = 'today';
  const choices = isLiveCost ? LIVE_WINDOWS.slice(0, 2) : (shellState.lens === 'live' ? LIVE_WINDOWS : AUDIT_PERIODS);
  for (const [k, label] of choices) {
    const active = (shellState.lens === 'live' ? shellState.win : shellState.per) === k;
    const b = el('button', label);
    b.setAttribute('type', 'button');
    b.setAttribute('data-win', k);
    b.setAttribute('aria-pressed', String(active));
    b.onclick = () => {
      if (shellState.lens === 'live') shellState.win = /** @type {LiveWindow} */ (k);
      else shellState.per = /** @type {AuditPeriod} */ (k);
      dash();
    };
    winSeg.append(b);
  }

  top.append(lensSeg, winSeg, el('span', null, 'spacer'));
  if (ui.S.bank) top.append(el('span', ui.S.bank, 'mchip'));

  const body = el('div', null, 'mon-body');
  const rail = el('nav', null, 'mon-rail');
  rail.id = 'mon-rail';
  rail.setAttribute('aria-label', 'Topics');
  for (const [k, label] of TOPICS) {
    const a = el('a', null);
    a.setAttribute('href', `#${formatDashHash(shellState.lens, k)}`);
    a.setAttribute('data-topic', k);
    if (shellState.topic === k) a.setAttribute('aria-current', 'page');
    a.append(el('span', label, 'nm'));
    a.onclick = (e) => {
      e?.preventDefault?.();
      shellState.topic = k;
      const nextHash = formatDashHash(shellState.lens, k);
      if (typeof location !== 'undefined' && location.hash !== '#' + nextHash) {
        location.hash = nextHash;
      } else {
        dash();
      }
    };
    rail.append(a);
  }

  const main = el('div', null, 'mon-main');
  /** @type {import('../core/charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const custom = getScreen(shellState.lens, shellState.topic);
  const screen = custom ? custom({ state: shellState, drawQueue }) : defaultShellScreen(shellState, drawQueue);
  const topicLabel = (TOPICS.find(([k]) => k === shellState.topic) || TOPICS[0])[1];
  const heading = shellState.lens === 'audit' && shellState.topic === 'overview' ? 'Report card' : topicLabel;

  const head = el('div', null, 'mon-head');
  head.append(el('h1', heading), el('span', screen.say, 'say'));
  const grid = el('div', null, 'mon-grid');
  grid.innerHTML = screen.html;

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
  for (const cu of grid.querySelectorAll?.('button[data-cu]') || []) {
    /** @type {HTMLButtonElement} */ (cu).onclick = () => {
      const next = cu.getAttribute('data-cu') === 'tok' ? 'tok' : 'usd';
      if (shellState.costUnit !== next) {
        shellState.costUnit = next;
        dash();
      }
    };
  }
  for (const fc of grid.querySelectorAll?.('button[data-fcli]') || []) {
    /** @type {HTMLButtonElement} */ (fc).onclick = () => {
      setAuditRulesCli(fc.getAttribute('data-fcli') || 'all');
      dash();
    };
  }

  main.append(head, grid);
  if (shellState.lens === 'live' && shellState.topic === 'overview') {
    main.append(workspaceSection());
  }
  body.append(rail, main);
  root.append(top, body);

  ui.$('r').replaceChildren(root);
  renderCharts(root, drawQueue);
}

export { lineChart, barChart, segBars };
