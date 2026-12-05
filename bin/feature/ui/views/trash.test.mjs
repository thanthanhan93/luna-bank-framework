import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @param {string} tag */
const mkNode = (tag) => {
  /** @type {Record<string, any>} */
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    type: '',
    children: [],
    /** @param {...unknown} xs */ append: (...xs) => {
      for (const x of xs) if (x != null && x !== false) node.children.push(typeof x === 'string' ? { textContent: x, children: [] } : x);
    },
    /** @param {...unknown} xs */ replaceChildren: (...xs) => { node.children = []; node.append(...xs); },
  };
  return node;
};

/** @param {any} node @returns {string} */
const textAll = (node) => (node.textContent || '') + (node.children || []).map(textAll).join('');

/** @param {any} node @param {string} cls @returns {any[]} */
const findClass = (node, cls) => {
  const hits = [];
  if (typeof node.className === 'string' && node.className.split(/\s+/).includes(cls)) hits.push(node);
  for (const c of node.children || []) hits.push(...findClass(c, cls));
  return hits;
};

const rNode = mkNode('main');
/** @type {string[]} */
const alerts = [];

/** @type {Record<string, unknown>} */ (globalThis).document = {
  getElementById: (/** @type {string} */ id) => (id === 'r' ? rNode : null),
  createElement: mkNode,
};
/** @type {Record<string, unknown>} */ (globalThis).alert = (/** @type {string} */ msg) => { alerts.push(msg); };

const { ui } = await import('../core/state.mjs');
const { trashView, init } = await import('./trash.mjs');

test('trashView renders empty state and omits max-age line when unset', () => {
  ui.S = { files: [], trash: [], kinds: [] };
  trashView(10_000);
  const view = rNode.children[0];
  assert.equal(view.className, 'trash-view');
  assert.match(textAll(view), /Trash this bank/);
  assert.match(textAll(view), /Trash is empty\./);
  assert.equal(findClass(view, 'trash-meta').length, 0);
});

test('trashView renders grouped entries with age/purge text and wires purge/restore callbacks', async () => {
  const deletedAt = 1_700_000_000_000;
  const now = deletedAt + 3 * 864e5;
  ui.S = {
    files: [],
    trashMaxAgeDays: 30,
    trash: [
      { id: String(deletedAt), p: 'knowledge/p/note a.md' },
      { id: String(deletedAt), p: 'rules/global/r.md' },
    ],
    kinds: [],
  };

  /** @type {Array<[string, string]>} */
  const apiCalls = [];
  let loads = 0;
  let ok = true;
  ui.api = async (path, method = 'GET') => {
    apiCalls.push([method, path]);
    return /** @type {Response} */ (/** @type {unknown} */ ({ ok, text: async () => 'boom' }));
  };
  init({ load: () => { loads += 1; } });

  trashView(now);
  const view = rNode.children[0];
  assert.match(textAll(findClass(view, 'trash-meta')[0]), /30 days after delete/);

  const grps = findClass(view, 'trash-grp');
  assert.equal(grps.length, 2);
  assert.match(textAll(grps[0]), /^rules/);
  assert.match(textAll(grps[1]), /^knowledge/);

  const ages = findClass(view, 'age');
  assert.equal(ages.length, 2);
  assert.equal(ages[0].textContent, 'deleted 3d ago · purges in 27d');
  assert.equal(ages[0].title, new Date(deletedAt).toLocaleString());

  const kHeader = findClass(grps[1], 'h')[0];
  const purgeBtn = kHeader.children.find((/** @type {any} */ c) => c.tagName === 'BUTTON');
  assert.equal(purgeBtn.type, 'button');
  await purgeBtn.onclick();
  assert.deepEqual(apiCalls[0], ['POST', '/api/purge?kind=knowledge']);
  assert.equal(loads, 1);

  const kRow = findClass(grps[1], 'trow')[0];
  const restoreBtn = kRow.children.find((/** @type {any} */ c) => c.tagName === 'BUTTON');
  let stopped = false;
  ok = false;
  await restoreBtn.onclick({ stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true);
  assert.deepEqual(apiCalls[1], ['POST', `/api/restore?id=${deletedAt}&p=knowledge%2Fp%2Fnote%20a.md`]);
  assert.deepEqual(alerts, ['restore failed: boom']);
  assert.equal(loads, 2);
});
