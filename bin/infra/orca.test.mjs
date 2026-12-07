import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { orcaJson, orcaJsonAsync, orcaSend } from './orca.mjs';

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

test('orcaJsonAsync: resolves parsed .result, and null on exit failure or invalid JSON', async () => {
  const prev = process.env.PATH;
  const dir = mkdtempSync(join(tmpdir(), 'orca-test-'));
  const bin = join(dir, 'orca');
  try {
    process.env.PATH = `${dir}:${prev || ''}`;
    writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ ok: true, result: { echo: process.argv.slice(2) } }));`);
    chmodSync(bin, 0o755);
    assert.deepEqual(await orcaJsonAsync(['orchestration', 'worker-list'], { timeout: SPAWN_TIMEOUT_MS }), { echo: ['orchestration', 'worker-list', '--json'] });
    writeFileSync(bin, '#!/usr/bin/env node\nprocess.exit(1);');
    assert.equal(await orcaJsonAsync(['x'], { timeout: SPAWN_TIMEOUT_MS }), null);
    writeFileSync(bin, '#!/usr/bin/env node\nprocess.stdout.write("not json");');
    assert.equal(await orcaJsonAsync(['x'], { timeout: SPAWN_TIMEOUT_MS }), null);
  } finally {
    process.env.PATH = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('orcaSend: invokes orca orchestration send with --to, --type, --subject, --body', () => {
  const tmpFile = mkdtempSync(join(tmpdir(), 'orca-send-'));
  const out = join(tmpFile, 'args.json');
  try {
    const ok = withFakeOrca(
      `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.argv.slice(2)));`,
      () => orcaSend({ to: 'term-disp-1', subject: 'Answer #12', body: '12A', timeout: SPAWN_TIMEOUT_MS }),
    );
    assert.deepEqual(ok, { ok: true });
    const args = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(args, ['orchestration', 'send', '--to', 'term-disp-1', '--type', 'status', '--subject', 'Answer #12', '--body', '12A']);

    const fail = withFakeOrca('process.stderr.write("boom"); process.exit(1);', () => orcaSend({ to: 'term-disp-1', subject: 's', body: 'b', timeout: SPAWN_TIMEOUT_MS }));
    assert.equal(fail.ok, false);
    assert.match(fail.error || '', /boom|failed/);
  } finally {
    rmSync(tmpFile, { recursive: true, force: true });
  }
});
