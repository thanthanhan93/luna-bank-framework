import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { HISTORY_REL, appendRows, readHistory } from './audit-history.mjs';

const GUARD = { kind: 'guard', week: '2026-W40', project: 'p', guard: 'g', kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 } };
const NOW = new Date('2026-11-16T10:00:00Z');

test('a bad row throws and nothing is written, even beside a good row', () => {
  const b = tmp(), { guard, ...bad } = GUARD;
  assert.throws(() => appendRows(b, [bad], NOW), /audit history: guard: .*guard/);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
  assert.throws(() => appendRows(b, [GUARD, { ...bad, week: '2026-W41' }], NOW), /audit history: guard: /);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
});

test('a good row is stamped with the kind v; a rerun appends nothing', () => {
  const b = tmp();
  const [r] = appendRows(b, [GUARD], NOW);
  assert.equal(r.v, 1);
  assert.deepEqual(appendRows(b, [GUARD], NOW), []);
  assert.equal(readHistory(b).length, 1);
});

test('unknown kind throws on append', () => {
  assert.throws(() => appendRows(tmp(), [{ kind: 'nope' }], NOW), /audit history: unknown kind nope/);
});

test('read skips torn lines and unknown kinds; check mode throws on a bad row', () => {
  const b = tmp(), f = join(b, HISTORY_REL);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, '{"v":1,"kind":"guard","key":"k","week":"2026-W40","at":"x"}\n{"v":1,"kind":"nope","key":"k"}\n{torn');
  assert.equal(readHistory(b).length, 1);
  assert.throws(() => readHistory(b, { check: true }), /audit history: guard k: /);
});
