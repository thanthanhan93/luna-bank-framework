import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { PROP_SEED, PROP_ITERS, makeRng, propMsg, genFmKey, genFmArray, genFmKv, genPlainBody } from '../testkit.mjs';

const fmMod = process.env.BANK_PROP_OVERRIDE
  ? await import(pathToFileURL(process.env.BANK_PROP_OVERRIDE).href)
  : await import('./frontmatter.mjs');
const { FM_RE, bodyOf, parse, setFm, quoteDesc, canQuoteDesc } = fmMod;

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

test('property: parse(setFm(body, kv)).fm deep-equals kv and preserves body', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const kv = genFmKv(rng);
    const body = genPlainBody(rng);
    const out = setFm(body, kv);
    const parsed = parse(out);
    assert.deepEqual(parsed.fm, kv, propMsg(PROP_SEED, i, { kv, body }, 'fm mismatch'));
    assert.equal(parsed.body, body, propMsg(PROP_SEED, i, { kv, body }, 'body mismatch'));
  }
});

test('property: setFm is idempotent', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const kv = genFmKv(rng);
    const body = genPlainBody(rng);
    const base = rng.bool(0.5) ? setFm(body, genFmKv(rng)) : body;
    const once = setFm(base, kv);
    const twice = setFm(once, kv);
    assert.equal(twice, once, propMsg(PROP_SEED, i, { base, kv }, 'not idempotent'));
  }
});

test('property: bodyOf(t) === parse(t).body', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const kv = genFmKv(rng);
    const body = genPlainBody(rng);
    const t = rng.bool(0.6) ? setFm(body, kv) : body;
    assert.equal(bodyOf(t), parse(t).body, propMsg(PROP_SEED, i, t, 'bodyOf !== parse.body'));
  }
});

test('property: parse round-trips bracket and block string arrays', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const key = genFmKey(rng);
    const arr = genFmArray(rng);
    const body = genPlainBody(rng);
    const fmLine = rng.bool(0.5)
      ? `${key}: [${arr.join(', ')}]`
      : `${key}:\n${arr.map(x => `- ${x}`).join('\n')}`;
    const doc = `---\n${fmLine}\n---\n${body}`;
    const parsed = parse(doc);
    assert.deepEqual(parsed.fm[key], arr, propMsg(PROP_SEED, i, doc, 'array mismatch'));
    assert.equal(parsed.body, body, propMsg(PROP_SEED, i, doc, 'body mismatch'));
  }
});
