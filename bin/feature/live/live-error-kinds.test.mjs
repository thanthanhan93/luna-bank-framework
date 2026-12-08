import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signalDir } from '../../entity/guard-signal.mjs';
import { toolEventDir } from '../../entity/tool-event.mjs';
import { tmp } from '../../testkit.mjs';
import { liveErrorKinds } from './live-error-kinds.mjs';

const DAY_MS = 86400000;

function localNoonMs() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

test('liveErrorKinds returns zeros and empty recent lists on an empty bank', () => {
  const bank = tmp();
  const res = liveErrorKinds({ bank, win: 'today', now: localNoonMs() });
  assert.deepEqual(res, {
    win: 'today',
    tool: { total: 0, byCli: { claude: 0, opencode: 0, agy: 0 }, recent: [] },
    adapter: { total: 0, byCli: { claude: 0, opencode: 0, agy: 0 }, recent: [] },
  });
});

test('liveErrorKinds filters by window, excludes ok:true tool events, and counts per CLI', () => {
  const bank = tmp();
  const now = localNoonMs();
  const iso = (/** @type {number} */ offsetMs) => new Date(now + offsetMs).toISOString();

  const teDir = toolEventDir(bank, 'demo');
  mkdirSync(teDir, { recursive: true });
  writeFileSync(join(teDir, 'events.jsonl'), [
    JSON.stringify({ ts: iso(-3600000), sid: 's1', cli: 'claude', tool: 'Bash', ok: false, exit: 1, error: 'exit 1', project: 'demo' }),
    JSON.stringify({ ts: iso(-1800000), sid: 's2', cli: 'opencode', tool: 'Edit', ok: false, exit: 1, error: 'not found', project: 'demo' }),
    JSON.stringify({ ts: iso(-900000), sid: 's3', cli: 'claude', tool: 'Read', ok: true, exit: 0, project: 'demo' }),
    JSON.stringify({ ts: iso(-3 * DAY_MS), sid: 's4', cli: 'agy', tool: 'Write', ok: false, exit: 1, error: 'old tool err', project: 'demo' }),
    JSON.stringify({ ts: iso(-20 * DAY_MS), sid: 's5', cli: 'agy', tool: 'Write', ok: false, exit: 1, error: 'month tool err', project: 'demo' }),
  ].join('\n') + '\n');

  const sigDir = signalDir(bank, 'demo');
  mkdirSync(sigDir, { recursive: true });
  writeFileSync(join(sigDir, 'signals.jsonl'), [
    JSON.stringify({ ts: iso(-1200000), guard: '-', version: '1', kind: 'error', cli: 'opencode', event: 'PostToolUse', detail: 'hook fail' }),
    JSON.stringify({ ts: iso(-600000), guard: '-', version: '1', kind: 'error', cli: 'agy', event: 'SessionStart', detail: 'agy fail' }),
    JSON.stringify({ ts: iso(-300000), guard: 'g1', version: '1', kind: 'block', cli: 'claude', event: 'PreToolUse', detail: 'ignored' }),
    JSON.stringify({ ts: iso(-200000), guard: '-', version: '1', kind: 'latency', cli: 'opencode', event: 'PostToolUse', ms: 12 }),
    JSON.stringify({ ts: iso(-100000), guard: '-', version: '1', kind: 'error', cli: 'unknown', event: 'Stop', detail: 'unknown cli' }),
    JSON.stringify({ ts: iso(-3 * DAY_MS), guard: '-', version: '1', kind: 'error', cli: 'claude', event: 'Stop', detail: 'old adapter err' }),
    JSON.stringify({ ts: iso(-20 * DAY_MS), guard: '-', version: '1', kind: 'error', cli: 'claude', event: 'Stop', detail: 'month adapter err' }),
  ].join('\n') + '\n');

  const todayRes = liveErrorKinds({ bank, win: 'today', now });
  assert.equal(todayRes.win, 'today');
  assert.equal(todayRes.tool.total, 2);
  assert.deepEqual(todayRes.tool.byCli, { claude: 1, opencode: 1, agy: 0 });
  assert.deepEqual(todayRes.tool.recent, [
    { ts: iso(-1800000), cli: 'opencode', tool: 'Edit', error: 'not found' },
    { ts: iso(-3600000), cli: 'claude', tool: 'Bash', error: 'exit 1' },
  ]);
  assert.equal(todayRes.adapter.total, 2);
  assert.deepEqual(todayRes.adapter.byCli, { claude: 0, opencode: 1, agy: 1 });
  assert.deepEqual(todayRes.adapter.recent, [
    { ts: iso(-600000), cli: 'agy', event: 'SessionStart', detail: 'agy fail' },
    { ts: iso(-1200000), cli: 'opencode', event: 'PostToolUse', detail: 'hook fail' },
  ]);

  const weekRes = liveErrorKinds({ bank, win: '7d', now });
  assert.equal(weekRes.tool.total, 3);
  assert.equal(weekRes.tool.byCli.agy, 1);
  assert.equal(weekRes.adapter.total, 3);
  assert.equal(weekRes.adapter.byCli.claude, 1);

  const monthRes = liveErrorKinds({ bank, win: '1m', now });
  assert.equal(monthRes.tool.total, 4);
  assert.equal(monthRes.adapter.total, 4);
});
