import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, g } from '../bin/testkit.mjs';

const SCRIPT = new URL('./graphify-fresh.mjs', import.meta.url).pathname;
const runFresh = cwd => spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });

function initRepo() {
  const dir = tmp('gfresh-');
  g(dir, 'init', '-q', '-b', 'main');
  g(dir, 'commit', '-q', '--allow-empty', '-m', 'init');
  const head = g(dir, 'rev-parse', 'HEAD').trim();
  return { dir, head };
}

function writeMeta(dir, data) {
  mkdirSync(join(dir, 'graphify-out'), { recursive: true });
  writeFileSync(join(dir, 'graphify-out/meta.json'), typeof data === 'string' ? data : JSON.stringify(data));
}

test('graphify-fresh: prints OK and exits 0 when meta.json has ok:true and matching head_sha', () => {
  const { dir, head } = initRepo();
  writeMeta(dir, { ok: true, head_sha: head, graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
  const r = runFresh(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'OK\n');
});

test('graphify-fresh: prints STALE and exits 1 when meta.json is missing', () => {
  const { dir } = initRepo();
  const r = runFresh(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});

test('graphify-fresh: prints STALE and exits 1 when meta.json is unparseable JSON', () => {
  const { dir } = initRepo();
  writeMeta(dir, '{not valid json');
  const r = runFresh(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});

test('graphify-fresh: prints STALE and exits 1 when ok is false', () => {
  const { dir, head } = initRepo();
  writeMeta(dir, { ok: false, error: 'extract failed', head_sha: head, checked_at: '2026-11-23T00:00:00Z' });
  const r = runFresh(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});

test('graphify-fresh: prints STALE and exits 1 when head_sha mismatches current git HEAD', () => {
  const { dir } = initRepo();
  writeMeta(dir, { ok: true, head_sha: '0'.repeat(40), graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
  const r = runFresh(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});

test('graphify-fresh: resolves repo root when run from a subdirectory', () => {
  const { dir, head } = initRepo();
  const sub = join(dir, 'nested/dir');
  mkdirSync(sub, { recursive: true });
  writeMeta(dir, { ok: true, head_sha: head, graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
  const r = runFresh(sub);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'OK\n');
});

test('graphify-fresh: prints STALE and exits 1 outside a git repo', () => {
  const dir = tmp('gfresh-nogit-');
  const r = runFresh(dir);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});
