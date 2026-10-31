import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenCost, tokenTag, costTag } from './tokens.mjs';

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
