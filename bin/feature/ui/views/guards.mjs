// Bank UI guards view and data loader. Used by: bin/feature/ui/main.mjs.
import { el } from '../core/api.mjs';
import { chip } from '../core/chips.mjs';
import { ui } from '../core/state.mjs';
import { groupGuardsByMoment } from '../core/guards.mjs';

/** @typedef {import('../core/guards.mjs').GuardRow} GuardRow */
/** @typedef {{ home?: () => void }} GuardsCallbacks */

/** @type {GuardsCallbacks} */
let cb = {};

/**
 * @param {GuardsCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
}

/**
 * @param {GuardRow[]} rows
 * @returns {HTMLElement}
 */
export function guardsView(rows) {
  const v = el('div', null, 'gview');
  const head = el('div', null, 'gview-head');
  const x = el('button', '\u2715', 'btn');
  x.title = 'Back to dashboard';
  x.setAttribute('aria-label', 'Back to dashboard');
  x.onclick = cb.home ?? null;
  head.append(el('h2', 'Guards'), x);
  const nb = rows.filter((r) => r.effect === 'block').length;
  const ni = rows.filter((r) => r.effect === 'inject').length;
  v.append(head, el('div', rows.length ? `${rows.length} guard${rows.length === 1 ? '' : 's'}: ${nb} block, ${ni} inject` : 'No guards.', 'hnote'));
  if (rows.length) v.append(el('div', 'Read-only. Counts come from guard signals; edit guards under guards/ by hand.', 'hnote'));
  for (const grp of groupGuardsByMoment(rows)) {
    const sec = el('div', grp.title, 'gview-sec');
    sec.append(el('span', `: ${grp.label}`));
    v.append(sec);
    for (const r of grp.rows) {
      const eff = r.effect === 'block' || r.effect === 'inject' ? r.effect : 'other';
      const fm = r.fm ?? {};
      const box = el('div', null, `gbox gbox-${eff}`);
      const top = el('div', null, 'gtop');
      top.append(el('strong', r.id), chip(r.effect, `chip-eff-${eff}`));
      if (r.scope !== 'global') top.append(chip(r.scope, 'chip-t'));
      top.append(el('span', `runs ${r.runs} \u00b7 fires ${r.fires} \u00b7 errors ${r.errors} \u00b7 last ${r.last}`, 'gnum'));
      box.append(top, el('div', String(fm.behaviour ?? r.behaviour), 'gbeh'));
      const lines = Object.entries(fm)
        .filter(([k]) => !['id', 'behaviour', 'effect', 'event'].includes(k))
        .map(([k, val]) => `${k}: ${Array.isArray(val) ? val.join(', ') : val}`);
      if (r.body) lines.push('', r.body);
      const det = el('details');
      det.append(el('summary', 'Declaration'), el('div', lines.join('\n'), 'gdecl'));
      box.append(det);
      v.append(box);
    }
  }
  return v;
}

/**
 * @returns {Promise<void>}
 */
export async function openGuards() {
  const r = ui.$('r');
  r.replaceChildren(el('div', 'Loading guards...', 'm empty-msg'));
  r.scrollTop = 0;
  try {
    const res = await ui.api('/api/guards');
    if (location.hash !== '#guards') return;
    r.replaceChildren(res.ok ? guardsView(await res.json()) : el('div', 'Could not load guards.', 'm empty-msg'));
  } catch {
    if (location.hash === '#guards') r.replaceChildren(el('div', 'Could not load guards.', 'm empty-msg'));
  }
}
