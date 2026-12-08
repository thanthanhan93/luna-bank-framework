// Unit tests for strict tsc ratchet parsing and comparison. Used by: node tools/test-run/test-run.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStrictErrors, compareRatchet } from './strict-ratchet.mjs';

const LAYERS = ['bin/infra', 'bin/entity', 'bin/feature'];

test('parseStrictErrors: counts errors per layer and ignores other paths', () => {
  const sample = [
    "bin/infra/fs.mjs(12,5): error TS2345: Argument of type 'string' is not assignable.",
    "bin/infra/git.mjs(40,1): error TS7006: Parameter 'x' implicitly has an 'any' type.\r",
    "bin/entity/note.mjs(3,10): error TS18046: 'e' is of type 'unknown'.",
    "bin/feature/curate/index.mjs(8,2): error TS2339: Property 'foo' does not exist.",
    "bin/cmd/check.mjs(1,1): error TS7006: Ignored non-layer file.",
    "adapters/agy/bank.mjs(10,5): error TS7034: Ignored adapter file.",
    "bin/infra/fs.mjs(15,1): warning TS9999: Not an error line.",
  ].join('\n');

  const counts = parseStrictErrors(sample, LAYERS);
  assert.deepEqual(counts, {
    'bin/infra': 2,
    'bin/entity': 1,
    'bin/feature': 1,
  });
});

test('parseStrictErrors: handles ./ prefix and empty output', () => {
  const counts = parseStrictErrors('./bin/entity/a.mjs(1,1): error TS7006: x\n', LAYERS);
  assert.deepEqual(counts, {
    'bin/infra': 0,
    'bin/entity': 1,
    'bin/feature': 0,
  });
  assert.deepEqual(parseStrictErrors('', LAYERS), {
    'bin/infra': 0,
    'bin/entity': 0,
    'bin/feature': 0,
  });
});

test('compareRatchet: passes when counts are equal or lower, fails when any layer rises', () => {
  const ratchet = { 'bin/infra': 10, 'bin/entity': 20, 'bin/feature': 30 };

  const equal = compareRatchet({ 'bin/infra': 10, 'bin/entity': 20, 'bin/feature': 30 }, ratchet);
  assert.equal(equal.ok, true);
  assert.deepEqual(equal.rows.map(r => [r.layer, r.delta, r.pass]), [
    ['bin/infra', 0, true],
    ['bin/entity', 0, true],
    ['bin/feature', 0, true],
  ]);

  const lower = compareRatchet({ 'bin/infra': 8, 'bin/entity': 20, 'bin/feature': 25 }, ratchet);
  assert.equal(lower.ok, true);
  assert.equal(lower.rows[0].delta, -2);
  assert.equal(lower.rows[2].delta, -5);

  const higher = compareRatchet({ 'bin/infra': 10, 'bin/entity': 21, 'bin/feature': 30 }, ratchet);
  assert.equal(higher.ok, false);
  assert.equal(higher.rows[1].pass, false);
  assert.equal(higher.rows[1].delta, 1);
});
