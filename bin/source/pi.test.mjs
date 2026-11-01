import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, utimesSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkrepo } from '../testkit.mjs';
import { applies, read, list, idOf, SWEEP_EVENT } from './pi.mjs';

// Fixture lines built to pi-docs/session-format.md + message-types.md: line 1 a SessionHeader
// {"type":"session","version":3,"id",...,"cwd"}, then message entries {type:'message',id,parentId,timestamp(ISO),message:{role,content,...}};
// assistant content blocks: Text|Thinking|ToolCall {type:'toolCall',id,name,arguments}; toolResult {toolCallId,toolName,content,isError}.
const CWD = '/proj';
const header = { type: 'session', version: 3, id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', timestamp: '2024-12-03T14:00:00.000Z', cwd: CWD };
const msg = (id, parentId, ts, message) => ({ type: 'message', id, parentId, timestamp: ts, message });
const userMsg = msg('a1b2c3d4', null, '2024-12-03T14:00:01.000Z', { role: 'user', content: 'fix the bug', timestamp: 1733234401000 });
const asstMsg = (id, parentId, ts, content) => msg(id, parentId, ts, { role: 'assistant', content, api: 'anthropic-messages', provider: 'anthropic', model: 'claude-sonnet-4-5', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'toolUse', timestamp: 1733234402000 });
const bashMsg = asstMsg('b2c3d4e5', 'a1b2c3d4', '2024-12-03T14:00:02.000Z', [{ type: 'text', text: 'Running tests' }, { type: 'toolCall', id: 'c1', name: 'bash', arguments: { command: 'make test' } }]);
const errResult = msg('c3d4e5f6', 'b2c3d4e5', '2024-12-03T14:00:03.000Z', { role: 'toolResult', toolCallId: 'c1', toolName: 'bash', content: [{ type: 'text', text: '1 failed' }], isError: true, timestamp: 1733234403000 });
const writeMsg = asstMsg('d4e5f6a7', 'c3d4e5f6', '2024-12-03T14:00:04.000Z', [{ type: 'toolCall', id: 'c2', name: 'write', arguments: { path: 'notes/log.md', content: 'x' } }]);

test('pi source: applies pi events only', () => {
  assert.equal(applies({ hook_event_name: 'pi SessionEnd' }, 'x'), true);
  assert.equal(applies({ hook_event_name: 'pi compaction' }, 'x'), true);
  // claude-shaped input (transcript_path, no pi hook_event_name) must not match: pi is checked before the claude source
  assert.equal(applies({ transcript_path: '/t', session_id: 'u' }, 'u'), false);
  assert.equal(applies({ hook_event_name: 'opencode turn' }, 'ses_x'), false);
  assert.equal(applies({}, 'x'), false);
});

test('pi source: read maps user, assistant, bash, write, tool errors to normalized records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-stub-'));
  const fix = join(dir, 'session.jsonl');
  writeFileSync(fix, [header, userMsg, bashMsg, errResult, writeMsg].map(l => JSON.stringify(l)).join('\n') + '\n');
  const r = read({ hook_event_name: 'pi SessionEnd', transcript_path: fix }, 'sess-abcd1234');
  // (a) record types and 1-based JSONL line numbers
  assert.deepEqual(r.records.map(o => [o.type, o._l]), [['user', 2], ['assistant', 3], ['assistant', 4], ['assistant', 5]]);
  // (b) user text (string content kept), entry ISO timestamp
  assert.deepEqual(r.records[0].message, { content: 'fix the bug' });
  assert.equal(r.records[0].timestamp, '2024-12-03T14:00:01.000Z');
  // (c) assistant text + toolCall bash -> tool_use named Bash
  assert.deepEqual(r.records[1].message.content, [
    { type: 'text', text: 'Running tests' },
    { type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'make test' } },
  ]);
  // (d) toolResult with isError -> tool_result
  assert.deepEqual(r.records[2].message.content, [{ type: 'tool_result', tool_use_id: 'c1', is_error: true, content: '1 failed' }]);
  // (e) write toolCall with a relative path resolved against the session header cwd
  assert.deepEqual(r.records[3].message.content, [{ type: 'tool_use', id: 'c2', name: 'Write', input: { file_path: '/proj/notes/log.md', content: 'x' } }]);
  // fields exact
  assert.equal(r.id8, 'abcd1234');
  assert.equal(r.pointer, fix);
  assert.equal(r.signalEveryRun, false);
});

test('pi source: malformed lines skipped, unreadable file gives null records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-stub-'));
  const fix = join(dir, 'session.jsonl');
  writeFileSync(fix, [header, userMsg, 'not json', writeMsg].map(l => JSON.stringify(l)).join('\n') + '\n');
  const r = read({ hook_event_name: 'pi SessionEnd', transcript_path: fix }, 'sess-abcd1234');
  assert.deepEqual(r.records.map(o => o._l), [2, 4]); // garbage line skipped, line numbers stay 1-based real
  // (b) unreadable file: records null (pointer-only stub fallback)
  const r2 = read({ hook_event_name: 'pi SessionEnd', transcript_path: '/no/such/file' }, 'x');
  assert.equal(r2.records, null);
  assert.equal(r2.signalEveryRun, false);
});

test('logStub via CLI: pi SessionEnd sets closed, pi compaction does not', () => {
  const bank = tmp(), repo = mkrepo('p_pi_end'), dir = join(bank, 'work/p_pi_end/log');
  const fix = join(tmp(), 'pi-session-end.jsonl');
  writeFileSync(fix, [header, userMsg].map(l => JSON.stringify(l)).join('\n') + '\n');
  const runStub = event => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: tmp(), input: JSON.stringify({ session_id: 'piab12cd34', cwd: repo, hook_event_name: event, transcript_path: fix }), encoding: 'utf8' });
  // poll briefly for the stub file (CLI writes it before exit)
  const stubFile = () => {
    for (let i = 0; i < 20; i++) {
      const f = readdirSync(dir).find(x => x.includes('ab12cd34'));
      if (f) return join(dir, f);
    }
    assert.fail('stub file not found');
  };

  // pi SessionEnd: stub gets closed: frontmatter
  assert.equal(runStub('pi SessionEnd').status, 0);
  assert.match(readFileSync(stubFile(), 'utf8'), /^---\nclosed: \d{4}-\d\d-\d\dT/m);

  // pi compaction: fresh stub, no closed: line (matches Claude PreCompact)
  rmSync(stubFile());
  assert.equal(runStub('pi compaction').status, 0);
  assert.doesNotMatch(readFileSync(stubFile(), 'utf8'), /^closed:/m);
});

test('pi source: read maps to Read with absolute file_path; other tools keep raw arguments', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-stub-'));
  const fix = join(dir, 'session.jsonl');
  const tc = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
  const m = asstMsg('e5f6a7b8', null, '2024-12-03T14:00:05.000Z', [tc('r1', 'read', { path: 'src/a.ts' }), tc('r2', 'read', { filePath: '/abs/b.ts' }), tc('g1', 'grep', { pattern: 'x' })]);
  writeFileSync(fix, [header, m].map(l => JSON.stringify(l)).join('\n') + '\n');
  const c = read({ hook_event_name: 'pi SessionEnd', transcript_path: fix }, 'sess-abcd1234').records[0].message.content;
  assert.deepEqual(c[0], { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: '/proj/src/a.ts' } });
  assert.deepEqual(c[1], { type: 'tool_use', id: 'r2', name: 'Read', input: { file_path: '/abs/b.ts' } });
  assert.deepEqual(c[2].input, { pattern: 'x' });
  rmSync(dir, { recursive: true, force: true });
});

test('pi source: list() reads header id and cwd, skips non-session files', () => {
  const root = tmp(), put = (rel, body, ageMs) => {
    const f = join(root, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body);
    const t = (Date.now() - ageMs) / 1000; utimesSync(f, t, t); return [f, statSync(f).mtimeMs];
  };
  const jl = (...o) => o.map(x => JSON.stringify(x)).join('\n') + '\n';
  const hdr = { type: 'session', version: 3, id: '01a18efa-45b5-749c-9b96-608ca5952bc2', timestamp: '2026-01-01T00:00:00.000Z', cwd: '/proj' };
  const [p, m] = put('--enc--/2026-01-01T00-00-00-000Z_01a1.jsonl', jl(hdr, userMsg, { type: 'message', id: 'z', timestamp: '2026-01-01T00:10:00.000Z', message: { role: 'user', content: 'x' } }, { type: 'custom' }), 3 * 3600e3);
  put('--enc--/garbage.jsonl', 'not json\n', 3600e3);
  put('--enc--/old.jsonl', jl(hdr), 30 * 864e5);
  assert.deepEqual(list(Date.now() - 864e5, root), [{ session_id: hdr.id, transcript_path: p, cwd: '/proj', mtimeMs: m, lastRecordTs: Date.parse('2026-01-01T00:10:00.000Z') }]);
  assert.deepEqual(list(0, '/nonexistent'), []);
  assert.equal(idOf('01a18efa-45b5-749c-9b96-608ca5952bc2'), 'a5952bc2');
  assert.equal(SWEEP_EVENT, 'pi sweep');
});
