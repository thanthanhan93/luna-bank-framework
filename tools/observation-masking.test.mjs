import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { maskTranscript } from './observation-masking.mjs';

function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('empty file returns zero metrics and 0 malformed lines', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'empty.jsonl');
    fs.writeFileSync(file, '');
    const res = maskTranscript(file, { keep: 10 });
    assert.equal(res.toolResultsTotal, 0);
    assert.equal(res.toolResultsMasked, 0);
    assert.equal(res.beforeChars, 0);
    assert.equal(res.afterChars, 0);
    assert.equal(res.reductionPct, 0);
    assert.equal(res.malformedLines, 0);
  });
});

test('malformed JSON line is skipped and counted', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'malformed.jsonl');
    fs.writeFileSync(file, 'not json\n{"type":"user","message":{"content":"hello"}}\n{bad json}\n');
    const res = maskTranscript(file, { keep: 10 });
    assert.equal(res.malformedLines, 2);
    assert.equal(res.toolResultsTotal, 0);
    assert.ok(res.totalTextChars > 0);
  });
});

test('fewer than N results: nothing is masked', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'few.jsonl');
    const lines = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'echo 1' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'x'.repeat(300) }] } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Read', input: { file_path: '/foo.txt' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu2', content: 'y'.repeat(400) }] } }),
    ];
    fs.writeFileSync(file, lines.join('\n'));
    const res = maskTranscript(file, { keep: 5 });
    assert.equal(res.toolResultsTotal, 2);
    assert.equal(res.toolResultsMasked, 0);
    assert.equal(res.beforeChars, 700);
    assert.equal(res.afterChars, 700);
    assert.equal(res.reductionPct, 0);
  });
});

test('tool_result older than last N (>200 chars) is masked; <=200 chars stays intact', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'mask.jsonl');
    const lines = [
      // Call 1: > 200 chars -> should be masked
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'git status --porcelain' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'A'.repeat(250) }] } }),
      // Call 2: <= 200 chars -> stays intact even though older than last 1
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Read', input: { file_path: '/short.txt' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu2', content: 'short content' }] } }),
      // Call 3: recent (in last 1) -> stays intact even if > 200 chars
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu3', name: 'Read', input: { file_path: '/recent.txt' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu3', content: 'B'.repeat(300) }] } }),
    ];
    fs.writeFileSync(file, lines.join('\n'));
    const res = maskTranscript(file, { keep: 1 });
    assert.equal(res.toolResultsTotal, 3);
    assert.equal(res.toolResultsMasked, 1);
    assert.equal(res.beforeChars, 250 + 13 + 300);
    // Placeholder for call 1: [masked: Bash git status --porcelain, 250 chars; re-run the tool to restore]
    const expectedPlaceholder = '[masked: Bash git status --porcelain, 250 chars; re-run the tool to restore]';
    assert.equal(res.afterChars, expectedPlaceholder.length + 13 + 300);
  });
});

test('tool_result content as array of text blocks is handled and masked correctly', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'array_blocks.jsonl');
    const lines = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Edit', input: { file_path: '/path/to/file.js' } }] } }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tu1',
              content: [
                { type: 'text', text: 'part1 '.repeat(30) },
                { type: 'text', text: 'part2 '.repeat(30) }
              ]
            }
          ]
        }
      }),
      // Keep 0 means all older than last 0 are candidates
    ];
    fs.writeFileSync(file, lines.join('\n'));
    const res = maskTranscript(file, { keep: 0 });
    assert.equal(res.toolResultsTotal, 1);
    assert.equal(res.toolResultsMasked, 1);
    const totalChars = (6 * 30) + (6 * 30); // 360 chars
    assert.equal(res.beforeChars, totalChars);
    const expectedPlaceholder = `[masked: Edit /path/to/file.js, ${totalChars} chars; re-run the tool to restore]`;
    assert.equal(res.afterChars, expectedPlaceholder.length);
  });
});

test('tool_result with no matching tool_use uses "unknown" name and no short arg', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'orphan.jsonl');
    const lines = [
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'missing_id', content: 'Z'.repeat(250) }
          ]
        }
      }),
    ];
    fs.writeFileSync(file, lines.join('\n'));
    const res = maskTranscript(file, { keep: 0 });
    assert.equal(res.toolResultsTotal, 1);
    assert.equal(res.toolResultsMasked, 1);
    const expectedPlaceholder = '[masked: unknown, 250 chars; re-run the tool to restore]';
    assert.equal(res.afterChars, expectedPlaceholder.length);
  });
});

test('unicode counts characters, not UTF-8 bytes', () => {
  withTmpDir(dir => {
    const file = path.join(dir, 'unicode.jsonl');
    // Vietnamese phrase with accented chars: "Tiếng Việt miền đất hứa 🎉"
    // Each emoji or accented char is multiple bytes in UTF-8.
    const unit = 'Tiếng Việt miền đất hứa 🎉 ';
    const text = unit.repeat(10); // >200 chars, UTF-8 byte count is much higher than char count
    const lines = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'echo unicode' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: text }] } }),
    ];
    fs.writeFileSync(file, lines.join('\n'));
    const res = maskTranscript(file, { keep: 0 });
    const expectedChars = Array.from(text).length;
    assert.ok(expectedChars > 200);
    assert.equal(res.beforeChars, expectedChars);
    assert.equal(res.toolResultsMasked, 1);
    const expectedPlaceholder = `[masked: Bash echo unicode, ${expectedChars} chars; re-run the tool to restore]`;
    assert.equal(res.afterChars, Array.from(expectedPlaceholder).length);
  });
});

test('CLI runs and formats table with total and estimates', () => {
  withTmpDir(dir => {
    const file1 = path.join(dir, 't1.jsonl');
    const lines1 = [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: '/a.txt' } }] } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'X'.repeat(300) }] } }),
    ];
    fs.writeFileSync(file1, lines1.join('\n'));
    const scriptPath = path.resolve('tools/observation-masking.mjs');
    const out = execFileSync(process.execPath, [scriptPath, file1, '--keep', '0'], { encoding: 'utf8' });
    assert.match(out, /reduction/i);
    assert.match(out, /estimate/i);
    assert.match(out, /ceiling|share/i);
  });
});
