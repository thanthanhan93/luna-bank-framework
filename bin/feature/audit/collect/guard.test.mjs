import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendSignal } from '../../../entity/guard-signal.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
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
put({ guard: 'gd', kind: 'fire', effect: 'block', cli: 'claude' }, 'abcdef12', '2026-11-10T10:00:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'inject', cli: 'claude' }, 'abcdef12', '2026-11-10T10:01:00Z');
put({ guard: 'other', kind: 'run', cli: 'claude' }, 'abcdef12', '2026-11-10T10:02:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'inject', cli: 'opencode' }, 'ses_abcdef', '2026-11-11T10:00:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'block', cli: 'claude' }, 'abcdef12', '2026-11-11T08:00:00Z');
put({ guard: 'gd', kind: 'fire', effect: 'block', cli: 'claude' }, 'abcdef12', '2026-11-16T09:00:00Z');
// An agy session id does not start with `ses`: its platform comes from the record's `cli`, not the file name.
put({ guard: 'gd', kind: 'fire', effect: 'block', cli: 'agy' }, '7f3c9a21', '2026-11-11T09:00:00Z');
// A record without `cli` predates the field (writers pass it since 2026-12-07): its platform is unknown, so neither collector counts it.
put({ guard: 'gd', kind: 'fire', effect: 'block' }, '0badc0de', '2026-11-11T09:30:00Z');

test('guard v4 rows: one per day of an ended week, platform (from the record cli), project and guard, effects counted from fire records; the current week and cli-less records are left out', () => {
  const rows = guard.collect({ bank, now: NOW }).sort((a, b) => a.day + a.platform + a.guard < b.day + b.platform + b.guard ? -1 : 1);
  assert.deepEqual(rows.map(r => [r.week, r.day, r.platform, r.guard, r.effects, r.kinds.fire]), [
    ['2026-W46', '2026-11-10', 'claude-code', 'gd', { block: 1, inject: 1 }, 2],
    ['2026-W46', '2026-11-10', 'claude-code', 'other', { block: 0, inject: 0 }, 0],
    ['2026-W46', '2026-11-11', 'agy', 'gd', { block: 1, inject: 0 }, 1],
    ['2026-W46', '2026-11-11', 'claude-code', 'gd', { block: 1, inject: 0 }, 1],
    ['2026-W46', '2026-11-11', 'opencode', 'gd', { block: 0, inject: 1 }, 1],
  ]);
  assert.ok(rows.every(r => !('results' in r)), 'no writer records a guard result, so rows carry no results column');
  assert.deepEqual(rows.flatMap(({ kind, week, ...fields }) => checkRow(kind, fields)), [], 'rows match the current guard kind schema');
});

test('guard-sessions rows: distinct session files over all guards, per day and platform from the record cli', () => {
  assert.deepEqual(guardSessions.collect({ bank, now: NOW }).sort((a, b) => a.day + a.platform < b.day + b.platform ? -1 : 1), [
    { kind: 'guard-sessions', week: '2026-W46', day: '2026-11-10', platform: 'claude-code', sessions: 1 },
    { kind: 'guard-sessions', week: '2026-W46', day: '2026-11-11', platform: 'agy', sessions: 1 },
    { kind: 'guard-sessions', week: '2026-W46', day: '2026-11-11', platform: 'claude-code', sessions: 1 },
    { kind: 'guard-sessions', week: '2026-W46', day: '2026-11-11', platform: 'opencode', sessions: 1 },
  ]);
});
