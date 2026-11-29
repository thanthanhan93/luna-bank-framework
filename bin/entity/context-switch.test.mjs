import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { offSet, isOff, setOff } from './context-switch.mjs';

test('offSet and isOff return empty/false when no state file exists', () => {
  const bank = tmp();
  try {
    assert.deepEqual(offSet(bank), new Set());
    assert.equal(isOff(bank, 'rules'), false);
    assert.equal(isOff(bank, 'rules', 'subagent'), false);
  } finally {
    rmSync(bank, { recursive: true });
  }
});

test('setOff toggles main and subagent groups independently and filters unknown names', () => {
  const bank = tmp();
  try {
    assert.deepEqual(setOff(bank, ['rules', 'index', 'unknown'], true), ['rules', 'index']);
    assert.deepEqual([...offSet(bank)], ['rules', 'index']);
    assert.equal(isOff(bank, 'rules'), true);
    assert.equal(isOff(bank, 'skills'), false);
    assert.equal(isOff(bank, 'rules', 'subagent'), false);
    assert.equal(existsSync(join(bank, '.cache/context-off')), true);
    assert.equal(existsSync(join(bank, '.cache/context-off-subagent')), false);

    assert.deepEqual(setOff(bank, ['rules'], false), ['index']);
    assert.equal(isOff(bank, 'rules'), false);
    assert.equal(isOff(bank, 'index'), true);

    assert.deepEqual(setOff(bank, ['skills', 'rules', 'index'], true, 'subagent'), ['rules', 'skills']);
    assert.deepEqual([...offSet(bank, 'subagent')], ['rules', 'skills']);
    assert.equal(isOff(bank, 'skills', 'subagent'), true);
    assert.equal(isOff(bank, 'rules', 'subagent'), true);
    assert.equal(isOff(bank, 'index', 'subagent'), false);
    assert.equal(existsSync(join(bank, '.cache/context-off')), true);
    assert.equal(existsSync(join(bank, '.cache/context-off-subagent')), true);
  } finally {
    rmSync(bank, { recursive: true });
  }
});
