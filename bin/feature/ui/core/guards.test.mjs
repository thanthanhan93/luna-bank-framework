import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOMENTS, MOMENT_LABEL, groupGuardsByMoment } from './guards.mjs';

/** @param {string} id @param {string[]} [event] */
const row = (id, event) => ({
  id,
  scope: 'global',
  effect: 'block',
  runs: 0,
  fires: 0,
  errors: 0,
  last: '-',
  behaviour: 'b',
  ...(event !== undefined ? { event } : {}),
});

test('MOMENTS and MOMENT_LABEL cover the five hook moments', () => {
  assert.deepEqual(MOMENTS, ['prompt-submit', 'before-tool', 'after-tool', 'pre-compact', 'subagent-start']);
  for (const m of MOMENTS) assert.ok(MOMENT_LABEL[m], `label for ${m}`);
});

test('groupGuardsByMoment orders groups by MOMENTS and puts unknown or missing events in other', () => {
  const rows = [
    row('g-after', ['after-tool']),
    row('g-unknown', ['session-start']),
    row('g-multi', ['before-tool', 'prompt-submit']),
    row('g-missing'),
  ];
  const groups = groupGuardsByMoment(rows);
  assert.deepEqual(groups.map((g) => g.title), ['prompt-submit', 'before-tool', 'after-tool', 'other']);
  assert.equal(groups[0].label, MOMENT_LABEL['prompt-submit']);
  assert.deepEqual(groups[0].rows.map((r) => r.id), ['g-multi']);
  assert.deepEqual(groups[1].rows.map((r) => r.id), ['g-multi']);
  assert.deepEqual(groups[2].rows.map((r) => r.id), ['g-after']);
  assert.equal(groups[3].moment, null);
  assert.equal(groups[3].label, 'no known moment declared');
  assert.deepEqual(groups[3].rows.map((r) => r.id), ['g-unknown', 'g-missing']);
});

test('groupGuardsByMoment returns empty array for empty input', () => {
  assert.deepEqual(groupGuardsByMoment([]), []);
});
