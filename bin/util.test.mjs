import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import { one, readJson, writeJson, isBg, BG_ENV, dirLock, dirUnlock } from './util.mjs';

test('util: writeJson mkdirs and formats, readJson roundtrips, one collapses whitespace', () => {
  const d = tmp(), f = join(d, 'a', 'b.json');
  writeJson(f, { x: 1 });
  assert.ok(existsSync(f));
  assert.equal(readFileSync(f, 'utf8'), '{\n "x": 1\n}\n');
  assert.deepEqual(readJson(f), { x: 1 });
  assert.equal(one('  a   b\tc '), 'a b c');
});

test('util: isBg is true only for BANK_BG=1; BG_ENV names the variable', () => {
  assert.equal(BG_ENV, 'BANK_BG');
  assert.equal(isBg({ BANK_BG: '1' }), true);
  assert.equal(isBg({}), false);
  assert.equal(isBg({ BANK_BG: '0' }), false);
});

test('dirLock: second taker loses until unlocked; a lock older than staleMs is reclaimed', () => {
  const l = join(tmp(), 'sub', 'x.lock');
  assert.equal(dirLock(l, 1000), true);
  assert.equal(dirLock(l, 1000), false);
  dirUnlock(l);
  assert.equal(dirLock(l, 1000), true);
  const t = (Date.now() - 5000) / 1000;
  utimesSync(l, t, t);
  assert.equal(dirLock(l, 1000), true);
});
