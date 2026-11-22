import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FM_RE, bodyOf, parse, setFm, quoteDesc, canQuoteDesc } from './frontmatter.mjs';

test('FM_RE/bodyOf: LF frontmatter', () => {
  assert.equal(FM_RE.exec('---\nsummary: s\n---\nbody\n')[1], 'summary: s');
  assert.equal(bodyOf('---\nsummary: s\n---\nbody\n'), 'body\n');
});
test('FM_RE/bodyOf: CRLF frontmatter', () => {
  assert.equal(FM_RE.exec('---\r\nsummary: s\r\n---\r\nbody\r\n')[1], 'summary: s');
  assert.equal(bodyOf('---\r\nsummary: s\r\n---\r\nbody\r\n'), 'body\r\n');
  assert.equal(parse('---\r\nsummary: s\r\n---\r\nbody').fm.summary, 's');
});
test('FM_RE/bodyOf: no frontmatter, unclosed, empty text are untouched', () => {
  for (const t of ['', 'plain\n', '---\nsummary: s\nno close\n', 'x\n---\na\n---\n']) { assert.equal(FM_RE.exec(t), null); assert.equal(bodyOf(t), t); }
  assert.equal(parse('plain').fm, null);
});
test('FM_RE/bodyOf: closing --- at EOF without newline; non-ASCII value', () => {
  assert.equal(bodyOf('---\nsummary: tìm kiếm\n---'), '');
  assert.equal(parse('---\nsummary: "tìm kiếm"\n---\nb').fm.summary, 'tìm kiếm');
});
test('setFm: replaces key in CRLF block, creates block when missing, removes key on null', () => {
  assert.equal(setFm('---\r\nk: 1\r\n---\r\nb', { k: 2 }), '---\nk: 2\n---\nb');
  assert.equal(setFm('b', { k: 2 }), '---\nk: 2\n---\nb');
  assert.equal(setFm('---\na: 1\nb: 2\n---\nbody\n', { a: null, c: 3 }), '---\nb: 2\nc: 3\n---\nbody\n');
  assert.equal(setFm('---\na: 1\n---\nbody\n', { a: null }), 'body\n');
  assert.equal(setFm('---\na:\n- one\n- two\nb: 2\n---\nbody\n', { a: null }), '---\nb: 2\n---\nbody\n');
  assert.equal(setFm('---\na:\n- one\n- two\nb: 2\n---\nbody\n', { a: 'x' }), '---\na: x\nb: 2\n---\nbody\n');
});

test('quoteDesc: always double quotes and round-trips through parse; canQuoteDesc rejects a double quote or backslash', () => {
  for (const x of ['Use when x.', 'has: colon', `it's fine`, '[a, b]', '  padded  ']) {
    assert.ok(canQuoteDesc(x), x);
    assert.equal(quoteDesc(x), `"${x}"`);
    assert.equal(parse(`---\ndescription: ${quoteDesc(x)}\n---\n`).fm.description, x, x);
  }
  assert.equal(canQuoteDesc('say "hi"'), false);
  assert.equal(canQuoteDesc('back\\slash'), false);
});
