import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIND_TABLE, checkRow, sampleRow, missingPaths } from './audit-kinds.mjs';

test('guard row without common fields passes; missing guard is named', () => {
  const row = { platform: 'claude-code', effects: { block: 0, inject: 0 }, project: 'p', guard: 'g', kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 } };
  assert.deepEqual(checkRow('guard', row), []);
  const { platform, effects, ...v1 } = row;
  assert.deepEqual(checkRow('guard', v1, 1), [], 'a v1 row passes its own version');
  const { guard, ...rest } = row;
  const p = checkRow('guard', rest);
  assert.equal(p.length, 1);
  assert.match(p[0], /guard/);
});

test('wrong type names the field', () => {
  const row = { ...sampleRow('curate-run'), drafts: 'x' };
  assert.match(checkRow('curate-run', row).join(), /drafts/);
});

test('unknown kind', () => assert.deepEqual(checkRow('nope', {}), ['unknown kind nope']));

test('every kind accepts its sample row; only curate-run (v 3) and guard (v 2) are past v 1', () => {
  for (const k of Object.keys(KIND_TABLE)) {
    assert.deepEqual(checkRow(k, sampleRow(k)), [], k);
    assert.equal(KIND_TABLE[k].v, k === 'curate-run' ? 3 : k === 'guard' ? 2 : 1, k);
  }
});

test('curate-run v1 rows (no findings) pass at v 1 and report findings missing', () => {
  const { findings, source, declinedByKind, vetoedByKind, skippedByKind, ...old } = sampleRow('curate-run');
  assert.deepEqual(checkRow('curate-run', old, 1), []);
  assert.match(checkRow('curate-run', old).join(), /findings/);
  assert.ok(missingPaths('curate-run', { v: 1 }).includes('findings'));
  assert.deepEqual(missingPaths('curate-run', { v: 2 }), ['source', 'declinedByKind', 'declinedByKind.rule', 'declinedByKind.skill', 'vetoedByKind', 'vetoedByKind.rule', 'vetoedByKind.skill', 'skippedByKind', 'skippedByKind.rule', 'skippedByKind.skill']);
  assert.deepEqual(missingPaths('curate-run', { v: 3 }), []);
});

test('snapshot key', () => {
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46', partial: true }), '2026-W46|partial');
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46' }), '2026-W46');
});

test('missingPaths lists current-schema paths the row version lacks', () => {
  const table = { k: { name: 'k', v: 2, key: () => 'k', fields: { 1: { a: 'string' }, 2: { a: 'string', platform: 'string' } } } };
  assert.deepEqual(missingPaths('k', { v: 1 }, table), ['platform']);
  assert.deepEqual(missingPaths('k', { v: 2 }, table), []);
  assert.deepEqual(checkRow('k', { a: 'x' }, 1, table), []);
  assert.match(checkRow('k', { a: 'x' }, 2, table).join(), /platform/);
});
