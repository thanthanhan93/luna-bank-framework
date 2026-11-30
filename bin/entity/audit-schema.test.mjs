import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nullable, checkFields, sampleFields, schemaPaths } from './audit-schema.mjs';

const tokens = { run: 'string', tokens: { in: 'number', out: 'number' } };

test('valid nested value has no problems', () => {
  assert.deepEqual(checkFields(tokens, { run: 'a', tokens: { in: 1, out: 2 } }), []);
});

test('wrong nested type names the dotted path', () => {
  const p = checkFields(tokens, { run: 'a', tokens: { in: 1, out: 'x' } });
  assert.deepEqual(p, ['tokens.out: expected number, got string']);
});

test('missing nested key and extra top-level key give one problem each', () => {
  const p = checkFields(tokens, { run: 'a', tokens: { in: 1 }, more: 1 });
  assert.equal(p.length, 2);
  assert.ok(p.some(x => x.includes('tokens.out')));
  assert.ok(p.some(x => x.includes('more')));
});

test('non-object for a nested schema is one problem at that path', () => {
  const p = checkFields(tokens, { run: 'a', tokens: 3 });
  assert.equal(p.length, 1);
  assert.match(p[0], /tokens/);
});

test('optional key may be absent', () => {
  assert.deepEqual(checkFields({ '?error': 'string' }, {}), []);
  assert.deepEqual(checkFields({ '?error': 'string' }, { error: 1 }), ['error: expected string, got number']);
  assert.deepEqual(schemaPaths({ '?error': 'string' }), ['error']);
  assert.deepEqual(checkFields({ a: 'string' }, null), ['row: expected object']);
});

test('union type accepts null', () => {
  assert.deepEqual(checkFields({ drafts: 'number|null' }, { drafts: null }), []);
  assert.equal(checkFields({ drafts: 'number|null' }, { drafts: 'x' }).length, 1);
});

test('nullable nested schema', () => {
  const s = { a: nullable({ a: 'number' }) };
  assert.deepEqual(checkFields(s, { a: null }), []);
  assert.deepEqual(checkFields(s, { a: { a: 1 } }), []);
  assert.equal(checkFields(s, { a: { a: 'x' } }).length, 1);
});

test('schemaPaths lists fields and nested fields', () => {
  assert.deepEqual(schemaPaths(tokens), ['run', 'tokens', 'tokens.in', 'tokens.out']);
});

test('sampleFields passes its own schema', () => {
  const s = { a: 'string', b: { c: 'number', '?d': 'boolean' }, e: nullable({ f: 'array' }), g: 'object|null', h: 'any' };
  const v = sampleFields(s);
  assert.deepEqual(checkFields(s, v), []);
  assert.equal('d' in /** @type {Record<string, unknown>} */ (v.b), false);
  assert.deepEqual(v.e, { f: [] });
});
