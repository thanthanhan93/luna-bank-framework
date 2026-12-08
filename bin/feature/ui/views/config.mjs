// Bank UI config view: health check and session context switches. Used by: bin/feature/ui/main.mjs.
import { el } from '../core/api.mjs';
import { sc } from '../core/files.mjs';
import { ui } from '../core/state.mjs';
import { fmt, CTX_LIMIT, CTX_SUB, PARTS, partChars, scopeRow, sumParts } from '../core/dashboard.mjs';

/** @typedef {import('../core/dashboard.mjs').AlwaysPart} AlwaysPart */
/** @typedef {import('../core/dashboard.mjs').SwitchPart} SwitchPart */
/** @typedef {import('../core/dashboard.mjs').DashPart} DashPart */
/** @typedef {import('../core/dashboard.mjs').CheckSize} CheckSize */
/** @typedef {import('../core/dashboard.mjs').CheckData} CheckData */
/** @typedef {import('../core/dashboard.mjs').ContextData} ContextData */

/** @param {string} txt @param {string} [cls] @returns {HTMLElement} */
export const hbadge = (txt, cls) => el('span', txt, 'hbadge' + (cls ? ' ' + cls : ''));

/** @param {DashPart} p @returns {HTMLElement} */
export const partDot = (p) => { const d = el('span', null, 'dot'); d.style.background = `var(${p.css})`; return d; };

/**
 * @param {CheckData} c
 * @param {ContextData} x
 * @param {CheckSize} z
 * @param {string} scope
 * @param {number} [dead]
 * @returns {HTMLElement}
 */
export function checkCard(c, x, z, scope, dead) {
  const card = el('div', null, 'dash-card'), head = el('div', null, 'card-head'), badges = el('div', null, 'hbadges');
  const sh = c.shared;
  const pjv = ui.$?.('pj')?.value || '';
  const deadCount = typeof dead === 'number'
    ? dead
    : (ui.S.files || []).filter((f) => (!pjv || sc(f) === pjv) && f.dead).length;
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
  const deadRow = el('div', null, 'kv');
  deadRow.append(el('span', 'Dead knowledge', 'kv-key'), el('span', String(deadCount), 'kv-val'));
  card.append(stack, legend, limit, deadRow);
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
  /** @param {string} msg @param {boolean} [bad] */
  const note = (msg, bad) => row.replaceChildren(el('div', msg, 'hnote' + (bad ? ' over' : '')));
  note('Loading bank check and session context...');
  Promise.all([checkApi(), ui.api('/api/context')]).then(async ([a, b]) => {
    if (!a.ok || !b.ok) return note(`Config unavailable: /api/check ${a.status}, /api/context ${b.status}.`, true);
    const c = await a.json(), x = await b.json();
    if (!scopeRow(c, selScope(c))) return note(`Config unavailable: no size row for scope "${selScope(c)}".`, true);
    renderHealth(c, x);
  }).catch((e) => note(`Config unavailable: ${e instanceof Error ? e.message : String(e)}`, true));
  return row;
}

export function configView() {
  const v = el('div', null, 'config-view');
  v.append(healthRow());
  ui.$('r').replaceChildren(v);
}
