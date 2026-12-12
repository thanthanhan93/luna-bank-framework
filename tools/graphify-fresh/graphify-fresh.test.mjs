import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, g } from '../../bin/testkit.mjs';

const SCRIPT = new URL('./graphify-fresh.mjs', import.meta.url).pathname;
const runFresh = (cwd, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
const sha256 = text => createHash('sha256').update(text).digest('hex');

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

test('graphify-fresh: prints OK and exits 0 when commits since head_sha only touch docs', () => {
  const { dir, head } = initRepo();
  writeMeta(dir, { ok: true, head_sha: head, graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(join(dir, 'CLAUDE.md'), '# docs\n');
  writeFileSync(join(dir, 'docs/note.md'), 'note\n');
  g(dir, 'add', 'CLAUDE.md', 'docs/note.md');
  g(dir, 'commit', '-q', '-m', 'docs only');
  const r = runFresh(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'OK\n');
});

test('graphify-fresh: prints STALE and exits 1 when commits since head_sha touch code dirs', () => {
  for (const codeDir of ['bin', 'adapters', 'hooks', 'tools']) {
    const { dir, head } = initRepo();
    writeMeta(dir, { ok: true, head_sha: head, graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
    mkdirSync(join(dir, codeDir), { recursive: true });
    writeFileSync(join(dir, codeDir, 'sample.mjs'), 'export const x = 1;\n');
    g(dir, 'add', `${codeDir}/sample.mjs`);
    g(dir, 'commit', '-q', '-m', `touch ${codeDir}`);
    const r = runFresh(dir);
    assert.equal(r.status, 1, `expected STALE for ${codeDir}`);
    assert.equal(r.stdout, 'STALE\n', `expected STALE stdout for ${codeDir}`);
  }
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

test('graphify-fresh --stamp: writes ok:true meta.json when graph.json exists and makes check OK', () => {
  const { dir, head } = initRepo();
  const graphBody = '{"nodes":[{"id":"a"}],"links":[]}\n';
  mkdirSync(join(dir, 'graphify-out'), { recursive: true });
  writeFileSync(join(dir, 'graphify-out/graph.json'), graphBody);
  writeMeta(dir, { ok: false, error: 'old failure', head_sha: '0'.repeat(40), checked_at: '2026-11-23T00:00:00Z' });

  const rStamp = runFresh(dir, '--stamp');
  assert.equal(rStamp.status, 0, rStamp.stderr);
  assert.equal(rStamp.stdout, 'OK\n');

  const meta = JSON.parse(readFileSync(join(dir, 'graphify-out/meta.json'), 'utf8'));
  assert.equal(meta.ok, true);
  assert.equal(meta.head_sha, head);
  assert.equal(meta.graph_sha256, sha256(graphBody));
  assert.ok(!Number.isNaN(Date.parse(meta.checked_at)), `invalid checked_at: ${meta.checked_at}`);

  const rCheck = runFresh(dir);
  assert.equal(rCheck.status, 0, rCheck.stderr);
  assert.equal(rCheck.stdout, 'OK\n');
});

test('graphify-fresh --stamp: prints STALE and exits 1 when graph.json is missing', () => {
  const { dir, head } = initRepo();
  writeMeta(dir, { ok: true, head_sha: head, graph_sha256: 'abc', checked_at: '2026-11-23T00:00:00Z' });
  const r = runFresh(dir, '--stamp');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
});

test('graphify-fresh --stamp-error: writes an ok:false stamp with the reason at HEAD and makes check STALE', () => {
  const { dir, head } = initRepo();
  const r = runFresh(dir, '--stamp-error', 'extract timeout');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'STALE\n');
  const metaPath = join(dir, 'graphify-out/meta.json');
  assert.ok(existsSync(metaPath), 'meta.json written');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  assert.equal(meta.ok, false);
  assert.equal(meta.error, 'extract timeout');
  assert.equal(meta.head_sha, head);
  assert.ok(!Number.isNaN(Date.parse(meta.checked_at)), `invalid checked_at: ${meta.checked_at}`);
  assert.equal(runFresh(dir).stdout, 'STALE\n');
});
