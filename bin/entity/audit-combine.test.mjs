import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMBINE_KINDS, combineKindOf, combineSamples, commonCombineKind, isCombineKind, sampleOf } from './audit-combine.mjs';

test('the combine owner has no import, so the browser loads it as served', () => {
  assert.doesNotMatch(readFileSync(new URL('./audit-combine.mjs', import.meta.url), 'utf8'), /^\s*(import|export\s.*\sfrom)\b/m);
});

test('combineKindOf takes a plain kind or asks the declared function for the suffix', () => {
  assert.equal(combineKindOf('sum', 'anything'), 'sum');
  const decl = (/** @type {string} */ s) => (s.startsWith('precision.') ? 'recompute' : 'sum');
  assert.equal(combineKindOf(decl, ''), 'sum');
  assert.equal(combineKindOf(decl, 'D3'), 'sum');
  assert.equal(combineKindOf(decl, 'precision.D3'), 'recompute');
  assert.throws(() => combineKindOf('avg'), /combine must be one of/);
  assert.throws(() => combineKindOf(() => 'avg', 'x'), /got avg for suffix 'x'/);
});

test('isCombineKind accepts exactly the declared kinds', () => {
  for (const k of COMBINE_KINDS) assert.ok(isCombineKind(k), k);
  for (const k of ['avg', 'first', '', null, undefined, 'recompute ']) assert.ok(!isCombineKind(k), String(k));
});

test('combineSamples: each kind joins parts the way its name says', () => {
  const a = { value: 2, n: 1, num: 2, den: 1, samples: [1, 3], period: '2026-12-02' };
  const b = { value: 5, n: 3, num: 15, den: 3, samples: [5, 9, 11], period: '2026-12-01' };
  assert.deepEqual(combineSamples([a, b], 'sum'), { value: 7, n: 4 });
  assert.deepEqual(combineSamples([a, b], 'max'), { value: 5, n: 4 });
  assert.deepEqual(combineSamples([a, b], 'last'), { value: 2, n: 4 });
  assert.deepEqual(combineSamples([b, { value: null, n: 0, period: '2026-12-09' }], 'last'), { value: 5, n: 3 });
  assert.deepEqual(combineSamples([a, b], 'mean'), { value: (2 * 1 + 5 * 3) / 4, n: 4 });
  assert.deepEqual(combineSamples([a, b], 'ratio'), { value: 17 / 4, n: 4, num: 17, den: 4 });
  assert.deepEqual(combineSamples([a, b], 'median'), { value: 5, n: 4, samples: [1, 3, 5, 9, 11] });
});

test('combineSamples recompute: one sample passes through, two or more give no value', () => {
  const a = { value: 2, n: 1 };
  const b = { value: 5, n: 3 };
  assert.deepEqual(combineSamples([b], 'recompute'), { value: 5, n: 3 });
  assert.deepEqual(combineSamples([a, b], 'recompute'), { value: null, n: 4 });
  assert.deepEqual(combineSamples([], 'recompute'), { value: null, n: null });
  assert.deepEqual(combineSamples([{ value: null, n: 0 }], 'sum'), { value: null, n: 0 });
});

test('sampleOf keeps num/den and samples only when they are finite', () => {
  assert.deepEqual(sampleOf({ value: 1, n: 2, num: 1, den: 2, samples: [1, NaN, 3], period: '2026-W49' }), { value: 1, n: 2, num: 1, den: 2, samples: [1, 3] });
  assert.deepEqual(sampleOf({ value: null, n: 0 }), { value: null, n: 0 });
  assert.deepEqual(sampleOf({ value: 4, num: 4 }), { value: 4, n: null });
});

test('commonCombineKind: one kind stands, recompute wins a mix, other mixes and a missing kind are defects', () => {
  assert.equal(commonCombineKind([{ combine: 'sum' }, { combine: 'sum' }]), 'sum');
  assert.equal(commonCombineKind([{ combine: 'sum' }, { combine: 'recompute' }]), 'recompute');
  assert.equal(commonCombineKind([]), 'recompute');
  assert.throws(() => commonCombineKind([{ combine: 'sum' }, { combine: 'mean' }]), /mix combine kinds: sum, mean/);
  assert.throws(() => commonCombineKind([{ id: 'm.x' }]), /audit row m\.x has no combine kind/);
});
