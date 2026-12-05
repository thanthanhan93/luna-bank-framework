import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { orcaJson } from './orca.mjs';

// The tests below spawn a real node process as fake orca; the production orca_ms default is not under test, so success paths inject a timeout that load cannot reach.
const SPAWN_TIMEOUT_MS = 60_000;

/** @template T @param {string} scriptBody @param {(dir: string) => T} fn @returns {T} */
function withFakeOrca(scriptBody, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-test-'));
  const bin = join(dir, 'orca');
  writeFileSync(bin, `#!/usr/bin/env node\n${scriptBody}`);
  chmodSync(bin, 0o755);
  const prev = process.env.PATH;
  process.env.PATH = `${dir}:${prev || ''}`;
  try {
    return fn(dir);
  } finally {
    process.env.PATH = prev;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('orcaJson: runs orca <args> --json and returns parsed .result', () => {
  const res = withFakeOrca(
    `const args = process.argv.slice(2);
     if (args.at(-1) !== '--json') process.exit(2);
     process.stdout.write(JSON.stringify({ ok: true, result: { echo: args } }));`,
    () => orcaJson(['orchestration', 'worker-list'], { timeout: SPAWN_TIMEOUT_MS }),
  );
  assert.deepEqual(res, { echo: ['orchestration', 'worker-list', '--json'] });
});

test('orcaJson: returns null on non-zero exit, invalid JSON, or missing binary', () => {
  const exitFail = withFakeOrca('process.exit(1);', () => orcaJson(['orchestration', 'worker-list'], { timeout: SPAWN_TIMEOUT_MS }));
  assert.equal(exitFail, null);

  const badJson = withFakeOrca('process.stdout.write("not json");', () => orcaJson(['orchestration', 'worker-list'], { timeout: SPAWN_TIMEOUT_MS }));
  assert.equal(badJson, null);

  const prev = process.env.PATH;
  process.env.PATH = '/nonexistent-orca-bin-dir';
  try {
    assert.equal(orcaJson(['orchestration', 'worker-list']), null);
  } finally {
    process.env.PATH = prev;
  }
});

test('orcaJson: forwards optional env to orca process', () => {
  const res = withFakeOrca(
    `process.stdout.write(JSON.stringify({ ok: true, result: { val: process.env.ORCA_TEST_ENV || null } }));`,
    () => orcaJson(['orchestration', 'worker-list'], { timeout: SPAWN_TIMEOUT_MS, env: { ...process.env, ORCA_TEST_ENV: 'from-opt' } }),
  );
  assert.deepEqual(res, { val: 'from-opt' });
});

test('orcaJson: returns null when orca outlives the injected timeout', () => {
  const res = withFakeOrca(
    `setTimeout(() => process.stdout.write(JSON.stringify({ ok: true, result: 1 })), 60000);`,
    () => orcaJson(['orchestration', 'worker-list'], { timeout: 200 }),
  );
  assert.equal(res, null);
});
