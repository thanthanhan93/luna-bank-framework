import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logState } from './log-list.mjs';
import { stubName } from './stub.mjs';

test('logState: a bare transcript: field does not read the next line as the path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-test-'));
  const now = Date.now(), twoDaysMs = 2 * 24 * 60 * 60 * 1000;
  const transcriptPath = join(dir, 'transcript.jsonl');
  writeFileSync(transcriptPath, '{}\n');
  const old = new Date(now - twoDaysMs);
  utimesSync(transcriptPath, old, old);
  const f = stubName(new Date(now), 'abcdef12');
  const fullPath = join(dir, f);
  writeFileSync(fullPath, '# Log stub\n');
  const p = { raw: 'transcript:\n' + transcriptPath + '\n' };
  assert.equal(logState(fullPath, f, p, now).liveTr, true);
});

// Open stub, no usable transcript: liveTr falls back to the stub's own mtime (curator.md "or the stub's mtime when there is no transcript file").
const stubState = (transcript, stubAgeMs, trAgeMs) => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-test-')), now = Date.now();
  const f = stubName(new Date(now), 'abcdef12'), fullPath = join(dir, f);
  writeFileSync(fullPath, '# Log stub\n');
  const at = new Date(now - stubAgeMs); utimesSync(fullPath, at, at);
  const tr = transcript(dir, trAgeMs, now);
  return logState(fullPath, f, { raw: `transcript: ${tr}\n` }, now);
};
const MIN = 60 * 1000, DAY2 = 2 * 24 * 60 * MIN;

test('logState: open stub with a missing transcript file uses the stub mtime', () => {
  const gone = dir => join(dir, 'gone.jsonl');
  assert.equal(stubState(gone, 10 * MIN).liveTr, true);
  assert.equal(stubState(gone, 2 * 60 * MIN).liveTr, false);
});

test('logState: open stub with transcript `?` or `opencode ` prefix uses the stub mtime, even if such a path exists', () => {
  const cwd = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'logs-cwd-')), old = new Date(Date.now() - DAY2);
  // files named like the markers, with an old mtime, in the cwd the relative paths resolve against: only the marker check keeps them from being read as the transcript
  for (const n of ['?', 'opencode ses_1']) { writeFileSync(join(dir, n), '{}\n'); utimesSync(join(dir, n), old, old); }
  process.chdir(dir);
  try {
    for (const tr of ['?', 'opencode ses_1']) {
      assert.equal(stubState(() => tr, 10 * MIN).liveTr, true, `fresh stub, transcript ${tr}`);
      assert.equal(stubState(() => tr, 2 * 60 * MIN).liveTr, false, `old stub, transcript ${tr}`);
    }
  } finally { process.chdir(cwd); }
});

test('logState: open stub with an existing transcript uses the transcript mtime, not the stub mtime', () => {
  const real = (dir, trAgeMs, now) => { const p = join(dir, 't.jsonl'), at = new Date(now - trAgeMs); writeFileSync(p, '{}\n'); utimesSync(p, at, at); return p; };
  assert.equal(stubState(real, 2 * 60 * MIN, 10 * MIN).liveTr, true);
  assert.equal(stubState(real, 10 * MIN, 2 * 60 * MIN).liveTr, false);
});
