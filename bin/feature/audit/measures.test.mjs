import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEASURES, DROPPED_MEASURES, KEPT_MEASURE_IDS } from './measures.mjs';

test('every dropped measure id names a registered measure and carries a non-empty reason', () => {
  const registered = new Set(MEASURES.map((m) => m.name));
  assert.ok(DROPPED_MEASURES.size > 0);
  for (const [id, reason] of DROPPED_MEASURES) {
    assert.ok(registered.has(id), `dropped id is not a registered measure: ${id}`);
    assert.equal(typeof reason, 'string', `reason for ${id}`);
    assert.ok(reason.trim().length > 0, `empty reason for dropped measure ${id}`);
  }
});

test('kept measures are the registered measures that are not dropped', () => {
  assert.equal(KEPT_MEASURE_IDS.length, MEASURES.length - DROPPED_MEASURES.size);
  for (const id of KEPT_MEASURE_IDS) assert.ok(!DROPPED_MEASURES.has(id));
});

test('no measure needs the judge loader, and the four judge-only measures are gone', () => {
  const ids = MEASURES.map(m => m.name);
  for (const id of ['verified-body-complete', 'consistency-run-kind-share', 'autonomy-turn-class-share', 'unwanted-stop-or-workaround-share']) {
    assert.equal(ids.includes(id), false, id);
    assert.equal(DROPPED_MEASURES.has(id), false, id);
  }
});
