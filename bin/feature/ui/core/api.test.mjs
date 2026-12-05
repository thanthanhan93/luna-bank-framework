import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Record<string, unknown>} */ (globalThis).document = {
  /** @param {string} tag */
  createElement: (tag) => ({ tagName: tag.toUpperCase(), textContent: '', className: '' }),
};

const { el, esc } = await import('./api.mjs');

test('el creates an element with optional textContent and className', () => {
  const a = el('div');
  assert.equal(a.tagName, 'DIV');
  assert.equal(a.textContent, '');
  assert.equal(a.className, '');

  const b = el('span', 'hello', 'chip');
  assert.equal(b.tagName, 'SPAN');
  assert.equal(b.textContent, 'hello');
  assert.equal(b.className, 'chip');
});

test('esc escapes HTML special characters', () => {
  assert.equal(esc(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(esc('plain text'), 'plain text');
});
