import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendSignal } from '../../entity/guard-signal.mjs';
import { readLiveRules } from './live-rules.mjs';

test('readLiveRules aggregates window-filtered guard signals, role invariants, and reviewer findings', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-rules-'));
  try {
    const now = Date.now();
    const curDate = new Date(now - 60_000);
    const prevDate = new Date(now - 86_400_000);
    const oldDate = new Date(now - 10 * 86_400_000);

    mkdirSync(join(bank, 'guards', 'global', 'g-block'), { recursive: true });
    writeFileSync(join(bank, 'guards', 'global', 'g-block', 'GUARD.md'), '---\nid: g-block\neffect: block\nevent: PreToolUse\n---\n');
    mkdirSync(join(bank, 'guards', 'global', 'g-idle'), { recursive: true });
    writeFileSync(join(bank, 'guards', 'global', 'g-idle', 'GUARD.md'), '---\nid: g-idle\neffect: inject\nevent: PostToolUse\n---\n');

    appendSignal({ guard: 'g-block', version: '1', kind: 'run' }, { bank, now: curDate, sid: 's1' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'run' }, { bank, now: curDate, sid: 's1' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'fire', effect: 'block' }, { bank, now: curDate, sid: 's1' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'fire', effect: 'inject' }, { bank, now: curDate, sid: 's1' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'error', detail: 'boom' }, { bank, now: curDate, sid: 's1' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'fire', effect: 'block' }, { bank, now: prevDate, sid: 's0' });
    appendSignal({ guard: 'g-block', version: '1', kind: 'fire', effect: 'block' }, { bank, now: oldDate, sid: 's_old' });

    const pDir = join(bank, 'work', 'demo');
    mkdirSync(join(pDir, 'ledger'), { recursive: true });
    const ym = `${curDate.getUTCFullYear()}-${String(curDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const rows = [
      {
        t: curDate.toISOString(),
        cli: 'claude',
        role: 'reviewer',
        item: 'lbf-1',
        action: 'review',
        detail: 'CHANGES',
        meta: { verdict: 'CHANGES', findings_by_kind: { bug: 2, spec: 1, custom_unknown: 1 } },
      },
      {
        t: prevDate.toISOString(),
        cli: 'claude',
        role: 'reviewer',
        item: 'lbf-0',
        action: 'review',
        detail: 'APPROVE',
        meta: { verdict: 'APPROVE', findings_by_kind: { test: 1 } },
      },
    ];
    writeFileSync(join(pDir, 'ledger', `${ym}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const mapSessions = () => [
      { role: 'lead', cli: 'claude', sessionId: 'lead-1', transcriptPath: null, source: 'test' },
    ];
    const normalize = () => ({
      role: 'lead',
      cli: 'claude',
      sessionId: 'lead-1',
      toolCalls: [{ name: 'Bash', args: { segments: [{ argv: ['gh', 'pr', 'merge', '123'] }] }, at: curDate.toISOString() }],
      ownerTurns: [],
      edits: [],
      subagentStarts: [],
      workerDoneCalls: [],
      messages: [],
    });

    const out = readLiveRules({ bank, win: 'today', now, mapSessions, normalize: /** @type {any} */ (normalize) });
    assert.equal(out.win, 'today');

    const gBlock = out.guards.rows.find((g) => g.id === 'g-block');
    const gIdle = out.guards.rows.find((g) => g.id === 'g-idle');
    assert.ok(gBlock && gIdle);
    assert.equal(gBlock.runs, 2);
    assert.equal(gBlock.fires, 2);
    assert.equal(gBlock.block, 1);
    assert.equal(gBlock.inject, 1);
    assert.equal(gBlock.errors, 1);
    assert.equal(gIdle.fires, 0);
    assert.equal(out.guards.errors, 1);
    assert.equal(out.guards.prev.blocks, 1);

    assert.equal(out.invariants.sessionsChecked.lead, 1);
    assert.ok(out.invariants.byInv.L9 >= 1);
    assert.ok(out.invariants.mergeWithoutApproval >= 1);
    assert.ok(out.invariants.violations.some((v) => v.inv === 'L9'));

    assert.equal(out.findings.total, 4);
    assert.equal(out.findings.reviews, 1);
    assert.equal(out.findings.byKind.bug, 2);
    assert.equal(out.findings.byKind.spec, 1);
    assert.equal(out.findings.byKind.other, 1);
    assert.equal(out.findings.prevTotal, 1);

    assert.ok(out.graphify && typeof out.graphify === 'object');
    assert.ok(Array.isArray(out.graphify.roles));
    assert.equal(typeof out.graphify.total.graphify, 'number');
    assert.equal(typeof out.graphify.blocks.followed, 'number');
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveRules buckets each invariant hit by its own event time, not the session latest time', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-rules-hit-'));
  try {
    const now = Date.now();
    const merge = (/** @type {number} */ agoMs) => ({ name: 'Bash', args: { segments: [{ argv: ['gh', 'pr', 'merge', '1'] }] }, at: new Date(now - agoMs).toISOString() });
    const mapSessions = () => [{ role: 'lead', cli: 'claude', sessionId: 'lead-1', transcriptPath: null, source: 'test' }];
    const normalize = () => ({
      role: 'lead', cli: 'claude', sessionId: 'lead-1',
      toolCalls: [merge(60_000), merge(3 * 86_400_000)],
      ownerTurns: [], edits: [], subagentStarts: [], workerDoneCalls: [], messages: [],
    });
    const out = readLiveRules({ bank, win: 'today', now, mapSessions, normalize: /** @type {any} */ (normalize) });
    assert.equal(out.invariants.total, 1);
    assert.equal(out.invariants.prevTotal, 0);
    assert.equal(out.invariants.violations.length, 1);
    assert.equal(out.invariants.violations[0].evidence, 0);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveRules guard error count skips adapter errors (guard "-")', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-rules-adapter-err-'));
  try {
    const now = Date.now();
    const at = new Date(now - 60_000);
    appendSignal({ guard: '-', version: '', kind: 'error', cli: 'opencode', event: 'PreToolUse', detail: 'bank: timeout' }, { bank, now: at, sid: 's1' });
    appendSignal({ guard: 'g1', version: '1', kind: 'error', detail: 'boom' }, { bank, now: at, sid: 's1' });
    const out = readLiveRules({ bank, win: 'today', now, mapSessions: () => [] });
    assert.equal(out.guards.errors, 1);
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});

test('readLiveRules lists below-bar invariants as unreliable and omits gate-passing ones', () => {
  const bank = mkdtempSync(join(tmpdir(), 'lbf-live-rules-unreliable-'));
  try {
    const out = readLiveRules({ bank, win: 'today', now: Date.now(), mapSessions: () => [] });
    assert.ok(out.invariants.unreliable.includes('D6'));
    assert.ok(!out.invariants.unreliable.includes('L1'));
  } finally {
    rmSync(bank, { recursive: true, force: true });
  }
});
