import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOPICS, LIVE_WINDOWS, AUDIT_PERIODS,
  createShellState, parseDashHash, formatDashHash,
  registerScreen, getScreen,
} from './dashboard-shell.mjs';

test('topics, windows, and periods match dashboard-standards order', () => {
  assert.deepEqual(TOPICS.map(([k]) => k), [
    'overview', 'tasks', 'workers', 'cost', 'rules', 'reliability', 'bank', 'curate',
  ]);
  assert.deepEqual(LIVE_WINDOWS.map(([k]) => k), ['today', '7d', '2w', '1m']);
  assert.deepEqual(AUDIT_PERIODS.map(([k]) => k), ['day', 'week', 'month']);
});

test('parseDashHash preserves topic across Live and Audit lenses and rejects non-dash hashes', () => {
  assert.deepEqual(parseDashHash(''), { isDash: true, lens: 'live', topic: 'overview' });
  assert.deepEqual(parseDashHash('dash', 'rules'), { isDash: true, lens: 'live', topic: 'rules' });
  assert.deepEqual(parseDashHash('live/tasks'), { isDash: true, lens: 'live', topic: 'tasks' });
  assert.deepEqual(parseDashHash('audit/tasks'), { isDash: true, lens: 'audit', topic: 'tasks' });
  assert.deepEqual(parseDashHash('audit', 'workers'), { isDash: true, lens: 'audit', topic: 'workers' });
  assert.deepEqual(parseDashHash('live/unknown'), { isDash: true, lens: 'live', topic: 'overview' });
  assert.equal(parseDashHash('kanban').isDash, false);
  assert.equal(parseDashHash('work/p/log/a.md').isDash, false);
  assert.equal(formatDashHash('audit', 'cost'), 'audit/cost');
});

test('screen registry stores and retrieves extensible lens+topic renderers', () => {
  const s = createShellState();
  assert.equal(s.lens, 'live');
  assert.equal(s.topic, 'overview');
  const fn = () => ({ say: 'ok', html: '<div>custom</div>' });
  registerScreen('audit', 'cost', fn);
  assert.equal(getScreen('audit', 'cost'), fn);
  assert.equal(getScreen('live', 'cost'), null);
});
