import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, pool } from './pool.mjs';

test('parseArgs parses shared flags', () => {
  const args = parseArgs([
    '--old', '--new', '--only', 'q1,q2', '--repeat', '3',
    '--model', 'role-fast', '--cap', '1.5', '--dry', '--jobs', '2',
  ]);
  assert.deepEqual(args, {
    old: true,
    new: true,
    only: ['q1', 'q2'],
    repeat: 3,
    model: 'role-fast',
    cap: 1.5,
    dry: true,
    jobs: 2,
    skill: null,
    cases: null,
    cli: null,
    effort: null,
  });
});

test('pool bounds concurrency to jobs', async () => {
  let active = 0;
  let maxActive = 0;
  const items = [1, 2, 3, 4, 5, 6];

  const { results } = await pool(items, 2, async (x) => {
    active += 1;
    if (active > maxActive) maxActive = active;
    await new Promise((r) => setTimeout(r, 10));
    active -= 1;
    return { value: x * 2, cost: 0.01 };
  });

  assert.equal(maxActive <= 2, true);
  assert.equal(maxActive, 2);
  assert.deepEqual(results.map((r) => r.value), [2, 4, 6, 8, 10, 12]);
});

test('pool stops launching new items once summed cost reaches cap and marks remaining skipped', async () => {
  const items = [1, 2, 3, 4, 5];
  let ran = 0;

  const { results, totalCost, stoppedByCap } = await pool(items, 1, async (x) => {
    ran += 1;
    return { value: x, cost: 0.4 };
  }, { cap: 0.8 });

  assert.equal(ran, 2);
  assert.equal(stoppedByCap, true);
  assert.equal(Math.round(totalCost * 100) / 100, 0.8);
  assert.equal(results[0].skipped, undefined);
  assert.equal(results[1].skipped, undefined);
  assert.equal(results[2].skipped, true);
  assert.equal(results[3].skipped, true);
  assert.equal(results[4].skipped, true);
});

test('pool skips cap accounting on unknown cost with a one-line warning per run and returns null totalCost', async () => {
  const warnings = [];
  const items = [1, 2, 3];
  let ran = 0;

  const { results, totalCost, stoppedByCap, costUnknown } = await pool(items, 1, async (x) => {
    ran += 1;
    return { value: x, cost: null, costUnknown: true };
  }, { cap: 0.5, warn: (msg) => warnings.push(msg) });

  assert.equal(ran, 3);
  assert.equal(stoppedByCap, false);
  assert.equal(costUnknown, true);
  assert.equal(totalCost, null);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /cost unknown/i);
  assert.equal(results.every((r) => !r.skipped), true);
});
