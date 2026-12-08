import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import collector from './tool-events.mjs';
import { appendToolEvent, toolEventDir } from '../../../entity/tool-event.mjs';

test('tool-events collector: emits ended ISO weeks, skips current week and malformed rows', () => {
  const bank = mkdtempSync(join(tmpdir(), 'bank-tec-'));
  try {
    mkdirSync(bank, { recursive: true });
    const ended1 = new Date('2026-11-25T10:00:00.000Z');
    const ended2 = new Date('2026-11-25T10:00:00.000Z');
    const current = new Date('2026-12-07T10:00:00.000Z');
    appendToolEvent({ cli: 'claude', sid: 's1', tool: 'Read', ok: true, exit: 0 }, { bank, project: 'p1', now: ended1 });
    appendToolEvent({ cli: 'opencode', sid: 's1', tool: 'Bash', ok: false, exit: 1, error: 'boom' }, { bank, project: 'p1', now: ended2 });
    appendToolEvent({ cli: 'agy', sid: 's2', tool: 'Write', ok: true, exit: null }, { bank, project: 'p1', now: current });

    const dir = toolEventDir(bank, 'p1');
    writeFileSync(join(dir, '2026-11-25-bad.jsonl'), JSON.stringify({ ts: '2026-11-25T10:01:00.000Z', sid: 123, cli: 'claude', tool: 'Read', ok: 'yes' }) + '\n');

    const rows = collector.collect({ bank, now: current });
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(r => [r.week, r.sid, r.seq, r.ok, r.error]), [
      ['2026-W48', 's1', 0, true, undefined],
      ['2026-W48', 's1', 1, false, 'boom'],
    ]);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
