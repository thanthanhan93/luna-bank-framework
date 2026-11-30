import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { HISTORY_REL, appendRows, readHistory, migrateAudit, shiftWeek } from './audit-history.mjs';
import { KINDS, AUDIT_DIR, layerDirs } from './layers.mjs';

const GUARD = { kind: 'guard', week: '2026-W40', platform: 'claude-code', effects: { block: 0, inject: 0 }, project: 'p', guard: 'g', kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 } };
const NOW = new Date('2026-11-16T10:00:00Z');

test('a bad row throws and nothing is written, even beside a good row', () => {
  const b = tmp(), bad = /** @type {Record<string, unknown>} */ ({ ...GUARD });
  delete bad.guard;
  assert.throws(() => appendRows(b, [bad], NOW), /audit history: guard: .*guard/);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
  assert.throws(() => appendRows(b, [GUARD, { ...bad, week: '2026-W41' }], NOW), /audit history: guard: /);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
});

test('a good row is stamped with the kind v; a rerun appends nothing', () => {
  const b = tmp();
  const [r] = appendRows(b, [GUARD], NOW);
  assert.equal(r.v, 2);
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

test('a line whose kind is an array is not read', () => {
  const b = tmp(), f = join(b, HISTORY_REL);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, '{"v":1,"kind":["snapshot"],"key":"k","week":"2026-W40","at":"x"}\n');
  assert.equal(readHistory(b).length, 0);
});

const OLD = 'work/global/audit';
/** @param {unknown} kind @param {string} key */
const row = (kind, key) => JSON.stringify({ v: 1, kind, key, week: '2026-W40', at: 'x' });
/** @param {string} b @param {string} rel @param {string} s */
const put = (b, rel, s) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); };

test('migrate: the whole folder moves; the old history is emptied, not deleted', () => {
  const b = tmp();
  put(b, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W40')}\n${row('snapshot', '2026-W41')}\n`);
  put(b, `${OLD}/items-used-backfill.jsonl`, 'x\n');
  put(b, `${OLD}/judge/w/j.jsonl`, 'y\n');
  const r = migrateAudit(b);
  assert.deepEqual(r.moved.sort(), ['items-used-backfill.jsonl', 'judge']);
  assert.equal(r.merged, 2);
  assert.equal(readFileSync(join(b, 'audit/judge/w/j.jsonl'), 'utf8'), 'y\n');
  assert.equal(existsSync(join(b, OLD, 'items-used-backfill.jsonl')), false);
  assert.equal(readFileSync(join(b, OLD, 'history.jsonl'), 'utf8'), '');
  assert.equal(readHistory(b).length, 2);
});

test('migrate: a line whose kind is an array is not merged', () => {
  const b = tmp();
  put(b, `${OLD}/history.jsonl`, `${row(['snapshot'], 'k')}\n`);
  assert.equal(migrateAudit(b).merged, 0);
  assert.equal(readHistory(b).length, 0);
});

test('migrate: only rows the new file lacks are appended; a reappearing old file merges again without duplicates', () => {
  const b = tmp(), shared = row('snapshot', '2026-W40');
  put(b, `audit/history.jsonl`, `${shared}\n`);
  put(b, `${OLD}/history.jsonl`, `${shared}\n${row('snapshot', '2026-W41')}\n{torn\n${row('nope', 'k')}\n`);
  assert.equal(migrateAudit(b).merged, 1);
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W40', '2026-W41']);
  put(b, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W41')}\n${row('snapshot', '2026-W42')}\n`);
  assert.equal(migrateAudit(b).merged, 1);
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W40', '2026-W41', '2026-W42']);
  assert.equal(migrateAudit(b).merged, 0);
});

test('migrate: nothing to do, a name clash and an old-only bank', () => {
  assert.deepEqual(migrateAudit(tmp()), { moved: [], merged: 0 });
  const b = tmp();
  put(b, `${OLD}/a.jsonl`, 'old\n');
  put(b, 'audit/a.jsonl', 'new\n');
  assert.deepEqual(migrateAudit(b), { moved: [], merged: 0 });
  assert.equal(readFileSync(join(b, OLD, 'a.jsonl'), 'utf8'), 'old\n');
  const c = tmp();
  put(c, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W40')}\n`);
  assert.deepEqual(readHistory(c), []);
});

test('audit/ is not a serve tab or a layer', () => {
  assert.equal(KINDS.includes(AUDIT_DIR), false);
  assert.equal(layerDirs().includes(AUDIT_DIR), false);
});

test('shiftWeek: shifts ISO weeks including year and 53-week boundaries and rejects invalid input', () => {
  assert.equal(shiftWeek('2026-W47', 0), '2026-W47');
  assert.equal(shiftWeek('2026-W47', -2), '2026-W45');
  assert.equal(shiftWeek('2026-W47', -4), '2026-W43');
  assert.equal(shiftWeek('2026-W47', 2), '2026-W49');
  assert.equal(shiftWeek('2027-W01', -1), '2026-W53');
  assert.equal(shiftWeek('2026-W53', 1), '2027-W01');
  assert.equal(shiftWeek('2025-W01', -1), '2024-W52');
  assert.equal(shiftWeek('2025-W53', -1), null);
  assert.equal(shiftWeek('bad', -1), null);
  assert.equal(shiftWeek('2026-W47', 1.5), null);
});
