import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenCost, tokenTag, costTag, optTag } from './tokens.mjs';

test('tokenCost is ceil(bytes/4)', () => {
  assert.equal(tokenCost(0), 0);
  assert.equal(tokenCost(1), 1);
  assert.equal(tokenCost(4), 1);
  assert.equal(tokenCost(5), 2);
});

test('costTag format', () => {
  assert.equal(costTag(1948), '~487t');
  assert.equal(tokenTag(12), '~12t');
  assert.equal(costTag(22400), '~5600t');
});

test('boundaries and large values: ceil at multiples of 4, 1e6 bytes, tags follow cost', () => {
  assert.equal(tokenCost(3), 1);
  assert.equal(tokenCost(8), 2);
  assert.equal(tokenCost(9), 3);
  assert.equal(tokenCost(1e6), 250000);
  assert.equal(tokenCost(1e6 + 1), 250001);
  assert.equal(tokenTag(0), '~0t');
  assert.equal(tokenTag(250000), '~250000t');
  assert.equal(costTag(0), '~0t');
  assert.equal(costTag(1), '~1t');
  assert.equal(costTag(4), '~1t');
  assert.equal(costTag(5), '~2t');
  assert.equal(costTag(1e6), '~250000t');
});

test('optTag: empty when bytes is not a finite number, else space + costTag', () => {
  assert.equal(optTag(undefined), '');
  assert.equal(optTag(NaN), '');
  assert.equal(optTag(0), ' ~0t');
  assert.equal(optTag(4), ' ~1t');
  assert.equal(optTag(5), ' ~2t');
});
