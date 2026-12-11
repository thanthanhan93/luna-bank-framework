import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signalDir } from '../../entity/guard-signal.mjs';
import { tmp } from '../../testkit.mjs';
import { hookLatencyLive } from './hook-latency-live.mjs';

const NOW = Date.parse('2026-12-07T12:00:00.000Z');

test('hookLatencyLive groups claude transcripts and opencode/agy signals by cli and event inside the window', () => {
  const bank = tmp();
  const root = tmp();
  const dir = signalDir(bank);
  mkdirSync(dir, { recursive: true });
  const rec = (/** @type {string} */ ts, /** @type {string} */ cli, /** @type {string} */ event, /** @type {number} */ ms) => JSON.stringify({ ts, guard: '-', kind: 'latency', cli, event, ms });
  writeFileSync(join(dir, '2026-12-07-agysid.jsonl'), [rec('2026-12-07T09:00:00.000Z', 'agy', 'PostToolUse', 15), rec('2026-12-07T09:00:01.000Z', 'opencode', 'PostToolUse', 40), rec('2026-12-07T09:00:02.000Z', 'opencode', 'PostToolUse', 60), rec('2026-12-01T09:00:00.000Z', 'opencode', 'PostToolUse', 9999)].join('\n') + '\n');
  mkdirSync(join(root, 'proj'), { recursive: true });
  const hook = (/** @type {string} */ timestamp, /** @type {string} */ command, /** @type {number} */ durationMs) => ({ type: 'attachment', timestamp, attachment: { type: 'hook_success', hookEvent: 'SessionStart', command, durationMs } });
  writeFileSync(join(root, 'proj', 'c1.jsonl'), [
    hook('2026-12-07T08:00:00.000Z', 'node bin/bank.mjs context', 100),
    hook('2026-12-07T08:00:01.000Z', 'node bin/bank.mjs context', 300),
    hook('2026-12-07T08:00:02.000Z', '/bin/sh other.sh', 7777),
    hook('2026-12-02T08:00:00.000Z', 'node bin/bank.mjs context', 5555),
  ].map(l => JSON.stringify({ sessionId: 'c1', cwd: '/x', ...l })).join('\n') + '\n');

  const today = hookLatencyLive({ bank, win: 'today', now: NOW, root });
  assert.deepEqual(today, { win: 'today', rows: [
    { cli: 'claude', event: 'SessionStart', p50: 200, p95: 300, n: 2 },
    { cli: 'opencode', event: 'PostToolUse', p50: 50, p95: 60, n: 2 },
    { cli: 'agy', event: 'PostToolUse', p50: 15, p95: 15, n: 1 },
  ] });
  const week = hookLatencyLive({ bank, win: '7d', now: NOW, root });
  assert.equal(week.rows.find(r => r.cli === 'opencode')?.n, 3);
  assert.equal(week.rows.find(r => r.cli === 'claude')?.n, 3);
});

test('hookLatencyLive today starts at local midnight, not a rolling 24h', () => {
  const bank = tmp();
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const at = (/** @type {number} */ h) => new Date(new Date(noon).setHours(h, 0, 0, 0)).toISOString();
  const yesterdayLate = new Date(noon.getTime() - 13 * 3_600_000).toISOString();
  const dir = signalDir(bank);
  mkdirSync(dir, { recursive: true });
  const rec = (/** @type {string} */ ts, /** @type {number} */ ms) => JSON.stringify({ ts, guard: '-', kind: 'latency', cli: 'opencode', event: 'PostToolUse', ms });
  writeFileSync(join(dir, 'sig.jsonl'), [rec(at(9), 10), rec(at(10), 30), rec(yesterdayLate, 5000)].join('\n') + '\n');
  const res = hookLatencyLive({ bank, win: 'today', now: noon.getTime(), root: tmp() });
  assert.deepEqual(res.rows, [{ cli: 'opencode', event: 'PostToolUse', p50: 20, p95: 30, n: 2 }]);
});

test('hookLatencyLive reuses a transcript\'s samples until the file changes', () => {
  const bank = tmp();
  const root = tmp();
  mkdirSync(join(root, 'proj'), { recursive: true });
  const file = join(root, 'proj', 'memo.jsonl');
  const line = (/** @type {number} */ ms) => JSON.stringify({ type: 'attachment', timestamp: '2026-12-07T08:00:00.000Z', attachment: { type: 'hook_success', hookEvent: 'Stop', command: 'node bin/bank.mjs context', durationMs: ms } }) + '\n';
  const stamp = new Date('2026-12-07T08:00:00Z');
  writeFileSync(file, line(100));
  utimesSync(file, stamp, stamp);
  const p50 = () => hookLatencyLive({ bank, win: 'today', now: NOW, root }).rows.find(r => r.event === 'Stop');

  assert.deepEqual(p50(), { cli: 'claude', event: 'Stop', p50: 100, p95: 100, n: 1 });
  writeFileSync(file, line(900));
  utimesSync(file, stamp, stamp);
  assert.equal(p50()?.p50, 100, 'same size and mtime is served from the cache');

  appendFileSync(file, line(300));
  assert.deepEqual(p50(), { cli: 'claude', event: 'Stop', p50: 600, p95: 900, n: 2 });
});
