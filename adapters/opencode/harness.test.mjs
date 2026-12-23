import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmp, mkput, mkrepo, spawnBank } from '../../bin/testkit.mjs';
import { createHarness, withEnv } from './harness.mjs';

test('createHarness drops the Orca variables inherited from the parent process, so a suite run from an Orca chat matches a plain shell run', () => withEnv({
  BANK_DISPATCH: '1',
  ORCA_AGENT_SESSION_ID: 'probe_regress',
}, () => {
  createHarness({ tmp, mkrepo, mkput, spawnBank });
  assert.equal(process.env.ORCA_AGENT_SESSION_ID, undefined);
  assert.equal(process.env.BANK_DISPATCH, undefined);
}));
