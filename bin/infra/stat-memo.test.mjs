import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { memoByStat } from './fs.mjs';

test('memoByStat: computes once while the file is unchanged, again after it grows', () => {
  const f = join(tmp(), 'a.txt');
  writeFileSync(f, 'one\n');
  const cache = new Map();
  let calls = 0;
  const read = () => memoByStat(cache, f, [f], () => { calls++; return calls; });
  assert.equal(read(), 1);
  assert.equal(read(), 1);
  appendFileSync(f, 'two\n');
  assert.equal(read(), 2);
  assert.equal(read(), 2);
});

test('memoByStat: a same-size rewrite with the same mtime is a hit, a new mtime is a miss', () => {
  const f = join(tmp(), 'a.txt');
  const stamp = new Date('2026-01-01T00:00:00Z');
  writeFileSync(f, 'aaaa');
  utimesSync(f, stamp, stamp);
  const cache = new Map();
  let calls = 0;
  const read = () => memoByStat(cache, f, [f], () => ++calls);
  assert.equal(read(), 1);
  writeFileSync(f, 'bbbb');
  utimesSync(f, stamp, stamp);
  assert.equal(read(), 1);
  const later = new Date('2026-01-01T00:00:05Z');
  utimesSync(f, later, later);
  assert.equal(read(), 2);
});

test('memoByStat: every listed file is part of the key, and a missing file keys as empty', () => {
  const d = tmp();
  const a = join(d, 'a'), b = join(d, 'b');
  writeFileSync(a, 'x');
  const cache = new Map();
  let calls = 0;
  const read = () => memoByStat(cache, 'id', [a, b], () => ++calls);
  assert.equal(read(), 1);
  assert.equal(read(), 1);
  writeFileSync(b, 'y');
  assert.equal(read(), 2);
});

test('memoByStat: graceMs keeps a changed file\'s result until it is that old', () => {
  const f = join(tmp(), 'a.txt');
  writeFileSync(f, 'one');
  const cache = new Map();
  let calls = 0;
  const read = (/** @type {number} */ graceMs) => memoByStat(cache, f, [f], () => ++calls, { graceMs });
  assert.equal(read(60_000), 1);
  appendFileSync(f, 'more');
  assert.equal(read(60_000), 1);
  assert.equal(read(0), 2);
});

test('memoByStat: the oldest entry leaves when the cache passes max', () => {
  const f = join(tmp(), 'a.txt');
  writeFileSync(f, 'x');
  const cache = new Map();
  let calls = 0;
  const read = (/** @type {string} */ id) => memoByStat(cache, id, [f], () => ++calls, { max: 2 });
  read('a'); read('b'); read('c');
  assert.deepEqual([...cache.keys()], ['b', 'c']);
  assert.equal(read('a'), 4);
});
