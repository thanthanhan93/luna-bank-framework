import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAge } from './time.mjs';

test('formatAge formats durations in s, m, h, d and clamps negatives to 0s', () => {
  assert.equal(formatAge(-500), '0s');
  assert.equal(formatAge(0), '0s');
  assert.equal(formatAge(59_999), '59s');
  assert.equal(formatAge(60_000), '1m');
  assert.equal(formatAge(3_599_000), '59m');
  assert.equal(formatAge(3_600_000), '1h');
  assert.equal(formatAge(23 * 3_600_000), '23h');
  assert.equal(formatAge(24 * 3_600_000), '1d');
  assert.equal(formatAge(3 * 864e5), '3d');
});
