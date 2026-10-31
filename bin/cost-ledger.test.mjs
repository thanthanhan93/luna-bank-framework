import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import { readLedger, appendGen, compact, readSeen, writeSeen, withIngestLock, ledgerFile, costDir } from './cost-ledger.mjs';

test('appendGen / readLedger: latest generation per src wins; moved keys and emptied sources drop out', () => {
  const b = tmp();
  appendGen(b, { a: [{ k: 'usage', run: 'r1', out: 1 }], b: [{ k: 'usage', out: 5 }] }, 1);
  appendGen(b, { a: [{ k: 'usage', run: 'r2', out: 2 }] }, 2);
  appendGen(b, { b: [] }, 3);
  const rows = readLedger(b).filter(r => r.k !== 'none');
  assert.deepEqual(rows.map(r => [r.src, r.run, r.out]), [['a', 'r2', 2]]);
  assert.equal(readFileSync(join(b, '.cache', '.gitignore'), 'utf8'), '*\n', 'cache self-ignored');
});

test('readLedger: missing file is empty; bad lines are skipped', () => {
  const b = tmp();
  assert.deepEqual(readLedger(b), []);
  appendGen(b, { a: [{ k: 'usage' }] }, 1);
  appendFileSync(ledgerFile(b), '{bad\n');
  assert.equal(readLedger(b).length, 1);
});

test('compact rewrites only past the threshold and keeps the latest generation', () => {
  const b = tmp();
  appendGen(b, { a: [{ k: 'usage', out: 1 }] }, 1);
  appendGen(b, { a: [{ k: 'usage', out: 2 }] }, 2);
  assert.equal(compact(b, 1e9), false);
  assert.equal(compact(b, 1), true);
  const lines = readFileSync(ledgerFile(b), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).out, 2);
});

test('seen state round trip; defaults when missing', () => {
  const b = tmp();
  assert.deepEqual(readSeen(b), { v: 0, files: {}, runs: {}, routerDay: '' });
  mkdirSync(costDir(b), { recursive: true });
  writeSeen(b, { files: { f: '1:2' }, runs: {}, routerDay: '2026-10-31' });
  assert.equal(readSeen(b).files.f, '1:2');
});

test('withIngestLock: a second ingest skips while the first holds the lock; lock released after', async () => {
  const b = tmp();
  let inner;
  const r = await withIngestLock(b, async () => { inner = await withIngestLock(b, () => 'x'); return 'done'; });
  assert.equal(r, 'done');
  assert.deepEqual(inner, { skipped: true });
  assert.equal(existsSync(join(costDir(b), 'ingest.lock')), false);
});
