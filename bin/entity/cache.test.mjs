import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { cacheRoot, dbPath, curateDir, auditDir, opencodeSessionsDir, agySessionsDir, initCacheDir, BG_LOG_FILE, RUNS_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE } from './cache.mjs';

test('paths: root, db, curate, audit and sessions dirs hang off <bank>/.cache', () => {
  assert.equal(cacheRoot('/b'), '/b/.cache');
  assert.equal(dbPath('/b'), '/b/.cache/bank.db');
  assert.equal(curateDir('/b'), '/b/.cache/curate');
  assert.equal(auditDir('/b'), '/b/.cache/audit');
  assert.equal(opencodeSessionsDir('/b'), '/b/.cache/opencode-sessions');
  assert.equal(agySessionsDir('/b'), '/b/.cache/agy-sessions');
});

test('initCacheDir (default): creates .cache with "*\\n" gitignore, keeps an existing .gitignore, idempotent', () => {
  const b = tmp();
  initCacheDir(b);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache/.gitignore'), 'custom\n');
  initCacheDir(b);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), 'custom\n');
  rmSync(b, { recursive: true });
});

test('initCacheDir (default): a failure to write the gitignore throws', () => {
  if (process.getuid && process.getuid() === 0) return;
  const b = tmp();
  mkdirSync(join(b, '.cache'));
  chmodSync(join(b, '.cache'), 0o500);
  try { assert.throws(() => initCacheDir(b), /EACCES/); } finally { chmodSync(join(b, '.cache'), 0o700); rmSync(b, { recursive: true }); }
});

test('initCacheDir (ignoreGitignoreError): overwrites .gitignore, idempotent', () => {
  const b = tmp();
  initCacheDir(b, { ignoreGitignoreError: true });
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache/.gitignore'), 'custom\n');
  initCacheDir(b, { ignoreGitignoreError: true });
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.ok(existsSync(join(b, '.cache')));
  rmSync(b, { recursive: true });
});

test('initCacheDir (ignoreGitignoreError): an unwritable .cache does not throw', () => {
  if (process.getuid && process.getuid() === 0) return;
  const b = tmp();
  mkdirSync(join(b, '.cache'));
  chmodSync(join(b, '.cache'), 0o500);
  try { assert.doesNotThrow(() => initCacheDir(b, { ignoreGitignoreError: true })); assert.ok(!existsSync(join(b, '.cache/.gitignore'))); }
  finally { chmodSync(join(b, '.cache'), 0o700); rmSync(b, { recursive: true }); }
});

test('sync cache: path under .cache, missing or corrupt file reads {}, write is atomic and round-trips', async () => {
  const { syncCachePath, readSyncCache, writeSyncCache } = await import('./cache.mjs');
  const bank = tmp();
  assert.equal(typeof syncCachePath, 'function');
  assert.equal(syncCachePath(bank), join(bank, '.cache', 'backlog-sync.json'));
  assert.deepEqual(readSyncCache(bank), {});
  const e = { 'p/x': { pr: 7, prState: 'OPEN', base: 'main', at: '2026-11-08T10:00:00.000Z', ghOk: true } };
  writeSyncCache(bank, e);
  assert.deepEqual(readSyncCache(bank), e);
  assert.deepEqual(readdirSync(join(bank, '.cache')).filter(f => f.includes('.tmp-')), []);
  writeFileSync(syncCachePath(bank), '{not json');
  assert.deepEqual(readSyncCache(bank), {});
  for (const bad of ['[]', 'null', '"str"']) {
    writeFileSync(syncCachePath(bank), bad);
    assert.deepEqual(readSyncCache(bank), {}, bad);
  }
  rmSync(bank, { recursive: true });
});

test('syncKey: "<proj>/<id>"', async () => {
  const { syncKey } = await import('./cache.mjs');
  assert.equal(syncKey('p', 'a'), 'p/a');
});

test('readSyncCache: missing file is silent {}; corrupt file reports to stderr', async t => {
  const { syncCachePath, readSyncCache } = await import('./cache.mjs');
  const bank = tmp();
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', /** @param {any} m */ m => errs.push(m));
  assert.deepEqual(readSyncCache(bank), {});
  assert.equal(errs.length, 0);
  mkdirSync(join(bank, '.cache'), { recursive: true });
  writeFileSync(syncCachePath(bank), '{corrupt');
  assert.deepEqual(readSyncCache(bank), {});
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^bank: .*backlog-sync\.json:/);
  rmSync(bank, { recursive: true });
});

test('cache file names: bg.log, runs.jsonl, bg-off, bg-skip.json', () => {
  assert.deepEqual([BG_LOG_FILE, RUNS_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE], ['bg.log', 'runs.jsonl', 'bg-off', 'bg-skip.json']);
});
