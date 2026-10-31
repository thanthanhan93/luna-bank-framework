import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from './testkit.mjs';
import { one, readJson, writeJson, isBg, BG_ENV } from './util.mjs';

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

test('util: bgEnv adds BANK_BG=1 without touching the source env; noopInBg skips the run in a bg child only', async () => {
  const { bgEnv, noopInBg } = await import('./util.mjs');
  const src = { A: 'x' };
  assert.deepEqual(bgEnv(src), { A: 'x', BANK_BG: '1' });
  assert.deepEqual(src, { A: 'x' });
  const run = noopInBg(() => 7);
  const prev = process.env.BANK_BG;
  try {
    delete process.env.BANK_BG; assert.equal(run(), 7);
    process.env.BANK_BG = '1'; assert.equal(run(), 0);
  } finally { if (prev === undefined) delete process.env.BANK_BG; else process.env.BANK_BG = prev; }
});
