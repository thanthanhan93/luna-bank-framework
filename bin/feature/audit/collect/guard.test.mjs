import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendSignal } from '../../../entity/guard-signal.mjs';
import guard from './guard.mjs';
import guardSessions from './guard-sessions.mjs';

const NOW = new Date('2026-11-16T12:00:00Z');
const bank = mkdtempSync(join(tmpdir(), 'guard-collect-'));
/**
 * @param {Record<string, unknown>} rec
 * @param {string} sid
 * @param {string} now
 */
const put = (rec, sid, now) => appendSignal({ version: '1', ...rec }, { bank, project: 'p', sid, now: new Date(now) });
put({ guard: 'gd', kind: 'fire', effect: 'block' }, 'abcdef12', '2026-11-10T10:00:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'inject' }, 'abcdef12', '2026-11-10T10:01:00Z');
put({ guard: 'other', kind: 'run' }, 'abcdef12', '2026-11-10T10:02:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'inject' }, 'ses_abcdef', '2026-11-11T10:00:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'block' }, 'abcdef12', '2026-11-16T09:00:00Z');

test('guard v2 rows: one per ended week, platform, project and guard, effects counted from fire records; the current week is left out', () => {
  const rows = guard.collect({ bank, now: NOW }).sort((a, b) => a.platform + a.guard < b.platform + b.guard ? -1 : 1);
  assert.deepEqual(rows.map(r => [r.week, r.platform, r.guard, r.effects, r.kinds.fire]), [
    ['2026-W46', 'claude-code', 'gd', { block: 1, inject: 1 }, 2],
    ['2026-W46', 'claude-code', 'other', { block: 0, inject: 0 }, 0],
    ['2026-W46', 'opencode', 'gd', { block: 0, inject: 1 }, 1],
  ]);
});

test('guard-sessions rows: distinct session files over all guards, per week and platform', () => {
  assert.deepEqual(guardSessions.collect({ bank, now: NOW }).sort((a, b) => a.platform < b.platform ? -1 : 1), [
    { kind: 'guard-sessions', week: '2026-W46', platform: 'claude-code', sessions: 1 },
    { kind: 'guard-sessions', week: '2026-W46', platform: 'opencode', sessions: 1 },
  ]);
});
