import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import collector from './session-role.mjs';

test('session-role collector snapshots worker session roles from .cache/role-map-worker-sessions', () => {
  const bank = tmp();
  mkdirSync(join(bank, '.cache'), { recursive: true });
  writeFileSync(join(bank, '.cache', 'role-map-worker-sessions'), [
    'sess-legacy',
    'sess-impl\timplementer',
    'sess-lead\tlead',
    'sess-legacy\treviewer',
  ].join('\n') + '\n');
  const now = Date.parse('2026-11-26T12:00:00Z');
  const rows = collector.collect({ bank, now });
  assert.deepEqual(rows, [
    { kind: 'session-role', week: '2026-W48', session: 'sess-impl', role: 'implementer' },
    { kind: 'session-role', week: '2026-W48', session: 'sess-lead', role: 'lead' },
    { kind: 'session-role', week: '2026-W48', session: 'sess-legacy', role: 'reviewer' },
  ]);
  assert.deepEqual(collector.collect({ bank: tmp(), now }), []);
});
