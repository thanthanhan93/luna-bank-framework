import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, mkrepo, put, spawnBank } from '../testkit.mjs';

const itemMd = [
  '---',
  'created: 2026-12-01',
  'key: DM-1',
  'kind: feat',
  'status: running',
  '---',
  '# First Item',
  'Intent: test',
  '## Comments',
  '- 2026-12-01 09:00 dispatcher: started',
  '',
].join('\n');

test('questions-hook: dispatcher handle matches -> writes from last_assistant_message', () => {
  const b = mkbank();
  const repo = mkrepo('demo');
  put(b, 'work/demo/backlog/first-item.md', itemMd);
  put(b, '.cache/roles/demo/dispatcher', 'term-disp-1\n');

  const payload = JSON.stringify({
    hook_event_name: 'Stop',
    session_id: 'sess-1',
    cwd: repo,
    last_assistant_message: 'Cần anh quyết:\n1. [DM-1] Chọn phương án nào?\n   Đề xuất: Chọn A',
  });

  const r = spawnBank(['questions-hook'], {
    env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term-disp-1' },
    cwd: repo,
    input: payload,
  });
  assert.equal(r.status, 0);
  const updated = readFileSync(join(b, 'work/demo/backlog/first-item.md'), 'utf8');
  assert.match(updated, /## Questions\n- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \| Chọn phương án nào\? \| Đề xuất: Chọn A/);
});

test('questions-hook: non-dispatcher, missing role file, or empty handle -> no write, exit 0', () => {
  const b = mkbank();
  const repo = mkrepo('demo');
  put(b, 'work/demo/backlog/first-item.md', itemMd);
  put(b, '.cache/roles/demo/dispatcher', 'term-disp-1\n');

  const payload = JSON.stringify({
    hook_event_name: 'Stop',
    session_id: 'sess-2',
    cwd: repo,
    last_assistant_message: 'Cần anh quyết:\n1. [DM-1] Không được ghi?\n   Đề xuất: Không',
  });

  for (const handle of ['term-other', '']) {
    const r = spawnBank(['questions-hook'], {
      env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: handle },
      cwd: repo,
      input: payload,
    });
    assert.equal(r.status, 0);
  }
  assert.doesNotMatch(readFileSync(join(b, 'work/demo/backlog/first-item.md'), 'utf8'), /## Questions/);
});

test('questions-hook: transcript_path fallback reads tail assistant text blocks', () => {
  const b = mkbank();
  const repo = mkrepo('demo');
  put(b, 'work/demo/backlog/first-item.md', itemMd);
  put(b, '.cache/roles/demo/dispatcher', 'term-disp-1\n');

  const transcript = join(tmp(), 'transcript.jsonl');
  writeFileSync(transcript, [
    JSON.stringify({ type: 'user', message: { content: 'hi' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Cần anh quyết:\n1. Câu hỏi từ transcript?\n   Đề xuất: Có' }] } }),
  ].join('\n') + '\n');

  const payload = JSON.stringify({
    hook_event_name: 'Stop',
    session_id: 'sess-3',
    cwd: repo,
    transcript_path: transcript,
  });

  const r = spawnBank(['questions-hook'], {
    env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term-disp-1' },
    cwd: repo,
    input: payload,
  });
  assert.equal(r.status, 0);
  const qFile = join(b, 'work/demo/questions.md');
  assert.equal(existsSync(qFile), true);
  assert.match(readFileSync(qFile, 'utf8'), /Câu hỏi từ transcript\? \| Đề xuất: Có/);
});

test('questions-hook: garbage stdin exits 0 with no write', () => {
  const b = mkbank();
  const repo = mkrepo('demo');
  put(b, '.cache/roles/demo/dispatcher', 'term-disp-1\n');
  const r = spawnBank(['questions-hook'], {
    env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term-disp-1' },
    cwd: repo,
    input: '{not valid json',
  });
  assert.equal(r.status, 0);
  assert.equal(existsSync(join(b, 'work/demo/questions.md')), false);
});

test('questions-hook: opencode fallback reads assistant content text blocks from export', () => {
  const b = mkbank();
  const repo = mkrepo('demo');
  put(b, 'work/demo/backlog/first-item.md', itemMd);
  put(b, '.cache/roles/demo/dispatcher', 'term-disp-1\n');

  const bin = tmp();
  const fixPath = join(bin, 'fix.json');
  writeFileSync(fixPath, JSON.stringify({
    messages: [
      { type: 'user', time: { created: 1000 }, text: 'hi' },
      {
        type: 'assistant',
        time: { created: 1100 },
        content: [
          { type: 'reasoning', text: 'thinking...' },
          { type: 'text', text: 'Cần anh quyết:\n1. [DM-1] Chọn từ opencode?\n   Đề xuất: Chọn B' },
        ],
      },
    ],
  }));
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });

  const payload = JSON.stringify({
    hook_event_name: 'opencode',
    session_id: 'ses_123456789012ocq12345',
    cwd: repo,
  });

  const r = spawnBank(['questions-hook'], {
    env: { ...process.env, MEMORY_BANK: b, ORCA_TERMINAL_HANDLE: 'term-disp-1', PATH: `${bin}:${process.env.PATH}` },
    cwd: repo,
    input: payload,
  });
  assert.equal(r.status, 0);
  const updated = readFileSync(join(b, 'work/demo/backlog/first-item.md'), 'utf8');
  assert.match(updated, /## Questions\n- \d{4}-\d{2}-\d{2} \d{2}:\d{2} \| Chọn từ opencode\? \| Đề xuất: Chọn B/);
});
