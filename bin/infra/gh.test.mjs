import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { deadlineEnv } from './test-deadline-profile.mjs';

const GH = join(dirname(fileURLToPath(import.meta.url)), 'gh.mjs');
const BASE_PATH = '/usr/bin:/bin';

const fake = () => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-fake-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), [
    '#!/bin/sh',
    'echo "$PWD $@" >> "$GH_LOG"',
    'printf "%s" "$GH_OUT"',
    '[ -n "$GH_SLEEP" ] && exec sleep "$GH_SLEEP"',
    'exit "${GH_RC:-0}"',
    '',
  ].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  const cwd = join(dir, 'work');
  mkdirSync(cwd);
  return { bin, cwd, log: join(dir, 'log') };
};

/** @param {string} fn @param {unknown[]} args @param {{ path: string, env?: Record<string, string> }} o */
const call = (fn, args, { path, env = {} }) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import * as g from ${JSON.stringify(GH)}; process.stdout.write(JSON.stringify(g[${JSON.stringify(fn)}](...${JSON.stringify(args)})));`],
  { encoding: 'utf8', env: { PATH: path, ...deadlineEnv(), ...env } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('ghMs: default 5000, env wins, fraction and negative fall back', async () => {
  const { ghMs } = await import(GH);
  const prev = process.env.BANK_GH_TIMEOUT_MS;
  try {
    delete process.env.BANK_GH_TIMEOUT_MS;
    assert.equal(ghMs(), 5000);
    process.env.BANK_GH_TIMEOUT_MS = '250';
    assert.equal(ghMs(), 250);
    process.env.BANK_GH_TIMEOUT_MS = '2.5';
    assert.equal(ghMs(), 5000);
    process.env.BANK_GH_TIMEOUT_MS = '-4';
    assert.equal(ghMs(), 5000);
  } finally {
    if (prev === undefined) delete process.env.BANK_GH_TIMEOUT_MS; else process.env.BANK_GH_TIMEOUT_MS = prev;
  }
});

const OK = '[{"number":7,"state":"MERGED","baseRefName":"main","mergedAt":"2026-11-07T10:00:00Z"}]';

test('prsByHead: parses the json, passes branch, runs in cwd', () => {
  const f = fake();
  const res = call('prsByHead', [f.cwd, 'feat-x'], { path: `${f.bin}:${BASE_PATH}`, env: { GH_LOG: f.log, GH_OUT: OK, GH_RC: '0' } });
  assert.deepEqual(res, { ok: true, prs: [{ number: 7, state: 'MERGED', baseRefName: 'main', mergedAt: '2026-11-07T10:00:00Z' }] });
  assert.equal(readFileSync(f.log, 'utf8').trim(), `${realpathSync(f.cwd)} pr list --head feat-x --state all --json number,state,baseRefName,mergedAt`);
});

test('prsByHead: nonzero exit, invalid json, non-array json and timeout give ok:false with no prs', () => {
  const f = fake();
  const path = `${f.bin}:${BASE_PATH}`;
  const bad = { ok: false, prs: [] };
  assert.deepEqual(call('prsByHead', [f.cwd, 'feat-x'], { path, env: { GH_LOG: f.log, GH_OUT: OK, GH_RC: '1' } }), bad);
  assert.deepEqual(call('prsByHead', [f.cwd, 'feat-x'], { path, env: { GH_LOG: f.log, GH_OUT: 'not json', GH_RC: '0' } }), bad);
  assert.deepEqual(call('prsByHead', [f.cwd, 'feat-x'], { path, env: { GH_LOG: f.log, GH_OUT: '{"number":7}', GH_RC: '0' } }), bad);
  assert.deepEqual(call('prsByHead', [f.cwd, 'feat-x'], { path, env: { GH_LOG: f.log, GH_OUT: OK, GH_SLEEP: '3', BANK_GH_TIMEOUT_MS: '200' } }), bad);
});

test('prsByHead: gh missing from PATH gives ok:false', () => {
  const f = fake();
  const res = call('prsByHead', [f.cwd, 'feat-x'], { path: join(f.cwd, 'nowhere'), env: { GH_LOG: f.log } });
  assert.deepEqual(res, { ok: false, prs: [] });
});

test('prsByHead: a branch starting with - is refused without spawning gh', () => {
  const f = fake();
  const res = call('prsByHead', [f.cwd, '--repo=evil/x'], { path: `${f.bin}:${BASE_PATH}`, env: { GH_LOG: f.log, GH_OUT: OK, GH_RC: '0' } });
  assert.deepEqual(res, { ok: false, prs: [] });
  assert.equal(existsSync(f.log), false);
});

test('defaultBranch: reads defaultBranchRef.name; failure gives { ok: false }', () => {
  const f = fake();
  const path = `${f.bin}:${BASE_PATH}`;
  const out = '{"defaultBranchRef":{"name":"main"}}';
  assert.deepEqual(call('defaultBranch', [f.cwd], { path, env: { GH_LOG: f.log, GH_OUT: out, GH_RC: '0' } }), { ok: true, name: 'main' });
  assert.equal(readFileSync(f.log, 'utf8').trim(), `${realpathSync(f.cwd)} repo view --json defaultBranchRef`);
  assert.deepEqual(call('defaultBranch', [f.cwd], { path, env: { GH_LOG: f.log, GH_OUT: out, GH_RC: '1' } }), { ok: false });
  assert.deepEqual(call('defaultBranch', [f.cwd], { path, env: { GH_LOG: f.log, GH_OUT: '{"defaultBranchRef":null}', GH_RC: '0' } }), { ok: false });
  assert.deepEqual(call('defaultBranch', [f.cwd], { path, env: { GH_LOG: f.log, GH_OUT: out, GH_SLEEP: '3', BANK_GH_TIMEOUT_MS: '200' } }), { ok: false });
});

test('prCi: classifies no-run, failed, pending, green and computes pushAt/greenAt', () => {
  const f = fake();
  const path = `${f.bin}:${BASE_PATH}`;
  const commits = [{ committedDate: '2026-12-07T10:00:00Z' }, { committedDate: '2026-12-07T10:05:00Z' }];

  const emptyOut = JSON.stringify({ headRefOid: 'abc123', commits, statusCheckRollup: [] });
  const rEmpty = call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: emptyOut, GH_RC: '0' } });
  assert.equal(rEmpty.ok, true);
  assert.equal(rEmpty.state, 'no-run');
  assert.equal(rEmpty.headSha, 'abc123');
  assert.equal(rEmpty.pushAt, '2026-12-07T10:05:00Z');
  assert.equal(rEmpty.greenAt, null);
  assert.equal(readFileSync(f.log, 'utf8').trim(), `${realpathSync(f.cwd)} pr view 42 --json statusCheckRollup,headRefOid,commits`);

  const startupFailOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'lint', status: 'COMPLETED', conclusion: 'STARTUP_FAILURE', completedAt: '2026-12-07T10:05:05Z' },
      { name: 'test', status: 'COMPLETED', conclusion: 'STARTUP_FAILURE', completedAt: '2026-12-07T10:05:06Z' },
    ],
  });
  const rStartup = call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: startupFailOut, GH_RC: '0' } });
  assert.equal(rStartup.ok, true);
  assert.equal(rStartup.state, 'no-run');
  assert.equal(rStartup.greenAt, null);

  const failedOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'lint', status: 'COMPLETED', conclusion: 'FAILURE', completedAt: '2026-12-07T10:06:00Z' },
      { name: 'test', status: 'IN_PROGRESS', conclusion: null },
    ],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: failedOut, GH_RC: '0' } }).state, 'failed');

  const timedOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'TIMED_OUT', completedAt: '2026-12-07T10:20:00Z' }],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: timedOut, GH_RC: '0' } }).state, 'failed');

  const pendingOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-12-07T10:06:00Z' },
      { name: 'test', status: 'QUEUED', conclusion: null },
    ],
  });
  const rPending = call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: pendingOut, GH_RC: '0' } });
  assert.equal(rPending.state, 'pending');
  assert.equal(rPending.greenAt, null);

  const greenOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-12-07T10:06:00Z' },
      { name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-12-07T10:08:30Z' },
    ],
  });
  const rGreen = call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: greenOut, GH_RC: '0' } });
  assert.equal(rGreen.ok, true);
  assert.equal(rGreen.state, 'green');
  assert.equal(rGreen.pushAt, '2026-12-07T10:05:00Z');
  assert.equal(rGreen.greenAt, '2026-12-07T10:08:30Z');
  assert.equal(rGreen.checks.length, 2);

  assert.deepEqual(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: greenOut, GH_RC: '1' } }), { ok: false });
  assert.deepEqual(call('prCi', [f.cwd, 0], { path, env: { GH_LOG: f.log, GH_OUT: greenOut, GH_RC: '0' } }), { ok: false });

  const skippedNeutralOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-12-07T10:07:00Z' },
      { name: 'docs', status: 'COMPLETED', conclusion: 'SKIPPED', completedAt: '2026-12-07T10:05:10Z' },
      { name: 'lint', status: 'COMPLETED', conclusion: 'NEUTRAL', completedAt: '2026-12-07T10:05:20Z' },
    ],
  });
  const rSkip = call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: skippedNeutralOut, GH_RC: '0' } });
  assert.equal(rSkip.state, 'green');
  assert.equal(rSkip.greenAt, '2026-12-07T10:07:00Z');

  const allSkippedOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'docs', status: 'COMPLETED', conclusion: 'SKIPPED' },
      { name: 'lint', status: 'COMPLETED', conclusion: 'NEUTRAL' },
    ],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: allSkippedOut, GH_RC: '0' } }).state, 'no-run');

  const cancelledOut = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [
      { name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS', completedAt: '2026-12-07T10:07:00Z' },
      { name: 'test', status: 'COMPLETED', conclusion: 'CANCELLED', completedAt: '2026-12-07T10:06:00Z' },
    ],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: cancelledOut, GH_RC: '0' } }).state, 'failed');

  const statusCtxGreen = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [{ context: 'ci/ext', state: 'SUCCESS' }],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: statusCtxGreen, GH_RC: '0' } }).state, 'green');

  const statusCtxPending = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [{ context: 'ci/ext', state: 'PENDING' }],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: statusCtxPending, GH_RC: '0' } }).state, 'pending');

  const statusCtxFail = JSON.stringify({
    headRefOid: 'abc123',
    commits,
    statusCheckRollup: [{ context: 'ci/ext', state: 'FAILURE' }],
  });
  assert.equal(call('prCi', [f.cwd, 42], { path, env: { GH_LOG: f.log, GH_OUT: statusCtxFail, GH_RC: '0' } }).state, 'failed');
});
