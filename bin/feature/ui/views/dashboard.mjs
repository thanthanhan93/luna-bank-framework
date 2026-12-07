// Bank UI dashboard view, check card, and context switches. Used by: bin/feature/ui/main.mjs.
import { el } from '../core/api.mjs';
import { chip, stateChips } from '../core/chips.mjs';
import { sc, isOpenWork, rowName, workType, sumOf } from '../core/files.mjs';
import { ui } from '../core/state.mjs';
import { fmt, CTX_LIMIT, CTX_SUB, PARTS, partChars, scopeRow, sumParts } from '../core/dashboard.mjs';
import { CLI_COLORS, TRACE_CODES, EVENT_SHORT, shortAge, cellLabel, cellTooltip } from '../core/adapters.mjs';
import { scopeChip, draw, show } from './files.mjs';

/** @typedef {import('../core/files.mjs').UiFile} UiFile */
/** @typedef {import('../core/dashboard.mjs').AlwaysPart} AlwaysPart */
/** @typedef {import('../core/dashboard.mjs').SwitchPart} SwitchPart */
/** @typedef {import('../core/dashboard.mjs').DashPart} DashPart */
/** @typedef {import('../core/dashboard.mjs').CheckSize} CheckSize */
/** @typedef {import('../core/dashboard.mjs').CheckData} CheckData */
/** @typedef {import('../core/dashboard.mjs').ContextData} ContextData */
/** @typedef {{ selectKindTab?: (val: string, opts?: { nav?: boolean }) => void }} DashboardCallbacks */

/** @type {DashboardCallbacks} */
let cb = {};

/**
 * @param {DashboardCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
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

/**
 * @param {string} txt
 * @param {string} [cls]
 * @returns {HTMLElement}
 */
export const hbadge = (txt, cls) => el('span', txt, 'hbadge' + (cls ? ' ' + cls : ''));

/**
 * @param {DashPart} p
 * @returns {HTMLElement}
 */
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

/**
 * @returns {HTMLElement}
 */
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
 * @param {string} title
 * @param {string} grain
 * @param {string} helpsYou
 * @returns {HTMLElement}
 */
function panelHead(title, grain, helpsYou) {
  const head = el('div', null, 'card-head');
  const left = el('div', null, 'panel-title-wrap');
  left.append(el('div', title, 'dash-card-label'), el('span', grain, 'hbadge'));
  const info = el('details', null, 'info-pop');
  const sum = el('summary', 'ⓘ', 'info-btn');
  sum.title = helpsYou;
  sum.setAttribute('aria-label', `About ${title}`);
  info.append(sum, el('div', helpsYou, 'info-body'));
  head.append(left, info);
  return head;
}

/**
 * @param {string} cli
 * @returns {HTMLElement}
 */
function cliLabel(cli) {
  const wrap = el('span', null, 'cli-name');
  const dot = el('i', null, 'cli-dot');
  dot.style.background = CLI_COLORS[cli] || 'var(--text-muted)';
  wrap.append(dot, el('b', cli));
  return wrap;
}

/**
 * @param {{ clis: string[], events: string[], matrix: Record<string, Record<string, { status: string, lastTs: string, expected: string[], landed: Record<string, boolean> }>> }} data
 * @returns {HTMLElement}
 */
export function hookMatrixCard(data) {
  const card = el('div', null, 'dash-card adapter-card');
  card.append(
    panelHead(
      'Hooks firing per CLI, and expected traces',
      'State',
      'Helps you: see when an adapter change silences a hook on claude, opencode, or agy, and whether expected traces (guard signal, ledger row, stub) landed.',
    ),
  );
  const scroll = el('div', null, 'mx-scroll');
  const table = el('table', null, 'mx-table');
  const thead = el('thead');
  const hr = el('tr');
  hr.append(el('th', 'CLI', 'mx-cli-col'));
  for (const ev of data.events) {
    const th = el('th', EVENT_SHORT[ev] || ev);
    th.title = ev;
    hr.append(th);
  }
  thead.append(hr);
  table.append(thead);

  const tbody = el('tbody');
  for (const cli of data.clis) {
    const tr = el('tr');
    const th = el('th');
    th.setAttribute('scope', 'row');
    th.append(cliLabel(cli));
    tr.append(th);
    for (const ev of data.events) {
      const cell = data.matrix[cli]?.[ev] ?? { status: 'gh', lastTs: '', expected: [], landed: {} };
      const td = el('td', null, `mx-cell mx-${cell.status}`);
      td.title = cellTooltip(cli, ev, cell);
      td.append(el('span', cellLabel(cell), 'mx-val'));
      if (cell.expected.length && cell.status !== 'na') {
        const traces = el('span', null, 'mx-traces');
        for (const k of cell.expected) {
          traces.append(el('i', TRACE_CODES[k] || k[0].toUpperCase(), `mx-tr ${cell.landed[k] ? 'landed' : 'miss'}`));
        }
        td.append(traces);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  scroll.append(table);

  const leg = el('div', null, 'mx-legend');
  for (const [cls, text] of [['mx-ok', '✓ fresh'], ['mx-watch', '▲ late (>24h)'], ['mx-act', '✖ silent'], ['mx-gh', '– no trace'], ['mx-na', 'n/a']]) {
    leg.append(el('span', text, `mx-leg-item ${cls}`));
  }
  leg.append(el('span', 'G guard · L ledger · S stub', 'mx-leg-traces'));
  card.append(scroll, leg);
  return card;
}

/**
 * @param {{ clis: string[], errors: { byCli: Record<string, number>, total: number, recent: Array<{ ts: string, cli: string, event: string, detail: string, project: string }> } }} data
 * @returns {HTMLElement}
 */
export function adapterErrorsCard(data) {
  const card = el('div', null, 'dash-card adapter-card');
  const head = panelHead(
    'Adapter errors per CLI',
    'Event',
    'Helps you: spot adapter exceptions per CLI so a broken adapter change shows immediately.',
  );
  const info = head.querySelector('.info-pop');
  const right = el('div', null, 'panel-head-right');
  right.append(hbadge(`${data.errors.total} total`, data.errors.total ? 'bad' : ''), ...(info ? [info] : []));
  head.append(right);
  card.append(head);

  const counts = el('div', null, 'err-cli-counts');
  for (const cli of data.clis) {
    const n = data.errors.byCli[cli] ?? 0;
    const item = el('div', null, 'err-cli-pill');
    item.append(cliLabel(cli), el('span', String(n), 'err-cli-num'));
    counts.append(item);
  }
  card.append(counts);

  const listWrap = el('div', null, 'err-list-wrap');
  if (!data.errors.recent.length) {
    listWrap.append(el('div', 'No adapter errors recorded.', 'dash-empty'));
  } else {
    const tbl = el('table', null, 'err-table');
    const thead = el('thead');
    const hr = el('tr');
    for (const h of ['CLI', 'Event', 'Message', 'When']) hr.append(el('th', h));
    thead.append(hr);
    tbl.append(thead);
    const tbody = el('tbody');
    for (const e of data.errors.recent) {
      const tr = el('tr');
      const tdCli = el('td');
      tdCli.append(cliLabel(e.cli));
      const tdEv = el('td', e.event || '-', 'err-ev');
      const tdMsg = el('td', e.detail || '-', 'err-msg');
      tdMsg.title = e.detail || '';
      const tdAge = el('td', shortAge(e.ts) || e.ts.slice(0, 10), 'err-age');
      tdAge.title = e.ts;
      tr.append(tdCli, tdEv, tdMsg, tdAge);
      tbody.append(tr);
    }
    tbl.append(tbody);
    listWrap.append(tbl);
  }
  card.append(listWrap);
  return card;
}

export function adaptersRow() {
  const row = el('div', null, 'adapters-row');
  ui.api('/api/adapters').then(async (res) => {
    if (!res.ok) return;
    const data = await res.json();
    row.replaceChildren(hookMatrixCard(data), adapterErrorsCard(data));
  }).catch(() => {});
  return row;
}

export function dash() {
  const d = el('div', null, 'dash');

  const hdr = el('div', null, 'dash-header');
  const title = el('h2', 'Memory bank', 'dash-title');
  title.append(el('span', `${ui.S.files.length} file${ui.S.files.length === 1 ? '' : 's'}`, 'badge'));
  const meta = el('div', ui.S.bank, 'dash-meta');
  hdr.append(title, meta);
  d.append(hdr);
  if (ui.S.curate) d.append(el('div', ui.S.curate, 'dash-notice'));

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
  const v1 = el('div', String(uncurated.length), 'dash-card-val stat-uncurated');
  c1.append(v1, el('div', 'Filter tree to uncurated logs', 'dash-card-hint'));
  c1.onclick = () => {
    cb.selectKindTab?.('work');
    ui.$('uc').checked = true;
    ui.$('uc').dispatchEvent(new Event('input'));
  };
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
    if (pin) {
      pin.open = true;
      pin.scrollIntoView({ block: 'nearest' });
    }
  };
  c2.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c2.click(); } };

  const c3 = el('div', null, 'dash-card');
  c3.tabIndex = 0; c3.setAttribute('role', 'button'); c3.setAttribute('aria-label', `Dead knowledge: ${deadKnowledge.length}`);
  c3.append(el('div', 'Dead knowledge', 'dash-card-label'));
  const v3 = el('div', String(deadKnowledge.length), 'dash-card-val stat-dead');
  c3.append(v3, el('div', 'Switch to knowledge tab', 'dash-card-hint'));
  c3.onclick = () => {
    cb.selectKindTab?.('knowledge');
    ui.$('hd').checked = false;
    ui.$('hd').dispatchEvent(new Event('input'));
  };
  c3.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c3.click(); } };

  stats.append(c1, c2, c3);
  d.append(stats, healthRow(), adaptersRow());

  const secs = el('div', null, 'dash-sections');

  const s1 = el('div', null, 'dash-sec');
  const h1 = el('div', null, 'dash-sec-head');
  h1.append(el('h3', 'Open work', 'dash-sec-title'), el('span', String(openWork.length), 'badge'));
  const l1 = el('div', null, 'dash-list');
  const sortedOpen = [...openWork].sort((a, b) => -(a.created || '0000').localeCompare(b.created || '0000')).slice(0, 6);
  if (!sortedOpen.length) l1.append(el('div', 'none', 'dash-empty'));
  else {
    for (const f of sortedOpen) {
      const extra = (f.status || f.state || f.drift) ? stateChips(f) : chip('open', 'chip-open');
      l1.append(dashItem(f, extra));
    }
  }
  s1.append(h1, l1);

  const s2 = el('div', null, 'dash-sec');
  const h2 = el('div', null, 'dash-sec-head');
  h2.append(el('h3', 'Uncurated logs', 'dash-sec-title'), el('span', String(uncurated.length), 'badge'));
  const l2 = el('div', null, 'dash-list');
  const sortedUncurated = [...uncurated].sort((a, b) => (a.created || '9999').localeCompare(b.created || '9999')).slice(0, 6);
  if (!sortedUncurated.length) l2.append(el('div', 'none', 'dash-empty'));
  else {
    for (const f of sortedUncurated) {
      const dt = el('span', f.created || '', 'f-date');
      l2.append(dashItem(f, dt));
    }
  }
  s2.append(h2, l2);

  const s3 = el('div', null, 'dash-sec');
  const h3 = el('div', null, 'dash-sec-head');
  h3.append(el('h3', 'Recently modified', 'dash-sec-title'), el('span', String(ui.S.files.filter(pf).length), 'badge'));
  const l3 = el('div', null, 'dash-list');
  const sortedRecent = ui.S.files.filter(pf).sort((a, b) => -(a.mtime || '').localeCompare(b.mtime || '')).slice(0, 6);
  if (!sortedRecent.length) l3.append(el('div', 'none', 'dash-empty'));
  else {
    for (const f of sortedRecent) {
      const dt = el('span', f.mtime || '', 'f-date');
      l3.append(dashItem(f, dt));
    }
  }
  s3.append(h3, l3);

  secs.append(s1, s2, s3);
  d.append(secs);

  ui.$('r').replaceChildren(d);
}
