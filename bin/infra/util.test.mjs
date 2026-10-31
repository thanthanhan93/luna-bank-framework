import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { one, readJson, writeJson, isUrlSource } from './util.mjs';

test('util: writeJson mkdirs and formats, readJson roundtrips, one collapses whitespace', () => {
  const d = tmp(), f = join(d, 'a', 'b.json');
  writeJson(f, { x: 1 });
  assert.ok(existsSync(f));
  assert.equal(readFileSync(f, 'utf8'), '{\n "x": 1\n}\n');
  assert.deepEqual(readJson(f), { x: 1 });
  assert.equal(one('  a   b\tc '), 'a b c');
});

test('isUrlSource: urls true, evidence false', () => {
  assert.equal(isUrlSource('https://a.b/c'), true);
  assert.equal(isUrlSource(' WWW.a.b'), true);
  assert.equal(isUrlSource('commit abc1234'), false);
  assert.equal(isUrlSource('bin/x.mjs:3'), false);
  assert.equal(isUrlSource(undefined), false);
});
