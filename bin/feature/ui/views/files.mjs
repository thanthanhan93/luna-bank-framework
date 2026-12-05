// Bank UI files tree and document viewer. Used by: bin/feature/ui/main.mjs, bin/feature/ui/views/dashboard.mjs.
import { el } from '../core/api.mjs';
import { render } from '../core/markdown.mjs';
import { chip, stateChips } from '../core/chips.mjs';
import { sc, isBacklogItem, isOpenWork, rowName, workType, sumOf, topDir, refKindLabel } from '../core/files.mjs';
import { ui } from '../core/state.mjs';

/** @typedef {import('../core/files.mjs').UiFile} UiFile */
/** @typedef {{ setActiveView?: (view: string) => void, home?: () => void, load?: () => void }} FilesCallbacks */

/** @type {FilesCallbacks} */
let cb = {};

/**
 * @param {FilesCallbacks} callbacks
 */
export function init(callbacks) {
  cb = callbacks;
}

/**
 * @param {Pick<UiFile, 'p'>} f
 * @returns {HTMLElement}
 */
export const scopeChip = (f) => chip(sc(f), sc(f) === 'global' ? 'chip-global' : '');

/**
 * @param {string} title
 * @param {HTMLElement[]} rows
 * @param {string} key
 * @param {boolean} filtering
 * @param {{ kind: string, scope: string, rest: string }} [head]
 * @returns {HTMLDetailsElement}
 */
export function group(title, rows, key, filtering, head) {
  const d = /** @type {HTMLDetailsElement} */ (el('details'));
  d.open = filtering || ui.opened.has(key);
  d.ontoggle = () => { if (!filtering) d.open ? ui.opened.add(key) : ui.opened.delete(key); };
  const sum = el('summary');
  if (head) {
    d.className = 'g-' + head.kind + (ui.$('k').value ? ' hide-g-kind' : '') + (head.scope === 'global' ? ' g-global' : '');
    sum.append(el('span', head.kind, 'g-kind'), chip(head.scope, head.scope === 'global' ? 'chip-global' : ''), el('span', head.rest, 'g-title g-rest'));
  } else {
    sum.append(el('span', title, 'g-title'));
  }
  sum.append(el('span', String(rows.length), 'badge'));
  d.append(sum, ...rows);
  return d;
}

/**
 * @param {UiFile} f
 * @param {boolean} flat
 * @param {boolean} [pinned]
 * @returns {HTMLElement}
 */
export function row(f, flat, pinned = false) {
  const isOv = /^knowledge\/[^/]+\/overview\.md$/.test(f.p);
  let cls = 'f' + (f.p === ui.cur ? ' on' : '');
  if (isOv) cls += ' f-overview';
  if (f.dead) cls += ' f-dead';
  if (f.status === 'done' || f.state === 'done') cls += ' f-done';
  const s = ui.$('s').value, r = el('div', null, cls);
  r.title = f.p; r.tabIndex = 0; r.setAttribute('role', 'button'); r.setAttribute('aria-label', f.p);
  r.onclick = () => { ui.fromTree = true; show(f.p); };
  r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.fromTree = true; show(f.p); } };

  const main = el('div', rowName(f, flat), 'f-main');

  const sub = el('div', null, 'f-sub');
  const kind = f.p.split('/')[0];
  if (flat) sub.append(el('span', kind, 'pill pill-' + kind), scopeChip(f));
  else if (pinned) sub.append(scopeChip(f));
  const wt = workType(f.p);
  if (wt && !pinned) {
    if (wt === 'backlog' && f.kind) sub.append(chip(f.kind, 'chip-t chip-t-' + f.kind));
    else sub.append(chip(wt, 'chip-t chip-t-' + wt));
  }
  if (sumOf(f)) sub.append(el('span', f.summary ?? '', 'f-sum'));

  if (isOv) sub.append(chip('overview', 'chip-overview'));
  if (f.curated === true) sub.append(chip('curated', 'chip-curated'));
  else if (f.curated === false) sub.append(chip('uncurated', 'chip-uncurated'));
  if (f.status || f.state) for (const c of stateChips(f)) sub.append(c);
  if (f.dead) sub.append(chip('dead', 'chip-dead'));

  const meta = el('div', null, 'f-meta');
  meta.append(el('span', (s === 'modified' ? f.mtime : f.created) || '', 'f-date'));
  if (f.refs?.length) {
    const ref = el('span', '↩ ' + f.refs.length, 'badge ref-badge');
    ref.title = `referenced by ${f.refs.length} file${f.refs.length === 1 ? '' : 's'}`;
    meta.append(ref);
  }
  sub.append(meta);

  r.append(main, sub);
  return r;
}

/**
 * @param {UiFile[]} list
 * @returns {UiFile[]}
 */
export const baseSort = (list) => {
  const s = ui.$('s').value;
  return list.sort((a, b) => {
    if (s === 'name') {
      const an = (a.p.split('/').pop() ?? '').replace(/\.md$/, '');
      const bn = (b.p.split('/').pop() ?? '').replace(/\.md$/, '');
      return an.localeCompare(bn);
    }
    if (s === 'modified') return -(a.mtime || '').localeCompare(b.mtime || '');
    return -(a.created || '0000').localeCompare(b.created || '0000');
  });
};

/**
 * @param {string} [kind]
 * @returns {UiFile[]}
 */
export function filterFiles(kind = ui.$('k').value) {
  const q = ui.$('q').value.toLowerCase(), pj = ui.$('pj').value, hd = ui.$('hd').checked, uc = ui.$('uc').checked;
  return ui.S.files.filter((f) => (!hd || !f.dead) && (!uc || (f.curated === false && workType(f.p) !== 'stub')) && (!kind || (kind === 'kanban' ? isBacklogItem(f) : f.p.startsWith(kind + '/'))) && (!pj || sc(f) === pj) && (f.p + ' ' + (f.summary || '')).toLowerCase().includes(q));
}

export function draw() {
  const q = ui.$('q').value.toLowerCase(), k = ui.$('k').value, pj = ui.$('pj').value, hd = ui.$('hd').checked, filtering = !!q, t = ui.$('t'), st0 = t.scrollTop;
  t.replaceChildren();
  if (ui.semHits !== null) {
    const semHeader = ['semantic search · knowledge only', ui.semHits.status].filter(Boolean).join(' · ');
    if (semHeader) t.append(el('p', semHeader, 'm'));
    const hits = ui.semHits.hits.filter((h) => {
      const f = ui.S.files.find((x) => x.p === h.path);
      return f && (!hd || !f.dead) && (!k || (k === 'kanban' ? isBacklogItem(f) : f.p.startsWith(k + '/'))) && (!pj || sc(f) === pj);
    });
    if (!hits.length) {
      t.append(el('p', 'No semantic matches.', 'm empty-msg'));
    } else {
      for (const h of hits) {
        const f = ui.S.files.find((x) => x.p === h.path);
        if (!f) continue;
        const r = row(f, true);
        r.onclick = () => show(f.p);
        r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(f.p); } };
        const scoreTxt = h.cos != null ? `cos=${h.cos.toFixed(3)}` : `bm25=${(h.bm25 ?? 0).toFixed(2)}`;
        const sub = r.querySelector('.f-sub'), meta = r.querySelector('.f-meta');
        if (sub) {
          if (meta) sub.insertBefore(chip(h.via), meta);
          else sub.append(chip(h.via));
          if (meta) sub.insertBefore(el('span', scoreTxt, 'm'), meta);
          else sub.append(el('span', scoreTxt, 'm'));
        }
        t.append(r);
      }
    }
    return;
  }
  const fs = filterFiles();

  /** @type {Record<string, UiFile[]>} */
  const g = {};
  for (const f of fs) (g[topDir(f)] ||= []).push(f);
  const open = fs.filter(isOpenWork);
  if (open.length) {
    const rows = baseSort([...open]).map((f) => row(f, false, true));
    const pg = group('📌 Open work', rows, '#open', filtering); pg.classList.add('pin'); t.append(pg);
  }
  /** @param {string} d @returns {[number, string, string]} */
  const ord = (d) => { const [kind, scope] = d.split('/'); return [ui.S.kinds.indexOf(kind), scope === 'global' ? '' : scope || '', d]; };
  for (const dir of Object.keys(g).sort((a, b) => { const x = ord(a), y = ord(b); return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2].localeCompare(y[2]); })) {
    const [kind, scope = '', ...rest] = dir.split('/');
    let filesInDir = baseSort([...g[dir]]);
    if (kind === 'knowledge' && rest.length === 0 && scope) {
      const ovIdx = filesInDir.findIndex((f) => f.p.endsWith('/overview.md'));
      if (ovIdx >= 0) {
        const [ov] = filesInDir.splice(ovIdx, 1);
        filesInDir = [ov, ...filesInDir];
      }
    }
    /** @type {Record<string, UiFile[]>} */
    const subs = {};
    /** @type {HTMLElement[]} */
    const rows = [];
    for (const f of filesInDir) f.dir === dir ? rows.push(row(f, false)) : (subs[f.dir.slice(dir.length + 1)] ||= []).push(f);
    /** @param {string} key */
    const newest = (key) => subs[key].reduce((m, f) => (f.mtime ?? '') > m ? (f.mtime ?? '') : m, '');
    for (const sub of Object.keys(subs).sort((a, b) => newest(b).localeCompare(newest(a)) || a.localeCompare(b))) {
      const sg = group(sub, subs[sub].map((f) => row(f, false)), dir + '/' + sub, filtering); sg.classList.add('g-sub'); rows.push(sg);
    }
    const tg = group(dir, rows, dir, filtering, { kind, scope, rest: rest.join('/') });
    const badge = tg.querySelector(':scope > summary > .badge');
    if (badge) badge.textContent = String(filesInDir.length);
    t.append(tg);
  }
  if (!fs.length) t.append(el('p', 'No matching files found.', 'm empty-msg'));
  t.scrollTop = st0;
  if (ui.cur) {
    if (!ui.fromTree && !ui.fromDash) {
      const on = t.querySelector('.pin .f.on') || t.querySelector('details:not(.pin) .f.on') || t.querySelector('.f.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
    }
    ui.fromTree = false; ui.fromDash = false;
  }
}

export const REF_CAP = 10;

/**
 * @param {Pick<UiFile, 'refs'>} f
 * @returns {HTMLElement}
 */
export function buildRefs(f) {
  const rl = f.refs || [];
  if (!rl.length) return el('p', 'Referenced by: none', 'm doc-refs');
  const det = el('details', null, 'refs');
  const sum = el('summary');
  sum.append(`Referenced by ${rl.length} file${rl.length === 1 ? '' : 's'}`);
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const p of rl) {
    const lbl = refKindLabel(p);
    if (!groups.has(lbl)) groups.set(lbl, []);
    groups.get(lbl)?.push(p);
  }
  const order = /** @type {Record<string, number>} */ ({ rules: 0, knowledge: 1, skills: 2, docs: 3, 'work logs': 4, work: 5 });
  const labels = [...groups.keys()].sort((a, b) => (order[a] ?? 99) - (order[b] ?? 99) || a.localeCompare(b));
  for (const lbl of labels) sum.append(chip(`${lbl} ${(groups.get(lbl) ?? []).length}`));
  det.append(sum);

  const body = el('div', null, 'refs-body');
  /** @param {string} p */
  const mkLink = (p) => { const a = /** @type {HTMLAnchorElement} */ (el('a', p)); a.href = '#' + encodeURI(p); return a; };
  for (const lbl of labels) {
    const list = groups.get(lbl) ?? [];
    const grp = el('div', null, 'grp');
    grp.append(el('div', `${lbl} (${list.length})`, 'grp-h'));
    const stubs = lbl === 'work logs' ? list.filter((p) => workType(p) === 'stub') : [];
    const main = lbl === 'work logs' ? list.filter((p) => workType(p) !== 'stub') : list;
    const linksBox = el('div', null, 'refs-links');
    for (const p of main.slice(0, REF_CAP)) linksBox.append(mkLink(p));
    grp.append(linksBox);
    if (main.length > REF_CAP) {
      const ctrl = el('div', null, 'refs-ctrl');
      const moreBtn = /** @type {HTMLButtonElement} */ (el('button', `show all ${main.length}`, 'btn btn-sm'));
      moreBtn.type = 'button';
      moreBtn.onclick = () => { linksBox.replaceChildren(...main.map(mkLink)); ctrl.replaceChildren(); };
      ctrl.append(moreBtn);
      grp.append(ctrl);
    }
    if (stubs.length) {
      const stubBox = el('div', null, 'refs-stubs');
      const line = el('div', null, 'refs-stub-line');
      line.append(el('span', `+ ${stubs.length} stub log${stubs.length === 1 ? '' : 's'} (hidden)`));
      const sbtn = /** @type {HTMLButtonElement} */ (el('button', 'show', 'btn btn-sm'));
      sbtn.type = 'button';
      sbtn.onclick = () => { stubBox.replaceChildren(...stubs.map(mkLink)); };
      line.append(sbtn);
      stubBox.append(line);
      grp.append(stubBox);
    }
    body.append(grp);
  }
  det.append(body);
  return det;
}

/**
 * @param {string} p
 * @param {{ fromKanban?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export async function show(p, opts) {
  if (opts?.fromKanban) ui.fromKanban = true;
  const f = ui.S.files.find((x) => x.p === p);
  if (!f) return;
  ui.cur = p; ui.opened.add(topDir(f)); ui.opened.add(f.dir);
  cb.setActiveView?.('files');
  if (location.hash !== '#' + encodeURI(p)) location.hash = '#' + encodeURI(p);
  const kb = document.activeElement?.classList.contains('f');
  draw();
  if (kb) /** @type {HTMLElement | null} */ (ui.$('t').querySelector('.f.on'))?.focus();
  const text = await (await ui.api('/api/file?p=' + ui.qp(p))).text();
  if (ui.cur !== p) return;
  const md = p.endsWith('.md'), r = ui.$('r'), del = el('button', 'Delete', 'btn btn-danger'), tog = el('button', ui.raw ? 'Rendered' : 'Raw', 'btn'), cls = el('button', '✕', 'btn');
  const backToKanban = ui.fromKanban;
  ui.fromKanban = false;
  cls.title = backToKanban ? 'Back to kanban' : 'Back to dashboard';
  cls.setAttribute('aria-label', cls.title);
  cls.onclick = backToKanban ? () => { location.hash = '#kanban'; } : (cb.home ?? null);
  tog.onclick = () => { ui.raw = !ui.raw; ui.fromKanban = backToKanban; show(p); };
  del.onclick = async () => {
    if (!confirm(`Delete ${p}?\nMoves to Trash, restorable.` + (f.refs?.length ? '\n\nReferenced by:\n' + f.refs.join('\n') : ''))) return;
    const res = await ui.api('/api/file?p=' + ui.qp(p), 'DELETE');
    if (!res.ok) return alert('delete failed: ' + await res.text());
    ui.cur = null; location.hash = backToKanban ? '#kanban' : '';
    const msg = el('div', null, 'empty'); msg.append(el('p', `Deleted ${p}. Restore it from Trash.`, 'm'));
    r.replaceChildren(msg); cb.load?.();
  };
  const body = el('div', null, 'doc-body');
  if (ui.raw || !md) body.append(el('pre', text));
  else body.innerHTML = render(text, ui.knownPaths());
  const bar = el('div', null, 'doc-bar'); bar.append(del);
  if (md) bar.append(tog);
  if (p.endsWith('.html')) {
    const o = /** @type {HTMLAnchorElement} */ (el('a', 'Open in browser', 'btn'));
    o.href = '/api/open?p=' + ui.qp(p); o.target = '_blank'; o.rel = 'noopener'; bar.append(o);
  }
  bar.append(cls);
  const doc = el('article', null, 'doc');
  doc.append(el('h2', p, 'doc-path'), el('p', [`${f.lines} lines`, 'created ' + (f.created || '?'), 'modified ' + f.mtime, f.tracked ? 'git-tracked' : 'untracked'].join(' · '), 'm doc-meta'), bar, body, buildRefs(f));
  r.replaceChildren(doc);
}
