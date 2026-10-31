import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logState } from './log-close.mjs';
import { stubName } from '../entity/stub.mjs';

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
