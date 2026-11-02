import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank } from '../testkit.mjs';
import { witnessProblem, writeGuard } from './guard-write.mjs';
import { readGuards } from './guard.mjs';

const CHECK = 'export default e => /--force/.test(e.tool_input?.command ?? "");\n';
const FIRE = { name: 'force-push', expect: 'fire', event: { tool_name: 'Bash', tool_input: { command: 'git push --force' } } };
const PASS = { name: 'plain-push', expect: 'pass', event: { tool_name: 'Bash', tool_input: { command: 'git push' } } };
const FM = { id: 'race-guard', behaviour: 'never race', fact: 'race facts', parent: 'user order', source: 'user order: "race"', event: 'before-tool', effect: 'block' };
const mk = (o = {}, fm = {}) => ({ scope: 'global', id: 'race-guard', body: 'Never race.\n', check: CHECK, fixtures: [FIRE, PASS], ...o, fm: { ...FM, ...fm } });

test('witnessProblem: list witness refuses if any line is CORRECTS', () => {
  const badList = ['user order: x', 'Lessons: CORRECTS y'];
  assert.equal(witnessProblem(badList), 'a CORRECTS line is not a witness');
});

test('witnessProblem: list witness accepts if at least one valid witness and no CORRECTS', () => {
  const goodList = ['user order: x', 'Lessons: some context note without quote'];
  assert.equal(witnessProblem(goodList), '');
  const goodLessons = ['Lessons: "user quote here"', 'context line'];
  assert.equal(witnessProblem(goodLessons), '');
});

test('writeGuard: concurrent exclusive adds with same id in different scopes -> one succeeds, one EEXIST', async () => {
  const bank = mkbank();
  let releaseA, releaseB;
  const gateA = new Promise(resolve => { releaseA = resolve; });
  const gateB = new Promise(resolve => { releaseB = resolve; });

  const pA = writeGuard(mk({ scope: 'global' }), {
    bank,
    exclusive: true,
    verify: async () => {
      // pause in verify so both calls race
      await gateA;
      return [];
    },
  });

  const pB = writeGuard(mk({ scope: 'proj' }), {
    bank,
    exclusive: true,
    verify: async () => {
      await gateB;
      return [];
    },
  });

  // Let both progress
  releaseA();
  releaseB();

  const results = await Promise.allSettled([pA, pB]);
  const fulfilled = results.filter(r => r.status === 'fulfilled');
  const rejected = results.filter(r => r.status === 'rejected');

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'EEXIST');

  const guards = readGuards(bank);
  assert.equal(guards.length, 1);
  assert.equal(guards[0].id, 'race-guard');
  assert.ok(guards[0].scope === 'global' || guards[0].scope === 'proj');
  const globalExists = existsSync(join(bank, 'guards', 'global', 'race-guard'));
  const projExists = existsSync(join(bank, 'guards', 'proj', 'race-guard'));
  assert.equal(Number(globalExists) + Number(projExists), 1);
});

test('writeGuard: stale lock older than BANK_GUARD_LOCK_MS is replaced', async () => {
  const bank = mkbank();
  const locksDir = join(bank, 'guards', '.locks');
  mkdirSync(join(locksDir, 'stale-guard'), { recursive: true });

  const origEnv = process.env.BANK_GUARD_LOCK_MS;
  process.env.BANK_GUARD_LOCK_MS = '1'; // 1ms
  try {
    await new Promise(r => setTimeout(r, 10));
    const res = await writeGuard(mk({ id: 'stale-guard' }, { id: 'stale-guard' }), { bank, exclusive: true });
    assert.ok(res.dir);
    assert.equal(readGuards(bank).filter(g => g.id === 'stale-guard').length, 1);
  } finally {
    if (origEnv !== undefined) process.env.BANK_GUARD_LOCK_MS = origEnv;
    else delete process.env.BANK_GUARD_LOCK_MS;
  }
});
