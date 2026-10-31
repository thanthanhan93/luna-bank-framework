import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from './repo.mjs';

test('eval SessionStart hooks equal hooks/hooks.json SessionStart: same commands, same order, framework path swapped to this checkout bin/bank.mjs', () => {
  const hooks = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8'));
  const want = hooks.hooks.SessionStart[0].hooks;
  const got = R.sessionStartHooks();
  assert.deepEqual(got.map(h => h.command.split(' context ')[1]), ['glossary', 'protocol', 'rules', 'index']);
  assert.deepEqual(got, want.map(h => ({ ...h, command: h.command.replace(R.FRAMEWORK_BANK, R.BANK_MJS) })));
  assert.ok(got.every(h => h.command.startsWith(`node "${R.BANK_MJS}" context `)));
});
test('flagOf: value after --name; default when absent or when the flag is last with no value', () => {
  assert.equal(R.flagOf(['--k', '5'], 'k', 'd'), '5');
  assert.equal(R.flagOf(['--x'], 'k', 'd'), 'd');
  assert.equal(R.flagOf(['--k'], 'k', 'd'), 'd');
  assert.equal(R.flagOf(['--only', 'a', '--k'], 'k', 'd'), 'd');
});
test('flagFrom: getter bound to one argv', () => {
  const flag = R.flagFrom(['--bank', '/b', '--k']);
  assert.equal(flag('bank', 'x'), '/b'); assert.equal(flag('k', 7), 7); assert.equal(flag('none', null), null);
});
