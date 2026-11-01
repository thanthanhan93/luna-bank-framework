import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as logList from '../entity/log-list.mjs';
import * as log from '../entity/log.mjs';
import { eligible } from './log-sweep.mjs';

const H = 3600e3, NOW = Date.UTC(2026, 0, 2), T = Date.UTC(2026, 0, 1, 0, 10); // T = last record timestamp

test('log-list exports the sweep thresholds, log exports closedMs', () => {
  assert.equal(logList.TRANSCRIPT_FRESH, 60 * 60 * 1000);
  assert.equal(logList.CLOSED_TOLERANCE, 5000);
  assert.equal(log.closedMs('---\nclosed: 2026-01-01T00:10:00.000Z\n---\n'), T);
});

test('eligible: live window gates both clauses; closed compared with the last record timestamp, never mtime', () => {
  assert.equal(eligible(NOW - 10 * 60e3, T, null, NOW), false, 'live, no record');
  assert.equal(eligible(NOW - 10 * 60e3, T, { closedMs: T - H }, NOW), false, 'live, old record');
  assert.equal(eligible(NOW - 2 * H, T, null, NOW), true, 'idle, no record');
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T - H }, NOW), true, 'idle, closed before last record');
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T - 1000 }, NOW), false, 'inside tolerance');
  assert.equal(eligible(NOW - 2 * H, T, { closedMs: T }, NOW), false, 'closed at last record');
  assert.equal(eligible(T + 30 * 60e3, T, { closedMs: T }, T + 3 * H), false, 'mtime 30 min after T (timestamp-less trailing line)');
  assert.equal(eligible(NOW - 2 * H, 0, { closedMs: T }, NOW), false, 'no record timestamp');
});
