import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toolEventHook } from './tool-event.mjs';
import { toolEventsStateDir } from '../../entity/cache.mjs';
import { readToolEvents } from '../../entity/tool-event.mjs';

const mkBank = () => {
  const bank = mkdtempSync(join(tmpdir(), 'bank-tef-'));
  mkdirSync(bank, { recursive: true });
  return bank;
};

test('toolEventHook: records claude, opencode, and agy tool events', () => {
  const bank = mkBank();
  try {
    const t1 = new Date('2026-12-07T10:00:00.000Z');
    const t2 = new Date('2026-12-07T10:01:00.000Z');
    const t3 = new Date('2026-12-07T10:02:00.000Z');
    toolEventHook(['--cli', 'claude'], JSON.stringify({
      hook_event_name: 'PostToolUse', session_id: 's1', cwd: '/tmp', tool_name: 'Read', tool_input: {}, tool_response: { filePath: '/tmp/a' },
    }), { bank, now: t1 });
    toolEventHook(['--cli', 'opencode'], JSON.stringify({
      hook_event_name: 'PostToolUse', session_id: 's2', cwd: '/tmp', tool_name: 'Bash', tool_input: { command: 'ls /nope' }, tool_response: { text: 'ls: /nope: No such file', exit: 1, status: 'completed', is_error: true },
    }), { bank, now: t2 });
    toolEventHook(['--cli', 'agy'], JSON.stringify({
      hook_event_name: 'PostToolUse', session_id: 's3', cwd: '/tmp', tool_name: 'Write', tool_input: {}, tool_response: { is_error: true, error: 'ENOENT: no such file' },
    }), { bank, now: t3 });

    const rows = readToolEvents(bank);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map(r => [r.cli, r.tool, r.ok, r.exit]), [
      ['claude', 'Read', true, 0],
      ['opencode', 'Bash', false, 1],
      ['agy', 'Write', false, null],
    ]);
    assert.equal(rows[1].error, 'ls: /nope: No such file');
    assert.equal(rows[2].error, 'ENOENT: no such file');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('toolEventHook --scan-transcript: appends new claude is_error tool_results and skips already-scanned ts', () => {
  const bank = mkBank();
  try {
    const transcript = join(bank, 'session.jsonl');
    writeFileSync(transcript, [
      JSON.stringify({ type: 'assistant', timestamp: '2026-12-07T10:00:00.000Z', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'false' } }] } }),
      JSON.stringify({ type: 'user', timestamp: '2026-12-07T10:00:05.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', is_error: true, content: 'Exit code 2\nbad' }] } }),
      JSON.stringify({ type: 'assistant', timestamp: '2026-12-07T10:01:00.000Z', message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Read', input: { file_path: '/x' } }] } }),
      JSON.stringify({ type: 'user', timestamp: '2026-12-07T10:01:05.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'tu2', is_error: false, content: 'ok' }] } }),
    ].join('\n') + '\n');

    const ev = JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's-claude', cwd: '/tmp', transcript_path: transcript });
    toolEventHook(['--cli', 'claude', '--scan-transcript'], ev, { bank });
    toolEventHook(['--cli', 'claude', '--scan-transcript'], ev, { bank });

    const rows = readToolEvents(bank);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cli, 'claude');
    assert.equal(rows[0].tool, 'Bash');
    assert.equal(rows[0].ok, false);
    assert.equal(rows[0].exit, 2);
    assert.equal(rows[0].error, 'Exit code 2');

    const subDir = join(bank, 'session', 'subagents');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(join(subDir, 'agent-1.jsonl'), [
      JSON.stringify({ type: 'assistant', timestamp: '2026-12-07T10:02:00.000Z', message: { content: [{ type: 'tool_use', id: 'tu-sub', name: 'Read', input: {} }] } }),
      JSON.stringify({ type: 'user', timestamp: '2026-12-07T10:02:05.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'tu-sub', is_error: true, content: 'subagent error' }] } }),
    ].join('\n') + '\n');
    toolEventHook(['--cli', 'claude', '--scan-transcript'], ev, { bank });
    assert.equal(readToolEvents(bank).length, 1, 'subagent errors are not attributed to parent session');

    const missingBank = join(bank, 'does-not-exist');
    toolEventHook(['--cli', 'claude', '--scan-transcript'], ev, { bank: missingBank });
    assert.equal(existsSync(toolEventsStateDir(missingBank)), false, 'state file is not written when appendToolEvent fails');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('bank tool-event CLI: exits 0 with empty stdout on malformed stdin', () => {
  const out = execFileSync('node', ['bin/bank.mjs', 'tool-event', '--cli', 'claude'], { input: 'not-json', encoding: 'utf8' });
  assert.equal(out, '');
});
