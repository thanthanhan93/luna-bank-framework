import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as sweep from './sweep.mjs';

const { eligible, indexStubs } = sweep;

const H = 3600 * 1000, NOW = Date.parse('2026-01-02T00:00:00.000Z'), T = NOW - 5 * H;

test('eligible: live transcript is never eligible (both clauses)', () => {
  assert.equal(eligible(NOW - 10 * 60 * 1000, T, null, NOW), false);
  assert.equal(eligible(NOW - 10 * 60 * 1000, T, { closedMs: T - H }, NOW), false);
});
test('eligible: idle session with no record is eligible', () => {
  assert.equal(eligible(NOW - 2 * H, T, null, NOW), true);
});
test('eligible: closed long before the last record is eligible', () => {
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T - H }, NOW), true);
});
test('eligible: closed inside tolerance or at the last record is not eligible', () => {
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T - 1000 }, NOW), false);
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T }, NOW), false);
});
test('eligible: compares closed with last record timestamp, not mtime', () => {
  assert.equal(eligible(T + 30 * 60 * 1000, T, { closedMs: T }, NOW), false);
});

test('indexStubs: keys by stub id across projects, closedMs 0 without closed:', () => {
  const bank = mkdtempSync(join(tmpdir(), 'sweep-'));
  for (const p of ['a', 'b']) mkdirSync(join(bank, 'work', p, 'log'), { recursive: true });
  writeFileSync(join(bank, 'work/a/log/2026-01-01-0000-stub-aaaa1111.md'), '---\nclosed: 2026-01-01T00:10:00.000Z\n---\nbody\n');
  writeFileSync(join(bank, 'work/b/log/2026-01-01-0000-stub-bbbb2222.md'), '---\nsession: x\n---\nbody\n');
  writeFileSync(join(bank, 'work/b/log/2026-01-01-0000-real.md'), '---\nclosed: 2026-01-01T00:10:00.000Z\n---\n');
  const m = indexStubs(bank);
  assert.deepEqual([...m.keys()].sort(), ['aaaa1111', 'bbbb2222']);
  assert.equal(m.get('aaaa1111').closedMs, Date.parse('2026-01-01T00:10:00.000Z'));
  assert.equal(m.get('bbbb2222').closedMs, 0);
});
test('indexStubs: same id in two projects, larger closedMs wins', () => {
  const bank = mkdtempSync(join(tmpdir(), 'sweep-'));
  for (const p of ['a', 'b']) mkdirSync(join(bank, 'work', p, 'log'), { recursive: true });
  writeFileSync(join(bank, 'work/a/log/2026-01-01-0000-stub-cccc3333.md'), '---\nclosed: 2026-01-01T00:10:00.000Z\n---\n');
  writeFileSync(join(bank, 'work/b/log/2026-01-01-0000-stub-cccc3333.md'), '---\nclosed: 2026-01-01T00:20:00.000Z\n---\n');
  assert.equal(indexStubs(bank).get('cccc3333').closedMs, Date.parse('2026-01-01T00:20:00.000Z'));
});

const newBank = () => mkdtempSync(join(tmpdir(), 'sweep-'));

test('markSeen/readSeen: round-trips entries and later write wins', () => {
  const b = newBank();
  sweep.markSeen([['s1', 100], ['s2', 200]], b);
  assert.deepEqual(sweep.readSeen(b), new Map([['s1', 100], ['s2', 200]]));
  sweep.markSeen([['s1', 300]], b);
  assert.deepEqual(sweep.readSeen(b), new Map([['s1', 300], ['s2', 200]]));
});
test('markSeen: writes self-ignoring .cache/.gitignore', () => {
  const b = newBank();
  sweep.markSeen([['s1', 100]], b);
  assert.equal(readFileSync(join(b, '.cache/.gitignore'), 'utf8'), '*\n');
});
test('readSeen: missing file is empty; garbage lines are skipped', () => {
  const b = newBank();
  assert.deepEqual(sweep.readSeen(b), new Map());
  sweep.markSeen([['s1', 100]], b);
  appendFileSync(join(b, '.cache/sweep-seen'), 'garbage\nx notanumber\n\n');
  assert.deepEqual(sweep.readSeen(b), new Map([['s1', 100]]));
});
test('markSeen: prunes to the newest 2000 lines', () => {
  const b = newBank();
  sweep.markSeen(Array.from({ length: 2100 }, (_, i) => [`s${i}`, i]), b);
  const lines = readFileSync(join(b, '.cache/sweep-seen'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2000);
  const m = sweep.readSeen(b);
  assert.equal(m.has('s99'), false);
  assert.equal(m.get('s2099'), 2099);
});
test('markSeen: unwritable bank does not throw', () => {
  const b = newBank();
  writeFileSync(join(b, 'file'), 'x');
  const orig = console.error;
  console.error = () => {};
  try { assert.doesNotThrow(() => sweep.markSeen([['s1', 1]], join(b, 'file', 'bank'))); } finally { console.error = orig; }
});
