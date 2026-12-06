// Bank UI kanban worker-box and popover elements. Used by: bin/feature/ui/views/kanban/card.mjs, bin/feature/ui/views/kanban/board.mjs.
import { el } from '../../core/api.mjs';
import { formatAge } from '../../core/time.mjs';
import { kb } from '../../core/kanban-state.mjs';
import {
  WORKER_LIVE_STATES,
  WORKER_FAIL_STATES,
  workerIcon,
  formatLocalHHMM,
  workerRowResult,
} from '../../core/kanban.mjs';

/**
 * @typedef {{
 *   isRetry?: boolean,
 *   isSubagent?: boolean,
 *   state?: string,
 *   num?: string,
 *   cli?: string,
 *   role?: string,
 *   modelShort?: string,
 *   model?: string,
 *   startedAt?: string,
 *   runMs?: number,
 *   liveness?: string,
 *   followUps?: number,
 * }} WorkerRow
 */
/**
 * @typedef {{
 *   cli?: string,
 *   role?: string,
 *   state?: string,
 *   n?: number,
 *   m?: number,
 *   liveMs?: number,
 *   red?: boolean,
 *   dispatchId?: string,
 *   rows?: WorkerRow[],
 *   children?: WorkerRow[],
 * }} WorkerLead
 */

/**
 * @param {string} lbl
 * @param {string | HTMLElement} body
 * @param {string} [cls]
 * @returns {HTMLElement}
 */
export function popEl(lbl, body, cls = 'pop pop-down') {
  const pop = el('span', null, cls);
  pop.append(el('span', lbl, 'pop-lbl'));
  if (typeof body === 'string') pop.append(body);
  else pop.append(body);
  return pop;
}

/**
 * @param {WorkerLead} lead
 * @param {string} [cardKey]
 * @returns {HTMLElement}
 */
export function workerBoxEl(lead, cardKey = '') {
  const rows = lead.rows || lead.children || [];
  const cliRole = [lead.cli, lead.role].filter((x) => x && x !== '?').join(' ') || lead.role || 'lead';
  const countTxt = `${lead.n ?? rows.length}/${lead.m ?? rows.length}`;
  const liveTxt = lead.liveMs != null ? `live ${formatAge(lead.liveMs)}` : '';
  const summaryText = [`${cliRole} ${workerIcon(lead.state)} ${lead.state || ''}`.trim(), countTxt, liveTxt].filter(Boolean).join(' \u00b7 ');
  const isAlert = typeof lead.red === 'boolean' ? lead.red : (WORKER_FAIL_STATES.has(lead.state ?? '') || rows.some((r) => WORKER_FAIL_STATES.has(r.state ?? '')));
  const boxKey = `${cardKey}\0${lead.dispatchId || cliRole}`;
  const isOpen = kb.openWorkerBoxes.has(boxKey);
  const box = el('div', null, 'wbox' + (isOpen ? ' open' : ''));
  box.setAttribute('data-worker-box', '');
  const btn = /** @type {HTMLButtonElement} */ (el('button', null, 'wbox-hdr' + (isAlert ? ' is-alert' : '')));
  btn.type = 'button';
  btn.title = summaryText;
  btn.setAttribute('aria-expanded', String(isOpen));
  const chev = el('span', isOpen ? '\u25be' : '\u25b8');
  btn.append(el('span', summaryText, 'wbox-hdr-txt'), chev);
  const list = el('div', null, 'wbox-rows');
  list.onclick = (e) => e.stopPropagation();
  list.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); };
  for (const r of rows) {
    const row = el('div', null, 'wrow' + (r.isRetry ? ' is-retry' : '') + (r.isSubagent ? ' is-subagent' : '') + (WORKER_FAIL_STATES.has(r.state ?? '') ? ' is-fail' : ''));
    const l1 = el('div', null, 'wrow-l1');
    const l1Left = el('span', null, 'wrow-l1-left');
    if (r.num) l1Left.append(el('span', r.num, 'w-num'));
    l1Left.append(el('span', r.cli || '?', 'w-cli'), el('span', r.role || '?', 'w-role'));
    if (r.isSubagent) l1Left.append(el('span', 'in-session', 'w-sub'));
    const res = workerRowResult(r);
    const l1Right = el('span', null, 'wrow-l1-right');
    if (r.followUps && r.followUps > 0) {
      const fu = el('span', `\u21bb${r.followUps}`, 'fu-sym');
      fu.title = `${r.followUps} follow-up ${r.followUps === 1 ? 'turn' : 'turns'} (excluding first turn)`;
      l1Right.append(fu);
    }
    l1Right.append(el('span', res.text, res.cls));
    l1.append(l1Left, l1Right);

    const l2 = el('div', null, 'wrow-l2');
    const modelShort = r.modelShort || r.model || '\u2014';
    if (r.model) {
      const mWrap = el('span', null, 'w-model has-pop');
      mWrap.tabIndex = 0;
      mWrap.append(el('span', modelShort, 'w-model-txt'), popEl('Full model', el('code', r.model), 'pop pop-down'));
      l2.append(mWrap);
    } else {
      l2.append(el('span', modelShort, 'w-model'));
    }
    const startHHMM = formatLocalHHMM(r.startedAt);
    const dur = r.runMs != null
      ? ((WORKER_LIVE_STATES.has(r.state ?? '') && r.liveness === 'live') ? `running ${formatAge(r.runMs)}` : formatAge(r.runMs))
      : '';
    l2.append(el('span', [startHHMM, dur].filter(Boolean).join(' \u00b7 '), 'w-t'));
    row.append(l1, l2);
    list.append(row);
  }
  btn.onclick = (e) => {
    e.stopPropagation();
    const open = box.classList.toggle('open');
    if (open) kb.openWorkerBoxes.add(boxKey); else kb.openWorkerBoxes.delete(boxKey);
    btn.setAttribute('aria-expanded', String(open));
    chev.textContent = open ? '\u25be' : '\u25b8';
  };
  btn.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); };
  box.append(btn, list);
  return box;
}
