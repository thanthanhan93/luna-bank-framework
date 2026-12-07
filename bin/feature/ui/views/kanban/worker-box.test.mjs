import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @param {string} tag */
const mkNode = (tag) => {
  const attrs = new Map();
  const classes = new Set();
  /** @type {Record<string, any>} */
  const node = {
    tagName: tag.toUpperCase(),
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
    tabIndex: -1,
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
    /** @param {string} k @param {unknown} v */ setAttribute: (k, v) => { attrs.set(k, String(v)); },
    /** @param {string} k */ getAttribute: (k) => attrs.get(k) ?? null,
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    click: () => { node.onclick?.({ stopPropagation() {} }); },
    /** @param {string} sel */ querySelectorAll: (sel) => {
      /** @param {any} n @param {string} part */
      const matchPart = (n, part) => {
        if (!n.tagName) return false;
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

/** @type {Record<string, unknown>} */ (globalThis).document = { createElement: mkNode };

const { kb } = await import('../../core/kanban-state.mjs');
const { formatLocalHHMM } = await import('../../core/kanban.mjs');
const { popEl, workerBoxEl } = await import('./worker-box.mjs');

test('popEl builds popover with label and string or element body', () => {
  const strPop = /** @type {any} */ (popEl('Blocked reason', 'missing key', 'pop pop-down'));
  assert.equal(strPop.className, 'pop pop-down');
  assert.equal(strPop.querySelector('.pop-lbl')?.textContent, 'Blocked reason');
  assert.match(strPop.textAll(), /missing key/);

  const codeEl = mkNode('code');
  codeEl.textContent = 'gemini-4-hydrogen-medium';
  const elPop = /** @type {any} */ (popEl('Full model', /** @type {any} */ (codeEl)));
  assert.equal(elPop.querySelector('code')?.textContent, 'gemini-4-hydrogen-medium');
});

test('workerBoxEl renders collapsed summary, alert state, retry indentation, local time, and persists open state in kb', () => {
  kb.openWorkerBoxes = new Set();
  const startedAt = '2026-12-01T10:01:00.000Z';
  const lead = {
    cli: 'claude',
    role: 'lead',
    state: 'running',
    n: 2,
    m: 3,
    liveMs: 120_000,
    dispatchId: 'd-lead',
    rows: [
      { num: '1.', cli: 'agy', role: 'researcher', state: 'succeeded', model: 'gemini-4-hydrogen-medium', modelShort: 'hydrogen-med', startedAt, runMs: 60_000 },
      { num: '2.', cli: 'agy', role: 'implementer', state: 'failed', startedAt, runMs: 90_000 },
      { num: '2b', cli: 'agy', role: 'implementer', state: 'running', liveness: 'live', isRetry: true, startedAt, runMs: 30_000 },
    ],
  };

  const box = /** @type {any} */ (workerBoxEl(lead, 'work/p/backlog/run.md'));
  assert.equal(box.classList.contains('open'), false);
  const hdr = box.querySelector('.wbox-hdr');
  assert.equal(hdr.classList.contains('is-alert'), true, 'failed child marks box alert');
  assert.equal(hdr.getAttribute('aria-expanded'), 'false');
  assert.match(hdr.textAll().replace(/\s+/g, ' '), /claude lead ● running · 2\/3 · live 2m/);
  const hdrCli = hdr.querySelector('.w-cli');
  const hdrRole = hdr.querySelector('.w-role');
  assert.equal(hdrCli.classList.contains('cli-claude'), true, 'header cli gets cli colour class');
  assert.equal(hdrRole.classList.contains('role-lead'), true, 'header role gets role colour class');

  let hdrStopped = false;
  hdr.onclick({ stopPropagation() { hdrStopped = true; } });
  assert.equal(hdrStopped, true);
  assert.equal(box.classList.contains('open'), true);
  assert.equal(hdr.getAttribute('aria-expanded'), 'true');
  assert.equal(kb.openWorkerBoxes.has('work/p/backlog/run.md\0d-lead'), true);

  const rerendered = /** @type {any} */ (workerBoxEl(lead, 'work/p/backlog/run.md'));
  assert.equal(rerendered.classList.contains('open'), true, 're-render preserves open state from kb.openWorkerBoxes');

  const rows = box.querySelectorAll('.wrow');
  assert.equal(rows.length, 3);
  assert.equal(rows[0].querySelector('.w-cli').classList.contains('cli-agy'), true, 'row cli gets cli colour class');
  assert.equal(rows[0].querySelector('.w-role').classList.contains('role-researcher'), true, 'row role gets role colour class');
  assert.equal(rows[1].querySelector('.w-role').classList.contains('role-implementer'), true);
  assert.equal(rows[0].querySelector('.w-ok')?.textContent, '✓ ok');
  assert.match(rows[0].querySelector('.w-model')?.querySelector('.pop')?.textAll() || '', /gemini-4-hydrogen-medium/);
  assert.equal(rows[0].querySelector('.w-t')?.textContent, `${formatLocalHHMM(startedAt)} · 1m`);
  assert.equal(rows[1].classList.contains('is-fail'), true);
  assert.equal(rows[1].querySelector('.w-model')?.textContent, '—');
  assert.equal(rows[2].classList.contains('is-retry'), true);
  assert.match(rows[2].querySelector('.w-t')?.textContent || '', /running 30s/);

  const list = box.querySelector('.wbox-rows');
  let listKeyStopped = false;
  list.onkeydown({ key: 'Enter', stopPropagation() { listKeyStopped = true; } });
  assert.equal(listKeyStopped, true);
});

test('workerBoxEl renders follow-up mark ↻N beside result (hidden at 0) and flush-left nested numbering', () => {
  kb.openWorkerBoxes = new Set();
  const startedAt = '2026-12-01T10:01:00.000Z';
  const lead = {
    cli: 'claude',
    role: 'lead',
    state: 'running',
    n: 3,
    m: 3,
    liveMs: 120_000,
    dispatchId: 'd-lead-fu',
    rows: [
      { num: '1.', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', followUps: 2, startedAt, runMs: 120_000 },
      { num: '2.', cli: 'agy', role: 'implementer', state: 'succeeded', followUps: 0, startedAt, runMs: 60_000 },
      { num: '2.1', cli: 'codex', role: 'tester', state: 'succeeded', followUps: 1, startedAt, runMs: 30_000 },
    ],
  };

  const box = /** @type {any} */ (workerBoxEl(lead, 'work/p/backlog/fu.md'));
  const rows = box.querySelectorAll('.wrow');
  assert.equal(rows.length, 3);

  const fu0 = rows[0].querySelector('.fu-sym');
  assert.ok(fu0, 'lead row with 2 follow-ups shows .fu-sym');
  assert.equal(fu0.textContent, '\u21bb2');
  assert.match(fu0.title, /2 follow-up turns/i);
  assert.equal(rows[0].classList.contains('is-retry'), false);

  assert.equal(rows[1].querySelector('.fu-sym'), null, 'row with 0 follow-ups hides .fu-sym');
  assert.equal(rows[1].classList.contains('is-retry'), false);

  assert.equal(rows[2].querySelector('.w-num')?.textContent, '2.1');
  const fu2 = rows[2].querySelector('.fu-sym');
  assert.ok(fu2, 'nested child row with 1 follow-up shows .fu-sym');
  assert.equal(fu2.textContent, '\u21bb1');
  assert.match(fu2.title, /1 follow-up turn/i);
  assert.equal(rows[2].classList.contains('is-retry'), false);
});

test('workerBoxEl renders is-subagent class and in-session mark only on subagent rows', () => {
  kb.openWorkerBoxes = new Set();
  const startedAt = '2026-12-06T10:00:00.000Z';
  const lead = {
    cli: 'claude',
    role: 'lead',
    state: 'running',
    dispatchId: 'd-sub-mark',
    rows: [
      { num: '1.', cli: 'claude', role: 'lead', state: 'running', liveness: 'live', startedAt, runMs: 60_000 },
      { num: '2.', cli: 'claude', role: 'explore', state: 'succeeded', isSubagent: true, startedAt, runMs: 15_000 },
    ],
  };

  const box = /** @type {any} */ (workerBoxEl(lead, 'work/p/backlog/sub.md'));
  const rows = box.querySelectorAll('.wrow');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].classList.contains('is-subagent'), false);
  assert.equal(rows[0].querySelector('.w-sub'), null);
  assert.equal(rows[1].classList.contains('is-subagent'), true);
  assert.equal(rows[1].querySelector('.w-sub')?.textContent, 'in-session');
});

test('workerBoxEl shows the yellow retry pill only on a retried lead box header, with tooltip naming the old dispatch', () => {
  kb.openWorkerBoxes = new Set();
  const startedAt = '2026-12-07T10:00:00.000Z';
  const lead = {
    cli: 'opencode',
    role: 'lead',
    state: 'failed',
    dispatchId: 'ctx_retry_new',
    retryOfDispatchId: 'ctx_c9a8fe85f080',
    n: 1,
    m: 1,
    rows: [
      { num: '1.', cli: 'opencode', role: 'lead', state: 'failed', isRetry: false, dispatchId: 'ctx_retry_new', startedAt, runMs: 30_000 },
    ],
  };

  const box = /** @type {any} */ (workerBoxEl(lead, 'work/p/backlog/retry.md'));
  const hdrTxt = box.querySelector('.wbox-hdr-txt');
  const pill = hdrTxt.querySelector('.retry-sym');
  assert.ok(pill, 'retried lead box header shows .retry-sym');
  assert.equal(pill.textContent, 'retry');
  assert.equal(pill.title, 'retry c\u1ee7a ctx_c9a8fe85f080');
  assert.equal(hdrTxt.textAll().replace(/\s+/g, ' '), 'opencode lead retry \u2716 failed \u00b7 1/1', 'pill sits right after the role, before the state tail');

  const rows = box.querySelectorAll('.wrow');
  assert.equal(rows[0].classList.contains('is-retry'), true, "the retried lead's own row keeps the yellow border via its dispatchId");

  const plain = /** @type {any} */ (workerBoxEl({ ...lead, retryOfDispatchId: null }, 'work/p/backlog/fresh.md'));
  assert.equal(plain.querySelector('.wbox-hdr-txt').querySelector('.retry-sym'), null, 'fresh lead box has no retry pill');
  assert.equal(plain.querySelectorAll('.wrow')[0].classList.contains('is-retry'), false, 'fresh lead row has no yellow border');
});
