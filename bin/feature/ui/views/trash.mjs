// Bank UI trash view renderer and restore/purge actions. Used by: bin/feature/ui/main.mjs.
import { el } from '../core/api.mjs';
import { ui } from '../core/state.mjs';
import { formatAge } from '../core/time.mjs';
import { groupTrash } from '../core/trash.mjs';

/** @typedef {{ load?: () => void }} TrashCallbacks */

/** @type {TrashCallbacks} */
let cb = {};

/**
 * @param {TrashCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
}

/**
 * @param {number} [now]
 */
export function trashView(now = Date.now()) {
  const v = el('div', null, 'trash-view');
  const card = el('div', null, 'card');
  const h2 = el('h2', 'Trash ');
  h2.append(el('span', 'this bank', 'chip'));
  card.append(h2);
  const maxDays = Number(ui.S.trashMaxAgeDays);
  if (Number.isFinite(maxDays)) {
    card.append(el('p', `Files purge automatically ${maxDays} days after delete (trash.max_age_days). Restore puts the file back at its path.`, 'm trash-meta'));
  }
  if (!ui.S.trash || !ui.S.trash.length) {
    card.append(el('p', 'Trash is empty.', 'm empty-msg'));
    v.append(card);
    ui.$('r').replaceChildren(v);
    return;
  }
  for (const { kind, items } of groupTrash(ui.S.trash)) {
    const grp = el('div', null, 'trash-grp');
    const hdr = el('div', null, 'h');
    const pbtn = /** @type {HTMLButtonElement} */ (el('button', `Purge ${items.length} now`, 'btn btn-sm btn-danger'));
    pbtn.type = 'button';
    pbtn.onclick = async () => {
      const res = await ui.api(`/api/purge?kind=${ui.qp(kind)}`, 'POST');
      if (!res.ok) alert('purge failed: ' + await res.text());
      cb.load?.();
    };
    hdr.append(el('span', kind), el('span', String(items.length), 'chip'), pbtn);
    grp.append(hdr);
    for (const x of items) {
      const rowEl = el('div', null, 'trow');
      const ageTxt = `deleted ${formatAge(now - +x.id)} ago`;
      const purgeTxt = Number.isFinite(maxDays) ? ` · purges in ${formatAge(+x.id + maxDays * 864e5 - now)}` : '';
      const ageEl = el('span', ageTxt + purgeTxt, 'age');
      ageEl.title = new Date(+x.id).toLocaleString();
      const btn = el('button', 'Restore', 'btn btn-sm');
      btn.onclick = async (e) => {
        e.stopPropagation();
        const res = await ui.api(`/api/restore?id=${x.id}&p=${ui.qp(x.p)}`, 'POST');
        if (!res.ok) alert('restore failed: ' + await res.text());
        cb.load?.();
      };
      rowEl.append(el('span', x.p, 'p'), ageEl, btn);
      grp.append(rowEl);
    }
    card.append(grp);
  }
  v.append(card);
  ui.$('r').replaceChildren(v);
}
