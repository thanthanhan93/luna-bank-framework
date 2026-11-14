// K1: a failed role slice must fail the step, not reach the role as its slice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp } from '../testkit.mjs';
import { ROOT } from '../infra/roots.mjs';

test('context agent K1: a slice that cannot be built exits non-zero with empty stdout', () => {
  const fw = tmp(), bank = tmp();
  for (const d of ['bin', 'config', 'protocol']) cpSync(join(ROOT, d), join(fw, d), { recursive: true });
  rmSync(join(fw, 'protocol', 'glossary.md'));
  mkdirSync(join(bank, 'work'), { recursive: true });
  const r = spawnSync('node', [join(fw, 'bin', 'bank.mjs'), 'context', 'agent', 'extractor'], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.notEqual(r.status, 0, `exit ${r.status}, stdout: ${r.stdout.slice(0, 120)}`);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /context agent extractor failed/);
});
