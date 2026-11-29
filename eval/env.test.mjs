import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalEnv } from './env.mjs';
import { callEnv } from './ab/curate-roles/run.mjs';

test('evalEnv: strips ORCA_* and unknown parent vars while keeping PATH, HOME, and 9router mapping', () => {
  const src = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    TMPDIR: '/tmp',
    ORCA_TEST_LEAK: '1',
    ORCA_TERMINAL_HANDLE: 'fake',
    UNRELATED_VAR: 'drop',
    NINEROUTER_URL: 'http://router:4000',
    NINEROUTER_KEY: 'nr-key',
    ANTHROPIC_CUSTOM_HEADERS: 'x-test: 1',
  };
  const e = evalEnv({ CLAUDE_CONFIG_DIR: '/cfg', MEMORY_BANK: '/bank' }, src);
  assert.ok(!('ORCA_TEST_LEAK' in e));
  assert.ok(!('ORCA_TERMINAL_HANDLE' in e));
  assert.ok(!('UNRELATED_VAR' in e));
  assert.equal(e.PATH, '/usr/bin');
  assert.equal(e.HOME, '/home/u');
  assert.equal(e.TMPDIR, '/tmp');
  assert.equal(e.CLAUDE_CONFIG_DIR, '/cfg');
  assert.equal(e.MEMORY_BANK, '/bank');
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://router:4000');
  assert.equal(e.ANTHROPIC_API_KEY, 'nr-key');
  assert.equal(e.ANTHROPIC_CUSTOM_HEADERS, 'x-test: 1');
  assert.ok(e.CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS);
  assert.ok(e.API_TIMEOUT_MS);
});

test('callEnv: strips ORCA_* and unknown parent vars while keeping BANK_BG=1 and 9router mapping', () => {
  const src = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    ORCA_TEST_LEAK: '1',
    ORCA_TERMINAL_HANDLE: 'fake',
    NINEROUTER_URL: 'http://router:4000',
    NINEROUTER_KEY: 'nr-key',
  };
  const e = callEnv(src, '/cfg', '/bank');
  assert.ok(!('ORCA_TEST_LEAK' in e));
  assert.ok(!('ORCA_TERMINAL_HANDLE' in e));
  assert.equal(e.PATH, '/usr/bin');
  assert.equal(e.HOME, '/home/u');
  assert.equal(e.BANK_BG, '1');
  assert.equal(e.CLAUDE_CONFIG_DIR, '/cfg');
  assert.equal(e.MEMORY_BANK, '/bank');
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://router:4000');
  assert.equal(e.ANTHROPIC_API_KEY, 'nr-key');
});

test('evalEnv: REAL_BANK passed via extra survives while ORCA_* is stripped', () => {
  const src = {
    PATH: '/usr/bin',
    HOME: '/home/u',
    REAL_BANK: '/x/bank',
    ORCA_TEST_LEAK: '1',
    ORCA_TERMINAL_HANDLE: 'fake',
  };
  const e = evalEnv(src.REAL_BANK ? { REAL_BANK: src.REAL_BANK } : {}, src);
  assert.equal(e.REAL_BANK, '/x/bank');
  assert.ok(!('ORCA_TEST_LEAK' in e));
  assert.ok(!('ORCA_TERMINAL_HANDLE' in e));

  const unset = evalEnv({}, { PATH: '/usr/bin', HOME: '/home/u', ORCA_TEST_LEAK: '1' });
  assert.ok(!('REAL_BANK' in unset));
  assert.ok(!('ORCA_TEST_LEAK' in unset));
});
