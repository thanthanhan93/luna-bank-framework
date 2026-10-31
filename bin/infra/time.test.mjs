import test from 'node:test';
import assert from 'node:assert/strict';
import { today } from './time.mjs';

test('today: formats local date components independently of machine TZ', () => {
  assert.equal(today(new Date(2026, 0, 31, 23, 30)), '2026-01-31');
  assert.equal(today(new Date(2026, 0, 1, 0, 30)), '2026-01-01');
});
