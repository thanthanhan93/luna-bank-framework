import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { signalDir } from '../../entity/guard-signal.mjs';
import { tmp } from '../../testkit.mjs';
import { scanTelemetry } from './audit-session-telemetry.mjs';
import sessionIdleCollector from './collect/session-idle.mjs';
import compactionsCollector from './collect/compactions.mjs';
import hookLatencyCollector from './collect/hook-latency.mjs';
import hookLatencyByEvent from './measure/hook-latency-by-event.mjs';
import { runMeasure, runCoarserGrains } from './measure-run.mjs';
import { KIND_TABLE } from '../../entity/audit-kinds.mjs';

const NOW = Date.parse('2026-12-07T12:00:00.000Z');

/** @param {string} root @param {string} projDir @param {string} sid @param {Array<Record<string, unknown>>} lines */
function writeClaudeTranscript(root, projDir, sid, lines) {
  const dir = join(root, 'proj');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${sid}.jsonl`);
  writeFileSync(file, lines.map(l => JSON.stringify({ cwd: projDir, sessionId: sid, ...l })).join('\n') + '\n');
  return file;
}

test('scanTelemetry extracts session-idle, compactions, hook-latency for ended weeks and skips current week', () => {
  const root = tmp();
  const bank = tmp();
  const projDir = join(tmp(), 'repo');
  const ocDb = join(tmp(), 'opencode.db');
  const catalogPath = join(tmp(), 'model-catalog.json');
  writeFileSync(catalogPath, JSON.stringify({
    prices: {
      'opencode:claude-sonnet-4': { input: 3, output: 15, cached: 0.3, cache_creation: 3.75 },
    },
  }));

  writeClaudeTranscript(root, projDir, 'sid-ended', [
    { type: 'attachment', timestamp: '2026-12-03T10:00:00.000Z', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: 'node bin/bank.mjs context protocol', durationMs: 1200 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:01.000Z', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: '/bin/sh ~/.orca/agent-hooks/claude-hook.sh', durationMs: 50 } },
    { type: 'assistant', timestamp: '2026-12-03T10:00:05.000Z', message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 2000 } } },
    { type: 'assistant', timestamp: '2026-12-03T10:01:05.000Z', message: { id: 'm2', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 2100, cache_creation_input_tokens: 500 } } },
    { type: 'assistant', timestamp: '2026-12-03T10:11:05.000Z', message: { id: 'm3', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 25000 } } },
    { type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-03T10:12:00.000Z', compactMetadata: { trigger: 'manual', preTokens: 180000, postTokens: 25000 } },
  ]);

  writeClaudeTranscript(root, projDir, 'sid-current', [
    { type: 'assistant', timestamp: '2026-12-07T10:00:00.000Z', message: { id: 'mc1', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000 } } },
  ]);

  const db = new DatabaseSync(ocDb);
  db.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, agent TEXT, time_created INTEGER, time_updated INTEGER); CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, data TEXT);');
  const endedMs = Date.parse('2026-12-03T11:00:00.000Z');
  db.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?)').run('oc-1', null, projDir, 'lead', endedMs - 1000, endedMs);
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m-u1', 'oc-1', 'user', 1, endedMs, '{}');
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m-c1', 'oc-1', 'compaction', 2, endedMs + 100, JSON.stringify({ status: 'completed', reason: 'manual' }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m-c2', 'oc-1', 'compaction', 3, endedMs + 200, JSON.stringify({ status: 'failed', reason: 'error' }));
  db.close();

  const res = scanTelemetry({ bank, now: NOW, root, opencodeDb: ocDb, modelCatalog: catalogPath });

  assert.equal(res.idleRows.length, 1);
  assert.equal(res.idleRows[0].week, '2026-W49');
  assert.equal(res.idleRows[0].turns, 3);
  assert.equal(res.idleRows[0].idleGaps, 1);
  assert.equal(res.idleRows[0].idleMs, 10 * 60_000);
  assert.equal(res.idleRows[0].rewriteTokens, 25000);
  assert.equal(res.idleRows[0].totalCacheWrite, 27500);
  assert.equal(res.idleRows[0].rewriteUsd, (25000 * 3.75) / 1e6);

  assert.equal(res.compactionRows.length, 2);
  const claudeComp = res.compactionRows.find(r => r.platform === 'claude-code');
  const ocComp = res.compactionRows.find(r => r.platform === 'opencode');
  assert.ok(claudeComp);
  assert.ok(ocComp);
  assert.equal(claudeComp.count, 1);
  assert.equal(ocComp.count, 1);
  assert.equal(ocComp.agent, 'lead');

  assert.equal(res.hookRows.length, 1);
  assert.equal(res.hookRows[0].hookEvent, 'SessionStart');
  assert.deepEqual(res.hookRows[0].durations, [1200]);

  assert.equal(sessionIdleCollector.kind, 'session-idle');
  assert.equal(compactionsCollector.kind, 'compactions');
  assert.equal(hookLatencyCollector.kind, 'hook-latency');
});

test('scanTelemetry computes idle gaps per transcript file rather than combining distinct files with the same agentType', () => {
  const root = tmp();
  const bank = tmp();
  const projDir = join(tmp(), 'repo');
  const ocDb = join(tmp(), 'missing.db');
  const catalogPath = join(tmp(), 'missing-catalog.json');

  writeClaudeTranscript(root, projDir, 'sid-multi', [
    { type: 'assistant', timestamp: '2026-12-03T10:00:00.000Z', message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 100 } } },
  ]);
  const subDir = join(root, 'proj', 'sid-multi', 'subagents');
  mkdirSync(subDir, { recursive: true });
  for (const [id, t1, t2] of [
    ['a1', '2026-12-03T10:01:00.000Z', '2026-12-03T10:02:00.000Z'],
    ['a2', '2026-12-03T10:30:00.000Z', '2026-12-03T10:31:00.000Z'],
  ]) {
    writeFileSync(join(subDir, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'luna-bank:implementer', model: 'claude-sonnet-4' }));
    writeFileSync(join(subDir, `agent-${id}.jsonl`), [
      { cwd: projDir, sessionId: 'sid-multi', type: 'assistant', timestamp: t1, message: { id: `${id}-1`, model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 5000 } } },
      { cwd: projDir, sessionId: 'sid-multi', type: 'assistant', timestamp: t2, message: { id: `${id}-2`, model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 5000, cache_creation_input_tokens: 500 } } },
    ].map(l => JSON.stringify(l)).join('\n') + '\n');
  }

  const res = scanTelemetry({ bank, now: NOW, root, opencodeDb: ocDb, modelCatalog: catalogPath });
  const impl = res.idleRows.find(r => r.agent === 'luna-bank:implementer');
  assert.ok(impl);
  assert.equal(impl.turns, 4);
  assert.equal(impl.idleGaps, 0);
  assert.equal(impl.idleMs, 0);
  assert.equal(impl.rewriteTokens, 0);
  assert.equal(impl.rewriteUsd, 0);
});

test('scanTelemetry builds hook-latency rows from opencode and agy latency signals for ended weeks only', () => {
  const bank = tmp();
  const dir = signalDir(bank);
  mkdirSync(dir, { recursive: true });
  const rec = (/** @type {string} */ ts, /** @type {string} */ cli, /** @type {string} */ event, /** @type {number} */ ms) => JSON.stringify({ ts, guard: '-', kind: 'latency', cli, event, ms });
  writeFileSync(join(dir, '2026-12-03-ses_abc.jsonl'), [rec('2026-12-03T10:00:00.000Z', 'opencode', 'PostToolUse', 40), rec('2026-12-03T10:00:01.000Z', 'opencode', 'PostToolUse', 60), rec('2026-12-03T10:00:02.000Z', 'opencode', 'SessionStart', 900)].join('\n') + '\n');
  writeFileSync(join(dir, '2026-12-03-agysid.jsonl'), rec('2026-12-03T11:00:00.000Z', 'agy', 'PostToolUse', 15) + '\n');
  writeFileSync(join(dir, '2026-12-07-ses_now.jsonl'), rec('2026-12-07T10:00:00.000Z', 'opencode', 'PostToolUse', 5) + '\n');
  const res = scanTelemetry({ bank, now: NOW, root: tmp(), opencodeDb: join(tmp(), 'none.db'), modelCatalog: '' });
  const view = res.hookRows.map(r => ({ platform: r.platform, session: r.session, hookEvent: r.hookEvent, week: r.week, durations: r.durations }));
  assert.deepEqual(view.sort((a, b) => (a.session + a.hookEvent).localeCompare(b.session + b.hookEvent)), [
    { platform: 'agy', session: 'agysid', hookEvent: 'PostToolUse', week: '2026-W49', durations: [15] },
    { platform: 'opencode', session: 'ses_abc', hookEvent: 'PostToolUse', week: '2026-W49', durations: [40, 60] },
    { platform: 'opencode', session: 'ses_abc', hookEvent: 'SessionStart', week: '2026-W49', durations: [900] },
  ]);
});

/** @param {string} root @param {string} sid */
function writeSkipFixture(root, sid) {
  const projDir = join(tmp(), 'repo');
  writeClaudeTranscript(root, projDir, sid, [
    { type: 'attachment', timestamp: '2026-12-03T10:00:00.000Z', attachment: { type: 'hook_success', hookEvent: 'SessionStart', command: 'node bin/bank.mjs context protocol', durationMs: 900 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:01.000Z', attachment: { type: 'hook_success', hookEvent: 'Stop', command: 'node bin/bank.mjs stop', durationMs: 300 } },
    { type: 'assistant', timestamp: '2026-12-03T10:00:05.000Z', message: { id: `${sid}-m1`, model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 100 } } },
    { type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-03T10:01:00.000Z' },
  ]);
  const subDir = join(root, 'proj', sid, 'subagents');
  mkdirSync(subDir, { recursive: true });
  writeFileSync(join(subDir, 'agent-x1.meta.json'), JSON.stringify({ agentType: 'Explore', model: 'claude-sonnet-4' }));
  writeFileSync(join(subDir, 'agent-x1.jsonl'), JSON.stringify({ cwd: projDir, sessionId: sid, type: 'assistant', timestamp: '2026-12-03T10:02:00.000Z', message: { id: `${sid}-x1`, model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 50 } } }) + '\n');
}

const sessionsOf = (/** @type {Array<Record<string, any>>} */ rows) => [...new Set(rows.map(r => r.session))].sort();

test('scanTelemetry does not scan a claude-code session the skipSession predicate names', () => {
  const root = tmp();
  writeSkipFixture(root, 'sid-recorded');
  writeSkipFixture(root, 'sid-new');
  const res = scanTelemetry({ bank: tmp(), now: NOW, root, opencodeDb: join(tmp(), 'none.db'), modelCatalog: '', skipSession: sid => sid === 'sid-recorded' });
  assert.deepEqual(sessionsOf(res.idleRows), ['sid-new']);
  assert.deepEqual(sessionsOf(res.compactionRows), ['sid-new']);
  assert.deepEqual(sessionsOf(res.hookRows), ['sid-new']);
});

test('telemetry collectors skip claude-code sessions their kind already has in history, even for unwritten agents or hook events', async () => {
  const cfgDir = tmp();
  writeSkipFixture(join(cfgDir, 'projects'), 'sid-recorded');
  writeSkipFixture(join(cfgDir, 'projects'), 'sid-new');
  const prevCfg = process.env.CLAUDE_CONFIG_DIR, prevDb = process.env.BANK_OPENCODE_DB;
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  process.env.BANK_OPENCODE_DB = join(tmp(), 'none.db');
  try {
    const base = { platform: 'claude-code', session: 'sid-recorded', week: '2026-W49' };
    const ctx = (/** @type {Record<string, unknown>} */ row) => ({ bank: tmp(), now: NOW, history: [{ ...base, ...row }] });
    const idle = await sessionIdleCollector.collect(ctx({ kind: 'session-idle', agent: 'main' }));
    const comp = await compactionsCollector.collect(ctx({ kind: 'compactions', agent: 'main' }));
    const hook = await hookLatencyCollector.collect(ctx({ kind: 'hook-latency', hookEvent: 'SessionStart' }));
    assert.deepEqual(sessionsOf(idle), ['sid-new']);
    assert.deepEqual(sessionsOf(comp), ['sid-new']);
    assert.deepEqual(sessionsOf(hook), ['sid-new']);
    const other = await sessionIdleCollector.collect(ctx({ kind: 'compactions', agent: 'main' }));
    assert.deepEqual(sessionsOf(other), ['sid-new', 'sid-recorded']);
  } finally {
    if (prevCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prevCfg;
    if (prevDb === undefined) delete process.env.BANK_OPENCODE_DB; else process.env.BANK_OPENCODE_DB = prevDb;
  }
});

test('hook-latency-by-event reports timed-out and failed bank hooks per event next to a percentile of completed hooks only', () => {
  const root = tmp();
  const bank = tmp();
  const projDir = join(tmp(), 'repo');
  const bankCmd = 'node "${BANK_FRAMEWORK}/bin/bank.mjs" guard run before-tool --cli claude';
  writeClaudeTranscript(root, projDir, 'sid-timeouts', [
    { type: 'attachment', timestamp: '2026-12-03T10:00:00.000Z', attachment: { type: 'hook_success', hookEvent: 'PreToolUse', command: bankCmd, durationMs: 100 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:01.000Z', attachment: { type: 'hook_success', hookEvent: 'PreToolUse', command: bankCmd, durationMs: 300 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:02.000Z', attachment: { type: 'hook_cancelled', hookEvent: 'PreToolUse', command: bankCmd, durationMs: 5033, timedOut: true, timeoutMs: 5000 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:03.000Z', attachment: { type: 'hook_non_blocking_error', hookEvent: 'PreToolUse', command: bankCmd, durationMs: 40, exitCode: 1 } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:04.000Z', attachment: { type: 'hook_cancelled', hookEvent: 'UserPromptSubmit', command: 'node "${BANK_FRAMEWORK}/bin/bank.mjs" question-chat', durationMs: 5010, timedOut: true } },
    { type: 'attachment', timestamp: '2026-12-03T10:00:05.000Z', attachment: { type: 'hook_cancelled', hookEvent: 'PreToolUse', command: '/bin/sh other-hook.sh', durationMs: 9000, timedOut: true } },
    { type: 'assistant', timestamp: '2026-12-03T10:00:06.000Z', message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 1, output_tokens: 1 } } },
  ]);

  const { hookRows } = scanTelemetry({ bank, now: NOW, root, opencodeDb: join(tmp(), 'none.db'), modelCatalog: join(tmp(), 'none.json') });
  const rows = hookRows.map(r => ({ v: KIND_TABLE['hook-latency'].v, at: '2026-12-03T00:00:00Z', ...r }));
  const byId = Object.fromEntries(runMeasure(hookLatencyByEvent, { 'hook-latency': rows }, { now: NOW }).map(r => [r.id, r]));

  assert.equal(byId['hook-latency-by-event.claude.PreToolUse.p95'].value, 300);
  assert.equal(byId['hook-latency-by-event.claude.PreToolUse.p95'].n, 2);
  assert.equal(byId['hook-latency-by-event.claude.PreToolUse.failed'].value, 2);
  assert.equal(byId['hook-latency-by-event.claude.UserPromptSubmit.failed'].value, 1);
  assert.equal(byId['hook-latency-by-event.claude.UserPromptSubmit.p95'], undefined);
});

/** @param {string} week @param {number[]} durations */
const claudeStartRow = (week, durations) => ({ v: KIND_TABLE['hook-latency'].v, kind: 'hook-latency', week, at: '2026-12-03T00:00:00Z', platform: 'claude-code', session: `s-${week}`, hookEvent: 'SessionStart', durations, failed: 0 });

/** @param {ReturnType<typeof runCoarserGrains>} results @param {string} period @param {string} stat */
const resultOf = (results, period, stat) => results.find(r => r.id === `hook-latency-by-event.claude.SessionStart.${stat}` && r.period === period);

test('hook-latency-by-event computes a month of three weeks from the pooled durations, not from the weekly percentiles', () => {
  const rows = [
    claudeStartRow('2026-W45', [100, 200, 300]),
    claudeStartRow('2026-W46', [1000, 1100, 1200]),
    claudeStartRow('2026-W47', [10, 20, 5000]),
  ];
  const results = runCoarserGrains(hookLatencyByEvent, { 'hook-latency': rows }, { now: NOW });
  const p50 = resultOf(results, '2026-11', 'p50');
  const p95 = resultOf(results, '2026-11', 'p95');
  assert.equal(p50?.value, 300);
  assert.equal(p95?.value, 5000);
  assert.equal(p50?.n, 9);
  assert.equal(p50?.coarser, true);
  assert.notEqual(p50?.value, (200 + 1100 + 20) / 3);
  assert.notEqual(p95?.value, (300 + 1200 + 5000) / 3);
});

test('hook-latency-by-event month results do not pool weeks across a calendar-month boundary', () => {
  const rows = [
    claudeStartRow('2026-W48', [100, 200]),
    claudeStartRow('2026-W49', [4000, 6000]),
  ];
  const results = runCoarserGrains(hookLatencyByEvent, { 'hook-latency': rows }, { now: NOW });
  assert.equal(resultOf(results, '2026-11', 'p50')?.value, 150);
  assert.equal(resultOf(results, '2026-11', 'p50')?.n, 2);
  assert.equal(resultOf(results, '2026-12', 'p50')?.value, 5000);
  assert.equal(resultOf(results, '2026-12', 'p50')?.n, 2);
});
