import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { orcaCapture, orcaExec, orcaJson, orcaRun } from './orca.mjs';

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
    () => orcaJson(['orchestration', 'worker-list']),
  );
  assert.deepEqual(res, { echo: ['orchestration', 'worker-list', '--json'] });
});

test('orcaJson: returns null on non-zero exit, invalid JSON, or missing binary', () => {
  const exitFail = withFakeOrca('process.exit(1);', () => orcaJson(['orchestration', 'worker-list']));
  assert.equal(exitFail, null);

  const badJson = withFakeOrca('process.stdout.write("not json");', () => orcaJson(['orchestration', 'worker-list']));
  assert.equal(badJson, null);

  const prev = process.env.PATH;
  process.env.PATH = '/nonexistent-orca-bin-dir';
  try {
    assert.equal(orcaJson(['orchestration', 'worker-list']), null);
  } finally {
    process.env.PATH = prev;
  }
});

test('orcaRun: runs orca with args and env, returns exit status, 127 when missing', () => {
  const code0 = withFakeOrca(
    `const args = process.argv.slice(2);
     if (args[0] !== 'orchestration' || args[1] !== 'send' || process.env.ORCA_TEST_FLAG !== 'yes') process.exit(3);
     process.exit(0);`,
    () => orcaRun(['orchestration', 'send'], { env: { ...process.env, ORCA_TEST_FLAG: 'yes' } }),
  );
  assert.equal(code0, 0);

  const code4 = withFakeOrca('process.exit(4);', () => orcaRun(['terminal', 'list']));
  assert.equal(code4, 4);

  const prev = process.env.PATH;
  process.env.PATH = '/nonexistent-orca-bin-dir';
  try {
    assert.equal(orcaRun(['terminal', 'list']), 127);
  } finally {
    process.env.PATH = prev;
  }
});

test('orcaRun: applies no default probe timeout even when BANK_ORCA_TIMEOUT_MS is tiny', () => {
  const prev = process.env.BANK_ORCA_TIMEOUT_MS;
  process.env.BANK_ORCA_TIMEOUT_MS = '50';
  try {
    const code = withFakeOrca(
      'setTimeout(() => process.exit(0), 300);',
      () => orcaRun(['orchestration', 'check', '--wait']),
    );
    assert.equal(code, 0);
  } finally {
    if (prev === undefined) delete process.env.BANK_ORCA_TIMEOUT_MS;
    else process.env.BANK_ORCA_TIMEOUT_MS = prev;
  }
});

test('orcaCapture: runs orca without appending --json and returns parsed .result or null', () => {
  const res = withFakeOrca(
    `const args = process.argv.slice(2);
     if (args.includes('--json')) process.exit(2);
     process.stdout.write(JSON.stringify({ ok: true, result: { got: args, flag: process.env.CAPTURE_ENV || '' } }));`,
    () => orcaCapture(['orchestration', 'worker-show'], { env: { ...process.env, CAPTURE_ENV: 'ok' } }),
  );
  assert.deepEqual(res, { got: ['orchestration', 'worker-show'], flag: 'ok' });

  const noResult = withFakeOrca('process.stdout.write(JSON.stringify({ ok: true }));', () => orcaCapture(['x']));
  assert.equal(noResult, null);

  const badExit = withFakeOrca('process.exit(1);', () => orcaCapture(['x']));
  assert.equal(badExit, null);

  const badJson = withFakeOrca('process.stdout.write("nope");', () => orcaCapture(['x']));
  assert.equal(badJson, null);
});

/** @template T @param {string} scriptBody @param {(dir: string) => Promise<T>} fn @returns {Promise<T>} */
async function withFakeOrcaAsync(scriptBody, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-test-'));
  const bin = join(dir, 'orca');
  writeFileSync(bin, `#!/usr/bin/env node\n${scriptBody}`);
  chmodSync(bin, 0o755);
  const prev = process.env.PATH;
  process.env.PATH = `${dir}:${prev || ''}`;
  try {
    return await fn(dir);
  } finally {
    process.env.PATH = prev;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('orcaExec: resolves stdout string and rejects on error', async () => {
  const out = await withFakeOrcaAsync(
    `process.stdout.write(JSON.stringify({ args: process.argv.slice(2) }));`,
    () => orcaExec(['account', 'list', '--json']),
  );
  assert.deepEqual(JSON.parse(out), { args: ['account', 'list', '--json'] });

  await assert.rejects(() => withFakeOrcaAsync('process.exit(1);', () => orcaExec(['account', 'list'])));
});
