import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { eligible, indexStubs } from './sweep.mjs';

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
