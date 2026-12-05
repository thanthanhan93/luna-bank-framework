import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../../../../infra/time.mjs';

/** @param {string} tag */
const mkNode = (tag) => {
  const attrs = new Map();
  const classes = new Set();
  /** @type {Record<string, any>} */
  const node = {
    tagName: tag.toUpperCase(),
    id: '',
    _cls: '',
    get className() { return node._cls; },
    set className(v) {
      node._cls = String(v || '');
      classes.clear();
      for (const c of node._cls.split(/\s+/).filter(Boolean)) classes.add(c);
    },
    textContent: '',
    title: '',
    type: '',
    hidden: false,
    value: '',
    style: {},
    children: [],
    classList: {
      /** @param {string} c */ contains: (c) => classes.has(c),
      /** @param {string} c @param {boolean} [f] */ toggle: (c, f) => {
        const on = f === undefined ? !classes.has(c) : !!f;
        if (on) classes.add(c);
        else classes.delete(c);
        node._cls = [...classes].join(' ');
        return on;
      },
    },
    /** @param {string} k @param {unknown} v */ setAttribute: (k, v) => {
      attrs.set(k, String(v));
      if (k === 'id') {
        node.id = String(v);
        byId.set(node.id, node);
      }
    },
    /** @param {string} k */ getAttribute: (k) => attrs.get(k) ?? null,
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    /** @param {...unknown} xs */ replaceChildren: (...xs) => { node.children = []; node.append(...xs); },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      /** @param {any} n @param {string} part */
      const matchPart = (n, part) => {
        if (!n.tagName) return false;
        const attrM = part.match(/^([a-zA-Z0-9]+)\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
        if (attrM) return n.tagName.toLowerCase() === attrM[1].toLowerCase() && n.getAttribute(attrM[2]) === attrM[3];
        if (part.startsWith('.')) return part.slice(1).split('.').every((c) => n.classList?.contains(c));
        return n.tagName.toLowerCase() === part.toLowerCase();
      };
      /** @type {any[]} */
      const out = [];
      /** @param {any} n */
      const walk = (n) => {
        for (const c of n.children || []) {
          if (matchPart(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(node);
      return out;
    },
    /** @param {string} sel */ querySelector: (sel) => node.querySelectorAll(sel)[0] || null,
    textAll: () => (node.textContent || '') + node.children.map((/** @type {any} */ c) => (c.textAll ? c.textAll() : c.textContent || '')).join(' '),
  };
  return node;
};

/** @type {Map<string, any>} */
const byId = new Map();
const pjNode = mkNode('select');
byId.set('pj', pjNode);

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => byId.get(id) ?? null,
  createElement: mkNode,
};

const { ui } = await import('../../core/state.mjs');
const { kb } = await import('../../core/kanban-state.mjs');
const {
  init,
  quotaBarRow,
  quotaErrorCard,
  renderQuota,
  ensureQuotaLoaded,
  renderQuestions,
  ensureQuestionsLoaded,
  kanbanSidebarEls,
} = await import('./sidebar.mjs');

/** @param {{ sidebarOpen?: boolean, sidebarTab?: string }} [st] @param {import('./sidebar.mjs').SidebarCallbacks} [extraCb] */
const mountSidebar = (st = { sidebarOpen: false, sidebarTab: 'questions' }, extraCb = {}) => {
  byId.clear();
  pjNode.value = '';
  byId.set('pj', pjNode);
  const root = mkNode('div');
  let saved = 0;
  let rendered = 0;
  init({
    getKanbanState: () => st,
    saveKanbanState: () => { saved += 1; },
    kanbanView: () => { rendered += 1; },
    ...extraCb,
  });
  const [rail, sb] = kanbanSidebarEls(/** @type {any} */ (root));
  return { root, rail, sb, getSaved: () => saved, getRendered: () => rendered };
};

test('quotaBarRow renders ok/warn/full thresholds and missing-slot dash', () => {
  const empty = /** @type {any} */ (quotaBarRow('5h', null));
  assert.match(empty.textAll(), /—/);
  assert.equal(empty.querySelector('.qt-bar').querySelector('i').style.width, '0%');

  const ok = /** @type {any} */ (quotaBarRow('5h', { usedPercent: 49, resetsAt: null }));
  assert.equal(ok.querySelector('.qt-bar').classList.contains('ok'), true);
  assert.equal(ok.querySelector('.qt-bar').querySelector('i').style.width, '49%');

  const warn = /** @type {any} */ (quotaBarRow('5h', { usedPercent: 50, resetsAt: null }));
  assert.equal(warn.querySelector('.qt-bar').classList.contains('warn'), true);

  const full = /** @type {any} */ (quotaBarRow('week', { usedPercent: 90, resetsAt: null }));
  assert.equal(full.querySelector('.qt-bar').classList.contains('full'), true);

  const err = /** @type {any} */ (quotaErrorCard('agy', 'failed'));
  assert.equal(err.classList.contains('qt-err'), true);
  assert.match(err.textAll(), /failed/);
});

test('renderQuota and ensureQuotaLoaded group CLIs, show rail dot, cache 30s, and handle failure', async () => {
  let fakeNow = 1_700_000_000_000;
  mountSidebar({ sidebarOpen: true, sidebarTab: 'quota' }, { now: () => fakeNow });
  let calls = 0;
  let failNext = false;
  ui.api = async () => {
    calls += 1;
    if (failNext) return /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      json: async () => ({
        rows: [
          { cli: 'agy', name: 'agy-1', session: { usedPercent: 91, resetsAt: null }, weekly: { usedPercent: 20, resetsAt: null } },
          { cli: 'claude', name: 'Claude', session: null, weekly: null, error: 'router down' },
        ],
        errors: {},
      }),
    }));
  };
  kb.quotaState = { data: null, error: null, fetchedAt: 0, inFlight: null };

  renderQuota();
  assert.match(byId.get('kquota').textAll(), /Loading quota\.\.\./);

  await ensureQuotaLoaded();
  assert.equal(calls, 1);
  assert.equal(byId.get('rail-quota-dot').hidden, false);
  assert.equal(byId.get('sb-quota-dot').hidden, false);
  assert.equal(byId.get('kquota').querySelectorAll('.qt-grp').length, 2);
  assert.equal(byId.get('kquota').querySelectorAll('.qt-card.qt-err').length, 1);

  await ensureQuotaLoaded();
  assert.equal(calls, 1, 'cached within 30s');

  fakeNow += 31_000;
  failNext = true;
  await ensureQuotaLoaded();
  assert.equal(calls, 2);
  assert.match(byId.get('kquota').textAll(), /Failed to load quota\./);
});

test('renderQuestions and ensureQuestionsLoaded filter by #pj, update badges, cache 30s, and handle failure', async () => {
  let fakeNow = 1_700_000_000_000;
  mountSidebar({ sidebarOpen: true, sidebarTab: 'questions' }, { now: () => fakeNow });
  const d1 = today();
  let calls = 0;
  let failNext = false;
  ui.api = async () => {
    calls += 1;
    if (failNext) return /** @type {Response} */ (/** @type {unknown} */ ({ ok: false, status: 500 }));
    return /** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      json: async () => ({
        rows: [
          { proj: 'alpha', item: 'a-1', key: 'ALP-1', title: 'One', at: `${d1} 08:00`, text: 'Q alpha', rec: 'A. Yes' },
          { proj: 'beta', item: 'b-1', key: 'BET-1', title: 'Two', at: `${d1} 09:00`, text: 'Q beta' },
        ],
      }),
    }));
  };
  kb.questionsState = { data: null, error: null, fetchedAt: 0, inFlight: null };

  await ensureQuestionsLoaded();
  assert.equal(calls, 2);
  assert.equal(byId.get('rail-q-count').textContent, '2');
  assert.equal(byId.get('sb-q-count').textContent, '2');
  assert.deepEqual(byId.get('sb-panel-questions').querySelectorAll('.q-proj-hdr').map((/** @type {any} */ n) => n.textAll().trim()), ['alpha · 1', 'beta · 1']);

  pjNode.value = 'alpha';
  renderQuestions();
  assert.equal(byId.get('rail-q-count').textContent, '1');
  assert.equal(byId.get('sb-panel-questions').querySelectorAll('.q-proj-hdr').length, 0);

  pjNode.value = 'gamma';
  renderQuestions();
  assert.equal(byId.get('rail-q-count').classList.contains('empty'), true);
  assert.match(byId.get('sb-panel-questions').textAll(), /Không có câu hỏi nào đang chờ\./);

  fakeNow += 31_000;
  failNext = true;
  await ensureQuestionsLoaded();
  assert.equal(calls, 3);
  assert.match(byId.get('sb-panel-questions').textAll(), /Failed to load questions\./);
});

test('questions focus survives a tile click when several projects are shown', async () => {
  mountSidebar({ sidebarOpen: true, sidebarTab: 'questions' }, { now: () => 1_700_000_000_000 });
  const d1 = today();
  const mk = (/** @type {string} */ proj, /** @type {number} */ n) => ({ proj, n, item: `${proj}-i`, key: '', title: '', at: `${d1} 0${n}:00`, text: `Q ${proj}${n}`, recLetter: 'A', rec: 'A', opts: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }] });
  ui.api = async (/** @type {string} */ path) => /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json: async () => (path.includes('done') ? { rows: [] } : { rows: [mk('alpha', 1), mk('alpha', 2), mk('beta', 1)] }) }));
  kb.questionsState = { data: null, error: null, fetchedAt: 0, inFlight: null };
  pjNode.value = '';
  await ensureQuestionsLoaded();
  const panel = byId.get('sb-panel-questions');
  assert.equal(panel.querySelectorAll('.q-card').length, 1);
  assert.match(panel.textAll(), /Q alpha1/);
  panel.querySelectorAll('.q-row')[0].onclick();
  assert.match(panel.querySelectorAll('.q-card')[0].textAll(), /Q alpha2/);
  panel.querySelectorAll('.q-tile')[1].onclick();
  assert.equal(panel.querySelectorAll('.q-card').length, 1);
  assert.match(panel.querySelectorAll('.q-card')[0].textAll(), /Q alpha2/);
});

test('kanbanSidebarEls wires rail buttons, tabs, and close button through callbacks', () => {
  const st = { sidebarOpen: false, sidebarTab: 'questions' };
  const { root, rail, sb, getSaved, getRendered } = mountSidebar(st);
  assert.equal(root.classList.contains('sidebar-open'), false);
  assert.ok(rail.querySelector('#rail-btn-questions') || byId.get('rail-btn-questions'));

  byId.get('rail-btn-quota').onclick();
  assert.equal(st.sidebarOpen, true);
  assert.equal(st.sidebarTab, 'quota');
  assert.equal(getSaved(), 1);
  assert.equal(getRendered(), 1);

  kb.quotaState = { data: { rows: [] }, error: null, fetchedAt: Date.now(), inFlight: null };
  kb.questionsState = { data: { rows: [] }, error: null, fetchedAt: Date.now(), inFlight: null };
  const tabQ = /** @type {any} */ (sb.querySelector('button[data-sb-tab="questions"]'));
  tabQ.onclick();
  assert.equal(st.sidebarTab, 'questions');
  assert.equal(tabQ.classList.contains('on'), true);

  byId.get('sb-close').onclick();
  assert.equal(st.sidebarOpen, false);
  assert.equal(getRendered(), 2);
});
