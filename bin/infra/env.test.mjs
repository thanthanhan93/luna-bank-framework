import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envMs } from './env.mjs';

test('envMs: positive env number wins, else the fallback', () => {
  assert.equal(envMs('X', 5, { X: '7' }), 7);
  for (const v of ['', 'abc', '0', '-3']) assert.equal(envMs('X', 5, { X: v }), 5, `value ${JSON.stringify(v)}`);
  assert.equal(envMs('X', 5, {}), 5);
});
