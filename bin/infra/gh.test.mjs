import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const GH = join(dirname(fileURLToPath(import.meta.url)), 'gh.mjs');
const BASE_PATH = '/usr/bin:/bin';

// Fake `gh` on PATH: logs "$PWD $@" to $GH_LOG, prints $GH_OUT, then sleeps $GH_SLEEP if set (else exits $GH_RC).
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

// Calls one gh.mjs export in a child with the given PATH and env; returns the parsed result.
const call = (fn, args, { path, env = {} }) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import * as g from ${JSON.stringify(GH)}; process.stdout.write(JSON.stringify(g[${JSON.stringify(fn)}](...${JSON.stringify(args)})));`],
  { encoding: 'utf8', env: { PATH: path, ...env } });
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

const OK = '[{"number":7,"state":"MERGED","baseRefName":"main","mergedAt":"2026-11-07T10:00:00Z","headRefOid":"h7"}]';

test('prsByHead: parses the json, passes branch, runs in cwd', () => {
  const f = fake();
  const res = call('prsByHead', [f.cwd, 'feat-x'], { path: `${f.bin}:${BASE_PATH}`, env: { GH_LOG: f.log, GH_OUT: OK, GH_RC: '0' } });
  assert.deepEqual(res, { ok: true, prs: [{ number: 7, state: 'MERGED', baseRefName: 'main', mergedAt: '2026-11-07T10:00:00Z', headRefOid: 'h7' }] });
  assert.equal(readFileSync(f.log, 'utf8').trim(), `${realpathSync(f.cwd)} pr list --head feat-x --state all --json number,state,baseRefName,mergedAt,headRefOid`);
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
