import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendToolEvent, readToolEvents, toolEventDir } from './tool-event.mjs';
import { today } from '../infra/time.mjs';

const mkBank = () => {
  const bank = mkdtempSync(join(tmpdir(), 'bank-te-'));
  mkdirSync(bank, { recursive: true });
  return bank;
};

test('appendToolEvent and readToolEvents: writes ok and error rows, redacts secrets, clips surrogate pairs, filters by project and sinceMs', () => {
  const bank = mkBank();
  try {
    const t1 = new Date('2026-12-07T10:00:00.000Z');
    const t2 = new Date('2026-12-07T10:05:00.000Z');
    const t3 = new Date('2026-12-07T10:10:00.000Z');
    assert.equal(appendToolEvent({ cli: 'claude', sid: 'sess-12345678', tool: 'Read', ok: true, exit: 0 }, { bank, project: 'my-proj', now: t1 }), true);
    const secretErr = `\n  \n  PGPASSWORD=fakepw1 failed ${'x'.repeat(190)}\uD83D\uDE00\nsecond line`;
    assert.equal(appendToolEvent({ cli: 'opencode', sid: 'sess-12345678', tool: 'Bash', ok: false, exit: 1, error: secretErr }, { bank, project: 'my-proj', now: t2 }), true);
    assert.equal(appendToolEvent({ cli: 'agy', sid: 'sess-99999999', tool: 'Write', ok: true, exit: null }, { bank, now: t3 }), true);

    const all = readToolEvents(bank);
    assert.equal(all.length, 3);
    assert.equal(all[0].ok, true);
    assert.equal('error' in all[0], false);
    assert.equal(all[0].project, 'my-proj');
    assert.equal(all[1].ok, false);
    assert.equal(all[1].cli, 'opencode');
    assert.ok(!all[1].error?.includes('fakepw1'), 'secret redacted');
    assert.ok(all[1].error?.includes('[redacted]'), 'secret replaced');
    assert.ok(!all[1].error?.includes('second line'), 'first meaningful line only');
    assert.ok(/** @type {string} */ (all[1].error).length <= 200);
    assert.ok(!/[\ud800-\udbff]$/.test(/** @type {string} */ (all[1].error)), 'no dangling high surrogate');
    assert.equal(all[2].project, 'global');

    assert.equal(readToolEvents(bank, { project: 'my-proj' }).length, 2);
    assert.equal(readToolEvents(bank, { sinceMs: t2.getTime() }).length, 2);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('appendToolEvent: prunes date-stemmed files older than windows.tool_event_days', () => {
  const bank = mkBank();
  const prev = process.env.BANK_TOOL_EVENT_DAYS;
  process.env.BANK_TOOL_EVENT_DAYS = '10';
  try {
    const dir = toolEventDir(bank, 'proj');
    mkdirSync(dir, { recursive: true });
    const oldDate = today(new Date('2026-11-01T12:00:00Z'));
    const oldFile = join(dir, `${oldDate}-aaaaaaaa.jsonl`);
    writeFileSync(oldFile, '{"ts":"2026-11-01T12:00:00.000Z"}\n');
    const now = new Date('2026-12-07T12:00:00Z');
    assert.equal(appendToolEvent({ cli: 'claude', sid: 'bbbbbbbb', tool: 'Read', ok: true, exit: 0 }, { bank, project: 'proj', now }), true);
    assert.equal(existsSync(oldFile), false);
  } finally {
    if (prev === undefined) delete process.env.BANK_TOOL_EVENT_DAYS;
    else process.env.BANK_TOOL_EVENT_DAYS = prev;
    rmSync(bank, { recursive: true, force: true });
  }
});
