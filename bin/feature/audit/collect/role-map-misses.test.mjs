import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import collector from './role-map-misses.mjs';

test('role-map-misses collector reads .cache/role-map-misses.jsonl into weekly rows', () => {
  const bank = tmp();
  mkdirSync(join(bank, '.cache'), { recursive: true });
  writeFileSync(join(bank, '.cache', 'role-map-misses.jsonl'), [
    JSON.stringify({ at: '2026-11-25T06:05:01.770Z', handle: 'term_1', waitedMs: 2001, source: 'guard subagent-start' }),
    JSON.stringify({ at: '2026-11-25T07:00:00.000Z', handle: 'term_2', waitedMs: 5000 }),
    '{bad json',
    JSON.stringify({ at: 'not-a-date', handle: 'term_3', waitedMs: 100 }),
  ].join('\n') + '\n');
  const rows = collector.collect({ bank });
  assert.deepEqual(rows, [
    { kind: 'role-map-misses', week: '2026-W48', ts: '2026-11-25T06:05:01.770Z', handle: 'term_1', waitedMs: 2001, source: 'guard subagent-start' },
    { kind: 'role-map-misses', week: '2026-W48', ts: '2026-11-25T07:00:00.000Z', handle: 'term_2', waitedMs: 5000, source: null },
  ]);
  assert.deepEqual(collector.collect({ bank: tmp() }), []);
});
