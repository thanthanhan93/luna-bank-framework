import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { cacheRoot, dbPath, curateDir, ensureCache } from './cache.mjs';

test('paths: root, db and curate dir hang off <bank>/.cache', () => {
  assert.equal(cacheRoot('/b'), '/b/.cache');
  assert.equal(dbPath('/b'), '/b/.cache/bank.db');
  assert.equal(curateDir('/b'), '/b/.cache/curate');
});

test('ensureCache (default): creates .cache with "*\\n" gitignore, keeps an existing .gitignore, idempotent', () => {
  const b = tmp();
  ensureCache(b);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache/.gitignore'), 'custom\n');
  ensureCache(b);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), 'custom\n');
  rmSync(b, { recursive: true });
});

test('ensureCache (default): a failure to write the gitignore throws', () => {
  if (process.getuid && process.getuid() === 0) return;
  const b = tmp();
  mkdirSync(join(b, '.cache'));
  chmodSync(join(b, '.cache'), 0o500);
  try { assert.throws(() => ensureCache(b), /EACCES/); } finally { chmodSync(join(b, '.cache'), 0o700); rmSync(b, { recursive: true }); }
});

test('ensureCache (swallow): overwrites .gitignore, idempotent', () => {
  const b = tmp();
  ensureCache(b, { swallow: true });
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache/.gitignore'), 'custom\n');
  ensureCache(b, { swallow: true });
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
  assert.ok(existsSync(join(b, '.cache')));
  rmSync(b, { recursive: true });
});

test('ensureCache (swallow): an unwritable .cache does not throw', () => {
  if (process.getuid && process.getuid() === 0) return;
  const b = tmp();
  mkdirSync(join(b, '.cache'));
  chmodSync(join(b, '.cache'), 0o500);
  try { assert.doesNotThrow(() => ensureCache(b, { swallow: true })); assert.ok(!existsSync(join(b, '.cache/.gitignore'))); }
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
