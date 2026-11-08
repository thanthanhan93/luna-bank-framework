import test from 'node:test';
import assert from 'node:assert/strict';
import { today } from './time.mjs';

test('today: formats local date components independently of machine TZ', () => {
  assert.equal(today(new Date(2026, 0, 31, 23, 30)), '2026-01-31');
  assert.equal(today(new Date(2026, 0, 1, 0, 30)), '2026-01-01');
});

test('ageText: minutes, hours with zero-padded minutes, days', async () => {
  const { ageText } = await import('./time.mjs');
  assert.equal(typeof ageText, 'function');
  assert.equal(ageText(5 * 6e4), '5m');
  assert.equal(ageText(185 * 6e4), '3h05');
  assert.equal(ageText(3 * 1440 * 6e4), '3d');
  assert.equal(ageText(-1), '0m');
});

test('day and clock: local MM-DD and zero-padded HH:MM', async () => {
  const { day, clock } = await import('./time.mjs');
  const d = new Date(2026, 0, 5, 7, 3);
  assert.equal(day(d), '01-05');
  assert.equal(clock(d), '07:03');
});
