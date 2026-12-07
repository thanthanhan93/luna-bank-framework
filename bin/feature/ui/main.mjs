// Bank UI page entrypoint: wires views, navigation, status, and load lifecycle. Used by: bin/feature/ui/index.html.
import { el } from './core/api.mjs';
import { ui } from './core/state.mjs';
import { sc } from './core/files.mjs';
import { formatAge } from './core/time.mjs';
import { freshnessState, freshnessChipText } from './core/dashboard.mjs';
import { draw, buildRefs, show, init as initFiles } from './views/files.mjs';
import { dash, init as initDash, setDashRoute, getDashState } from './views/dashboard.mjs';
import { parseDashHash } from './core/dashboard-shell.mjs';
import { openGuards, init as initGuards } from './views/guards.mjs';
import { trashView, init as initTrash } from './views/trash.mjs';
import { kb } from './core/kanban-state.mjs';
import { closeDrawer } from './views/kanban/drawer.mjs';
import { kanbanView, restoreKanbanState, init as initBoard } from './views/kanban/board.mjs';

/** @param {string} id */
const $ = (id) => ui.$(id);
/** @param {string | number | boolean} s */
const qp = (s) => ui.qp(s);
/** @param {string} path @param {string} [method] */
const api = (path, method = 'GET') => ui.api(path, method);

const TKEY = 'bank-ui-theme';
const THEMES = ['indigo', 'light', 'dark', 'terminal'];

/** @param {string | null} t @returns {string} */
function applyTheme(t) {
  const theme = t && THEMES.includes(t) ? t : 'indigo';
  if (document.documentElement) {
    if (!document.documentElement.dataset) /** @type {any} */ (document.documentElement).dataset = {};
    document.documentElement.dataset.theme = theme;
  }
  const pop = $('theme-pop');
  if (pop) {
    for (const b of pop.querySelectorAll('button')) {
      b.classList.toggle('on', b.getAttribute('data-theme') === theme);
    }
  }
  return theme;
}

{
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(TKEY); } catch {}
  applyTheme(savedTheme);
  const btn = $('theme-btn');
  const pop = $('theme-pop');
  if (btn && pop) {
    /** @param {Event} [e] */
    btn.onclick = (e) => { e?.stopPropagation?.(); pop.classList.toggle('open'); };
    /** @param {Event} [e] */
    pop.onclick = (e) => { e?.stopPropagation?.(); };
    for (const b of pop.querySelectorAll('button')) {
      b.onclick = () => {
        const t = applyTheme(b.getAttribute('data-theme'));
        try { localStorage.setItem(TKEY, t); } catch {}
        pop.classList.remove('open');
      };
    }
    if (document.addEventListener) {
      document.addEventListener('click', () => pop.classList.remove('open'));
    }
  }
}

/** @type {{ text: string, isErr: boolean } | null} */
let commitMsg = null;
let committing = false;
let lastLoadedAt = 0;
/** @type {Promise<void> | null} */
let loadInFlight = null;

/** @param {string} b */
const FKEY = (b) => 'bank-ui-filters:' + b;
/** @param {string} b */
const PKEY = (b) => 'bank-ui-panel:' + b;

const panelState = { collapsed: false, width: 300 };
/** @type {string | null} */
let panelBank = null;
/** @type {string | null} */
let activeView = null;
/** @param {string | null} v */
const isAutoCollapseView = (v) => v === 'kanban' || v === 'trash';

/** @param {boolean} c */
function setSide(c) {
  const l = $('l');
  const tog = $('tog');
  if (!l || !tog) return;
  l.classList.toggle('collapsed', !!c);
  tog.textContent = c ? '⟩' : '⟨';
}

function savePanelState() {
  if (!ui.S.bank) return;
  try { localStorage.setItem(PKEY(ui.S.bank), JSON.stringify(panelState)); } catch {}
}

function restorePanelState() {
  if (!ui.S.bank || panelBank === ui.S.bank) return;
  panelBank = ui.S.bank;
  let raw = '';
  try { raw = localStorage.getItem(PKEY(ui.S.bank)) || ''; } catch {}
  /** @type {unknown} */
  let v;
  if (raw) {
    try { v = JSON.parse(raw); } catch (e) { console.error(e); }
  }
  if (v && typeof v === 'object') {
    const rec = /** @type {{ collapsed?: unknown, width?: unknown }} */ (v);
    panelState.collapsed = !!rec.collapsed;
    if (typeof rec.width === 'number' && rec.width >= 200 && rec.width <= 520) panelState.width = rec.width;
  }
  const l = $('l');
  if (l && l.style) l.style.width = panelState.width + 'px';
  setSide(panelState.collapsed);
}

/** @param {string} view */
function setActiveView(view) {
  const prev = activeView;
  activeView = view;
  const nav = $('views');
  if (nav) {
    for (const b of nav.querySelectorAll('button[data-view]')) {
      b.classList.toggle('on', b.getAttribute('data-view') === view);
    }
  }
  if (view !== prev) {
    setSide(isAutoCollapseView(view) ? true : panelState.collapsed);
  }
  if (view !== 'kanban' && kb.drawerPath) closeDrawer();
}

function renderFreshness() {
  const chipEl = $('freshness-chip');
  const txt = $('freshness-text');
  if (!chipEl || !txt) return;
  const st = freshnessState(ui.S.freshness);
  txt.textContent = freshnessChipText(st);
  const stale = !!(st && st.staleKinds.length);
  const running = !!(st && (st.snapshot.running || st.curate.running));
  chipEl.classList.toggle('stale', stale);
  chipEl.classList.toggle('running', !stale && running);
  chipEl.title = stale
    ? 'Missed background run — open Dashboard to run now.'
    : 'Last audit snapshot and background curate run.';
}

function renderStatus() {
  renderFreshness();
  const chipEl = $('status-chip');
  const txt = $('status-text');
  const cbtn = $('status-commit');
  if (!chipEl || !txt) return;
  const dirty = ui.S.dirty || 0;
  const aheadTxt = ui.S.ahead == null ? 'no upstream' : `${ui.S.ahead} unpushed`;
  const ageTxt = lastLoadedAt ? formatAge(Date.now() - lastLoadedAt) : '0s';
  const baseTxt = `${dirty} uncommitted · ${aheadTxt} · updated ${ageTxt} ago`;
  txt.textContent = commitMsg ? `${commitMsg.text} · ${baseTxt}` : baseTxt;
  chipEl.title = commitMsg ? commitMsg.text : 'Replaces Refresh, dirty and ahead badges. Auto-reloads on tab focus.';
  chipEl.classList.toggle('dirty', dirty > 0 || (ui.S.ahead != null && ui.S.ahead > 0));
  chipEl.classList.toggle('ok', !!(commitMsg && !commitMsg.isErr));
  chipEl.classList.toggle('err', !!(commitMsg && commitMsg.isErr));
  if (cbtn) cbtn.disabled = !dirty || committing;
}

function saveFilters() {
  if (!ui.S.bank) return;
  try {
    localStorage.setItem(
      FKEY(ui.S.bank),
      JSON.stringify({ q: $('q').value, k: $('k').value, pj: $('pj').value, s: $('s').value, hd: $('hd').checked, uc: $('uc').checked }),
    );
  } catch {}
}

function restoreFilters() {
  let raw = '';
  try { raw = localStorage.getItem(FKEY(ui.S.bank || '')) || ''; } catch {}
  /** @type {unknown} */
  let v;
  if (raw) {
    try { v = JSON.parse(raw); } catch (e) { console.error(e); }
  }
  if (!v || typeof v !== 'object') return;
  const rec = /** @type {{ q?: string, k?: string, pj?: string, s?: string, hd?: boolean, uc?: boolean }} */ (v);
  $('q').value = rec.q || '';
  $('pj').value = rec.pj || '';
  $('s').value = rec.s || 'created';
  $('hd').checked = !!rec.hd;
  $('uc').checked = !!rec.uc;
  selectKindTab(rec.k === 'kanban' ? '' : (rec.k || ''), { nav: false });
  syncPj();
}

/** @param {string} val */
async function loadTab(val) {
  const snapshot = ui.S;
  const response = await api('/api/tab?k=' + encodeURIComponent(val));
  if (!response.ok) throw new Error('Tab request failed: ' + response.status);
  /** @type {Record<string, [string, string, number, string]>} */
  const meta = await response.json();
  if (ui.S !== snapshot) return;
  for (const f of ui.S.files) {
    const m = meta[f.p];
    if (m) [f.summary, f.created, f.lines, f.mtime] = m;
  }
  draw();
  if (location.hash === '#kanban') kanbanView();
}

/** @param {string} val @param {{ nav?: boolean }} [opts] */
function selectKindTab(val, { nav = true } = {}) {
  const kindTabs = $('kinds').querySelectorAll('button[data-val]');
  kindTabs.forEach((/** @type {Element} */ t) => {
    const active = t.getAttribute('data-val') === val;
    t.classList.toggle('on', active);
    t.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  $('k').value = val;
  ui.semHits = null;
  if (ui.S.bank) loadTab(val).catch(console.error);
  draw();
  saveFilters();
  if (nav && location.hash === '#kanban') {
    location.hash = '';
  }
}

async function doCommit() {
  if (!ui.S.dirty || committing) return;
  const n = ui.S.dirty;
  if (!confirm(`Commit ${n} uncommitted change(s) in ${ui.S.bank} as a local snapshot?\nNothing is pushed.`)) return;
  committing = true;
  const btn = $('commit-btn');
  const sbtn = $('status-commit');
  if (btn) { btn.disabled = true; btn.textContent = 'Committing...'; }
  if (sbtn) { sbtn.disabled = true; sbtn.textContent = 'Committing...'; }
  try {
    const res = await api('/api/commit', 'POST');
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      if (data.committed) {
        let msg = 'Committed.';
        if (data.held && data.held.length) msg += ` Held back (possible secret): ${data.held.join(', ')}`;
        commitMsg = { text: msg, isErr: false };
      } else {
        commitMsg = { text: 'Nothing to commit', isErr: false };
      }
    } else {
      const errs = (data.messages && data.messages.length) ? data.messages.join('\n') : `Commit failed (status ${res.status})`;
      commitMsg = { text: errs, isErr: true };
    }
  } catch (e) {
    commitMsg = { text: 'Commit error: ' + (e instanceof Error ? e.message : String(e)), isErr: true };
  } finally {
    committing = false;
    if (sbtn) sbtn.textContent = 'Commit';
  }
  load();
}

/** @param {string} p @param {number} [max] */
function shortPath(p, max = 48) {
  if (!p || p.length <= max) return p;
  const keep = max - 1;
  const head = Math.ceil(keep / 2);
  const tail = Math.floor(keep / 2);
  return p.slice(0, head) + '…' + p.slice(-tail);
}

function renderWarn() {
  const w = $('warn');
  w.replaceChildren();
  if (ui.S.held && ui.S.held.length) {
    const h = el('div', null);
    h.id = 'warn-held';
    h.append(el('div', 'Held back (possible secret) — not committed or synced', 'warn-held-label'));
    for (const f of ui.S.held) {
      const row = el('div', shortPath(f.p), 'warn-held-file');
      row.title = f.secret ? `${f.p} (${f.secret})` : f.p;
      h.append(row);
    }
    w.append(h);
  }
  if (ui.S.dirty) {
    const b = el('div', null);
    b.id = 'warn-body';
    b.append(el('span', '⚠️'), el('span', `${ui.S.dirty} uncommitted change(s) in ${ui.S.bank}. Review changes with git -C ${ui.S.bank} status, or commit a local snapshot here.`));
    const act = el('div', null);
    act.id = 'warn-actions';
    const cbtn = el('button', `Commit ${ui.S.dirty} change${ui.S.dirty === 1 ? '' : 's'}`, 'btn btn-accent');
    cbtn.id = 'commit-btn';
    cbtn.onclick = doCommit;
    act.append(cbtn);
    w.append(b, act);
  }
  if (commitMsg) {
    const st = el('div', commitMsg.text, 'm' + (commitMsg.isErr ? ' err' : ''));
    st.id = 'warn-status';
    w.append(st);
  }
}

function syncMeasures() {
  const b = $('measures-btn');
  if (!b) return;
  const dashFiles = ui.S.files.filter((f) => /^work\/[^/]+\/docs\/audit-measures-dashboard\/[^/]+\.html$/.test(f.p));
  const last = dashFiles.length ? dashFiles.reduce((a, x) => ((x.p.split('/').pop() || '') > (a.p.split('/').pop() || '') ? x : a)) : null;
  if (!last) { b.style.display = 'none'; b.onclick = null; return; }
  b.style.display = '';
  b.onclick = () => window.open('/api/dashboard?project=' + qp(last.p.split('/')[1]), '_blank', 'noopener');
}

async function load() {
  const p = (async () => {
    /** @type {any} */
    const raw = await (await api('/api/state')).json();
    ui.S = raw;
    kb.questionsState.fetchedAt = 0;
    ui.S.files = raw.files.map((/** @type {[number, string, number, Record<string, unknown>?]} */ [dir, name, flags, rest]) => {
      const path = raw.dirs[dir] + '/' + name;
      return /** @type {import('./core/files.mjs').UiFile} */ ({
        ...rest,
        p: path,
        tracked: !!(flags & 1),
        ...((flags & 6) ? { curated: !!(flags & 2) } : {}),
        dir: path.startsWith('skills/') ? path.split('/').slice(0, 2).join('/') : raw.dirs[dir],
      });
    });
    lastLoadedAt = Date.now();
    $('bpath').textContent = ui.S.bank || '';
    renderStatus();
    syncMeasures();
    const tc = $('trash-cnt');
    if (tc) {
      if (ui.S.trash && ui.S.trash.length) { tc.textContent = String(ui.S.trash.length); tc.style.display = 'inline-block'; }
      else { tc.textContent = ''; tc.style.display = 'none'; }
    }
    if (ui.S.dirty || (ui.S.held && ui.S.held.length) || commitMsg) {
      renderWarn();
      $('warn').style.display = 'flex';
    } else {
      $('warn').style.display = 'none';
    }
    const pj = $('pj');
    const prev = pj.value;
    const projs = [...new Set(ui.S.files.map(sc).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    pj.replaceChildren(el('option', '◎ all projects', ''));
    pj.firstChild.value = '';
    for (const pr of projs.sort((a, b) => Number(b === 'global') - Number(a === 'global'))) {
      const opt = /** @type {HTMLOptionElement} */ (el('option', (pr === 'global' ? '🌐 ' : '📁 ') + pr));
      opt.value = pr;
      pj.append(opt);
    }
    if (projs.includes(prev)) pj.value = prev; else pj.value = '';
    syncPj();
    restorePanelState();
    restoreKanbanState();
    restoreFilters();
    await loadTab(location.hash === '#kanban' ? 'kanban' : $('k').value);
    draw();
    hashFile();
    fetchRefs();
  })();
  loadInFlight = p;
  try { await p; } finally { if (loadInFlight === p) loadInFlight = null; }
}

async function fetchRefs() {
  try {
    const r = await (await api('/api/refs')).json();
    const byPath = new Map(ui.S.files.map((f) => [f.p, f]));
    for (const [p, refs] of Object.entries(r.refs)) { const f = byPath.get(p); if (f) f.refs = /** @type {string[]} */ (refs); }
    draw();
    if (location.hash === '#kanban') kanbanView();
    if (ui.cur && location.hash === '#' + encodeURI(ui.cur)) {
      const doc = $('r').querySelector('.doc');
      const f = byPath.get(ui.cur);
      if (doc && f) {
        const old = doc.querySelector('.refs') || doc.querySelector('.doc-refs');
        if (old) doc.replaceChildren(...[...doc.children].map((/** @type {Element} */ c) => (c === old ? buildRefs(f) : c)));
      }
    }
  } catch {}
}

function hashFile() {
  let p = '';
  try { p = decodeURIComponent(location.hash.slice(1)); } catch {}
  if (p === 'guards') { ui.cur = null; setActiveView('guards'); draw(); openGuards(); }
  else if (p === 'kanban') { setActiveView('kanban'); ui.cur = null; draw(); kanbanView(); loadTab('kanban').catch(console.error); $('r').scrollTop = 0; }
  else if (p === 'trash') { ui.cur = null; setActiveView('trash'); draw(); trashView(); $('r').scrollTop = 0; }
  else if (p === 'files') {
    ui.cur = null;
    setActiveView('files');
    draw();
    const emp = el('div', null, 'empty');
    emp.append(el('p', 'Pick a file on the left to read it.', 'm'));
    $('r').replaceChildren(emp);
    $('r').scrollTop = 0;
  }
  else if (p && p !== ui.cur && ui.S.files.some((f) => f.p === p)) show(p);
  else {
    const dr = parseDashHash(p, getDashState().topic);
    if (dr.isDash) {
      if ($('k').value === 'kanban') selectKindTab('', { nav: false });
      ui.cur = null;
      setDashRoute(dr.lens, dr.topic);
      setActiveView('dash');
      draw();
      if (ui.S.files.length) dash(); else $('r').replaceChildren(el('div', 'No files in bank.', 'm empty-msg'));
      $('r').scrollTop = 0;
    }
  }
}

function home() {
  if ($('k').value === 'kanban') selectKindTab('', { nav: false });
  if (location.hash) location.hash = ''; else hashFile();
}
window.onhashchange = hashFile;

if ($('home')) $('home').onclick = home;
if ($('freshness-chip')) $('freshness-chip').onclick = home;
$('guide-btn').onclick = () => window.open('/guide/', '_blank', 'noopener');

if ($('views')) {
  for (const b of $('views').querySelectorAll('button[data-view]')) {
    b.onclick = () => {
      const v = b.getAttribute('data-view');
      if (v === 'dash') home();
      else if (v === 'files') {
        if (ui.cur && ui.S.files.some((f) => f.p === ui.cur)) {
          if (location.hash !== '#' + encodeURI(ui.cur)) location.hash = '#' + encodeURI(ui.cur);
          else setActiveView('files');
        } else location.hash = '#files';
      }
      else if (v === 'kanban') location.hash = '#kanban';
      else if (v === 'guards') location.hash = '#guards';
      else if (v === 'trash') location.hash = '#trash';
    };
  }
}
if ($('status-commit')) $('status-commit').onclick = doCommit;
if ($('tog')) {
  $('tog').onclick = () => {
    const next = !$('l').classList.contains('collapsed');
    if (!isAutoCollapseView(activeView)) {
      panelState.collapsed = next;
      savePanelState();
    }
    setSide(next);
  };
}
if ($('l-resize') && document.addEventListener) {
  /** @param {MouseEvent} ev */
  $('l-resize').onmousedown = (ev) => {
    ev.preventDefault();
    const l = $('l');
    const h = $('l-resize');
    h.classList.add('dragging');
    /** @param {MouseEvent} e */
    const onMove = (e) => {
      const w = Math.min(520, Math.max(200, e.clientX));
      panelState.width = w;
      l.style.width = w + 'px';
    };
    const onUp = () => {
      h.classList.remove('dragging');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      savePanelState();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };
}

async function reloadOnFocus() {
  if (loadInFlight) return;
  try {
    const response = await api('/api/stamp');
    if (!response.ok) throw new Error('Stamp request failed: ' + response.status);
    const { stamp } = await response.json();
    if (stamp !== ui.S.stamp && !loadInFlight) await load();
  } catch (err) { console.error(err); }
}
if (document.addEventListener) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reloadOnFocus();
  });
}
if (window.addEventListener) {
  window.addEventListener('focus', reloadOnFocus);
}
if (typeof setInterval === 'function') setInterval(renderStatus, 10000);

async function doSem() {
  const q = $('q').value.trim();
  if (!q) return;
  ui.semHits = null;
  const t = $('t');
  t.replaceChildren(el('p', 'searching...', 'm empty-msg'));
  try {
    await load();
    const res = await api('/api/search?q=' + qp(q));
    ui.semHits = await res.json();
  } catch (e) {
    ui.semHits = { status: 'Search error: ' + (e instanceof Error ? e.message : String(e)), hits: [] };
  }
  draw();
}
$('sem').onclick = doSem;
/** @param {KeyboardEvent} e */
$('q').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doSem(); } };

/** @param {{ refreshDash?: boolean }} [opts] */
function syncView({ refreshDash = false } = {}) {
  ui.semHits = null;
  draw();
  saveFilters();
  if (location.hash === '#kanban') kanbanView();
  else if (refreshDash && !ui.cur && parseDashHash(location.hash).isDash) dash();
}
$('s').onchange = () => syncView();

function syncPj() { $('pj').classList.toggle('on', !!$('pj').value); }
for (const id of ['q', 'k', 'pj', 'hd', 'uc']) {
  $(id).oninput = () => { if (id === 'pj') syncPj(); syncView({ refreshDash: id === 'pj' }); };
}

const tabs = $('kinds').querySelectorAll('button[data-val]');
tabs.forEach((/** @type {HTMLElement} */ tab, /** @type {number} */ idx) => {
  tab.onclick = () => selectKindTab(tab.getAttribute('data-val') || '');
  /** @param {KeyboardEvent} e */
  tab.onkeydown = (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = /** @type {HTMLElement} */ (tabs[(idx + 1) % tabs.length]);
      next.focus();
      next.click();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = /** @type {HTMLElement} */ (tabs[(idx - 1 + tabs.length) % tabs.length]);
      prev.focus();
      prev.click();
    }
  };
});

initFiles({ setActiveView, home, load });
initDash({ selectKindTab, onRunStarted: () => { renderFreshness(); } });
initGuards({ home });
initTrash({ load });
initBoard({ home, load, now: () => Date.now() });
load();
