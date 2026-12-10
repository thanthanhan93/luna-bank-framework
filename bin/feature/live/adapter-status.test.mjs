import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank } from '../../testkit.mjs';
import { appendSignal } from '../../entity/guard-signal.mjs';
import { appendAction } from '../../entity/action-ledger.mjs';
import { adapterStatus } from './adapter-status.mjs';

const NOW = new Date('2026-12-07T12:00:00.000Z');
const RECENT = new Date('2026-12-07T11:30:00.000Z');
const OLD = new Date('2026-12-05T10:00:00.000Z');

test('adapterStatus: builds CLI x hook-event matrix with landed traces and adapter errors per CLI', () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'work', 'demo', 'log'), { recursive: true });

  appendSignal({ guard: 'g1', version: 'v1', kind: 'run', cli: 'claude', event: 'prompt-submit' }, { bank, project: 'demo', sid: 'c1', now: RECENT });
  appendSignal({ guard: 'g1', version: 'v1', kind: 'fire', effect: 'block', cli: 'opencode', event: 'before-tool' }, { bank, project: 'demo', sid: 'ses_oc1', now: RECENT });
  appendSignal({ guard: 'g2', version: 'v1', kind: 'run', cli: 'agy', event: 'after-tool' }, { bank, project: 'demo', sid: 'a1', now: OLD });

  appendSignal({ guard: '-', version: '', kind: 'error', cli: 'opencode', event: 'PreToolUse', detail: 'bank: timeout' }, { bank, project: 'demo', sid: 'ses_oc1', now: RECENT });
  appendSignal({ guard: '-', version: '', kind: 'error', cli: 'agy', event: 'Stop', detail: 'bank: adapter: crash' }, { bank, project: 'demo', sid: 'a1', now: OLD });
  appendSignal({ guard: 'g1', version: 'v1', kind: 'error', cli: 'claude', event: 'before-tool', detail: 'check: fail' }, { bank, project: 'demo', sid: 'c1', now: RECENT });

  appendAction({ project: 'demo', cli: 'claude', action: 'dispatch', detail: 'via=subagent role=implementer', meta: { via: 'subagent' } }, { bank, now: RECENT });
  appendAction({ project: 'demo', cli: 'opencode', action: 'dispatch', detail: 'via=orca role=implementer cli=opencode', meta: { via: 'orca', target_cli: 'opencode' } }, { bank, now: RECENT });
  appendAction({ project: 'demo', cli: 'agy', action: 'unit:done', detail: 'child=a2 role=reviewer status=stopped', meta: { via: 'subagent' } }, { bank, now: RECENT });
  appendAction({ project: 'demo', cli: 'claude', action: 'unit:done', detail: 'dispatch=ctx_1 role=implementer status=succeeded', meta: { via: 'orca' } }, { bank, now: RECENT });

  mkdirSync(join(bank, 'work', 'demo', 'log', 'archive'), { recursive: true });
  writeFileSync(
    join(bank, 'work', 'demo', 'log', '2026-12-07-1130-stub-a1.md'),
    `---\nstarted: ${RECENT.toISOString()}\nclosed: ${RECENT.toISOString()}\n---\n# Log stub (Stop): test\n\ntranscript: /tmp/.gemini/antigravity-cli/brain/a1/.system_generated/logs/transcript.jsonl\n`,
  );
  writeFileSync(
    join(bank, 'work', 'demo', 'log', '2026-12-07-1130-stub-oc1.md'),
    `---\nstarted: ${RECENT.toISOString()}\nclosed: ${RECENT.toISOString()}\n---\n# Log stub (opencode SessionEnd): test\n\ntranscript: opencode session export ses_oc1\n`,
  );
  writeFileSync(
    join(bank, 'work', 'demo', 'log', 'archive', '2026-12-07-1130-stub-c1.md'),
    `---\nstarted: ${RECENT.toISOString()}\nclosed: ${RECENT.toISOString()}\n---\n# Log stub (SessionEnd): test\n\ntranscript: /Users/u/Library/Application Support/orca/claude-profiles/p1/projects/demo/c1.jsonl\n`,
  );

  const res = adapterStatus(bank, { now: NOW });
  assert.deepEqual(res.clis, ['claude', 'opencode', 'agy']);
  assert.equal(res.events.length, 9);

  assert.equal(res.matrix.claude.SessionStart.status, 'gh');
  assert.deepEqual(res.matrix.claude.SessionStart.expected, []);
  assert.equal(res.matrix.opencode.SessionStart.status, 'gh');
  assert.equal(res.matrix.agy.SessionStart.status, 'gh');

  assert.equal(res.matrix.claude.UserPromptSubmit.status, 'ok');
  assert.equal(res.matrix.claude.UserPromptSubmit.landed.guard, true);
  assert.deepEqual(res.matrix.claude.PreToolUse.expected, ['guard']);
  assert.equal(res.matrix.claude.PreToolUse.landed.guard, true);
  assert.equal(res.matrix.claude.PostToolUse.landed.ledger, true);
  assert.equal(res.matrix.claude.PostToolUse.landed.guard, false);
  assert.equal(res.matrix.claude.SubagentStart.landed.ledger, true);
  assert.equal(res.matrix.claude.SubagentStop.landed.ledger, false);
  assert.equal(res.matrix.claude.SessionEnd.status, 'ok');
  assert.equal(res.matrix.claude.SessionEnd.landed.stub, true);

  assert.equal(res.matrix.opencode.PreToolUse.status, 'ok');
  assert.equal(res.matrix.opencode.PreToolUse.landed.guard, true);
  assert.equal(res.matrix.opencode.PostToolUse.landed.ledger, false);
  assert.equal(res.matrix.opencode.SessionEnd.status, 'ok');
  assert.equal(res.matrix.opencode.SessionEnd.landed.stub, true);
  assert.equal(res.matrix.opencode.UserPromptSubmit.status, 'act');

  assert.equal(res.matrix.agy.SubagentStart.status, 'na');
  assert.equal(res.matrix.agy.PreCompact.status, 'na');
  assert.equal(res.matrix.agy.SessionEnd.status, 'na');
  assert.equal(res.matrix.agy.Stop.status, 'ok');
  assert.equal(res.matrix.agy.Stop.landed.stub, true);
  assert.equal(res.matrix.agy.SubagentStop.status, 'ok');
  assert.equal(res.matrix.agy.SubagentStop.landed.ledger, true);
  assert.equal(res.matrix.agy.PostToolUse.status, 'watch');

  assert.equal(res.errors.total, 2);
  assert.deepEqual(res.errors.byCli, { claude: 0, opencode: 1, agy: 1 });
  assert.equal(res.errors.recent[0].cli, 'opencode');
  assert.equal(res.errors.recent[0].event, 'PreToolUse');
  assert.equal(res.errors.recent[1].cli, 'agy');
});

test('adapterStatus: any cell whose last trace is older than 24h is watch, even when the CLI is idle', () => {
  const bank = mkbank();
  appendSignal({ guard: 'g1', version: 'v1', kind: 'run', cli: 'opencode', event: 'before-tool' }, { bank, project: 'demo', sid: 'ses_oc1', now: OLD });
  appendSignal({ guard: 'g1', version: 'v1', kind: 'run', cli: 'claude', event: 'before-tool' }, { bank, project: 'demo', sid: 'c1', now: RECENT });
  const res = adapterStatus(bank, { now: NOW });
  assert.equal(res.matrix.opencode.PreToolUse.status, 'watch');
  assert.equal(res.matrix.claude.PreToolUse.status, 'ok');
});
