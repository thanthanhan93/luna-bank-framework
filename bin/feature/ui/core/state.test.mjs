import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ui } from './state.mjs';

test('ui exposes shared mutable defaults, qp, knownPaths, $, and api headers', async () => {
  assert.deepEqual(ui.S, { files: [], trash: [], kinds: [] });
  assert.equal(ui.cur, null);
  assert.equal(ui.raw, false);
  assert.equal(ui.semHits, null);
  assert.equal(ui.fromTree, false);
  assert.equal(ui.fromDash, false);
  assert.equal(ui.fromKanban, false);
  assert.equal(ui.opened.has('#open'), true);
  assert.equal(ui.qp('a b/c'), 'a%20b%2Fc');

  ui.S = { files: [{ p: 'rules/global/a.md', dir: 'rules/global' }], trash: [], kinds: [] };
  assert.deepEqual([...ui.knownPaths()], ['rules/global/a.md']);

  /** @type {Record<string, unknown>} */
  const prevDoc = { document: /** @type {Record<string, unknown>} */ (globalThis).document, fetch: globalThis.fetch };
  try {
    /** @type {Record<string, unknown>} */ (globalThis).document = {
      /** @param {string} id */
      getElementById: (id) => ({ id }),
    };
    assert.deepEqual(ui.$('q'), { id: 'q' });

    /** @type {Array<[string, RequestInit | undefined]>} */
    const calls = [];
    /** @type {Record<string, unknown>} */ (globalThis).fetch = async (/** @type {string} */ path, /** @type {RequestInit | undefined} */ opts) => {
      calls.push([path, opts]);
      return /** @type {Response} */ (/** @type {unknown} */ ({ ok: true }));
    };
    await ui.api('/api/state');
    await ui.api('/api/file?p=a', 'DELETE');
    assert.deepEqual(calls, [
      ['/api/state', { method: 'GET', headers: {} }],
      ['/api/file?p=a', { method: 'DELETE', headers: { 'x-bank': '1' } }],
    ]);
  } finally {
    /** @type {Record<string, unknown>} */ (globalThis).document = prevDoc.document;
    globalThis.fetch = /** @type {typeof fetch} */ (prevDoc.fetch);
  }
});
