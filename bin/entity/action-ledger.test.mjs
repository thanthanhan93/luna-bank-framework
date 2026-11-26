import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { writeRoleEntry } from './role-map.mjs';
import { linkText } from './backlog.mjs';
import { today } from '../infra/time.mjs';
import { cfgDefault } from '../infra/config.mjs';
import {
  actionLedgerDir,
  actionLedgerFile,
  appendAction,
  detectCli,
  readActions,
} from './action-ledger.mjs';

function makeSandbox(t, proj = 'proj-a') {
  const root = mkdtempSync(join(tmpdir(), 'action-ledger-ent-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bank = join(root, 'bank');
  const repo = join(root, proj);
  mkdirSync(bank, { recursive: true });
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-b', 'main'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: repo, stdio: 'ignore' });
  return { root, bank, repo, proj };
}

const cleanEnv = (extra = {}) => ({
  PATH: process.env.PATH || '',
  HOME: process.env.HOME || '',
  ...extra,
});

test('detectCli derives agy, opencode, claude, or ? (agy wins over inherited CLAUDECODE)', () => {
  assert.equal(detectCli(cleanEnv({ CLAUDECODE: '1' })), 'claude');
  assert.equal(detectCli(cleanEnv({ OPENCODE: '1' })), 'opencode');
  assert.equal(detectCli(cleanEnv({ ANTIGRAVITY_AGENT: '1' })), 'agy');
  assert.equal(detectCli(cleanEnv({ ANTIGRAVITY_AGENT: '1', ANTIGRAVITY_CONVERSATION_ID: 'conv-1', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'cl-1' })), 'agy');
  assert.equal(detectCli(cleanEnv()), '?');
});

test('appendAction resolves role from role-map, falls back to ? when handle unset, and resolves claimed item and session', (t) => {
  const { bank, repo, proj } = makeSandbox(t);
  execFileSync('git', ['checkout', '-q', '-b', 'feat-one'], { cwd: repo });
  mkdirSync(join(bank, 'work', proj, 'backlog'), { recursive: true });
  writeFileSync(join(bank, 'work', proj, 'backlog', 'item-one.md'), '# Item One\n');
  writeFileSync(join(bank, 'work', proj, 'backlog', 'item-one.claim'), linkText('feat-one', repo));

  writeRoleEntry('term_impl1', 'implementer', { bank });
  const now1 = new Date(2026, 10, 26, 9, 15, 0);
  const r1 = appendAction(
    { action: 'commit', detail: 'abc1234 add ledger' },
    { bank, cwd: repo, env: cleanEnv({ ORCA_TERMINAL_HANDLE: 'term_impl1', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'sess-claude-1234' }), now: now1 },
  );
  assert.deepEqual(r1, {
    t: now1.toISOString(),
    cli: 'claude',
    session: 'sess-claude-1234',
    actor: 'term_impl1',
    role: 'implementer',
    branch: 'feat-one',
    item: 'item-one',
    action: 'commit',
    detail: 'abc1234 add ledger',
  });

  const now2 = new Date(2026, 10, 26, 9, 20, 0);
  const r2 = appendAction(
    { action: 'commit', detail: 'def5678 manual commit' },
    { bank, cwd: repo, env: cleanEnv(), now: now2 },
  );
  assert.equal(r2.cli, '?');
  assert.equal(r2.session, '');
  assert.equal(r2.actor, '?');
  assert.equal(r2.role, '?');
  assert.equal(r2.item, 'item-one');

  // agy inheriting CLAUDECODE + CLAUDE_CODE_SESSION_ID uses agy's own session id, never claude's
  const rAgy = appendAction(
    { action: 'commit', detail: 'agy commit' },
    { bank, cwd: repo, env: cleanEnv({ ANTIGRAVITY_AGENT: '1', ANTIGRAVITY_CONVERSATION_ID: 'agy-conv-9999', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'sess-claude-1234' }), now: new Date(2026, 10, 26, 9, 21, 0) },
  );
  assert.equal(rAgy.cli, 'agy');
  assert.equal(rAgy.session, 'agy-conv-9999');

  // opencode session id and explicit event.session override
  const rOc = appendAction(
    { action: 'commit', detail: 'oc commit' },
    { bank, cwd: repo, env: cleanEnv({ OPENCODE: '1', OPENCODE_SESSION_ID: 'oc-sess-5678' }), now: new Date(2026, 10, 26, 9, 22, 0) },
  );
  assert.equal(rOc.cli, 'opencode');
  assert.equal(rOc.session, 'oc-sess-5678');

  const rOverride = appendAction(
    { action: 'commit', detail: 'override', cli: 'claude', session: 'custom-sess' },
    { bank, cwd: repo, env: cleanEnv({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'ignored' }), now: new Date(2026, 10, 26, 9, 23, 0) },
  );
  assert.equal(rOverride.session, 'custom-sess');

  const expectedFile = actionLedgerFile(proj, now1, bank);
  assert.equal(expectedFile, join(bank, 'work', proj, 'ledger', `${today(now1).slice(0, 7)}.jsonl`));
  const lines = readFileSync(expectedFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(lines.length, 5);
  assert.equal(lines[0].actor, 'term_impl1');
  assert.equal(lines[1].actor, '?');
});

test('actionLedgerFile uses local month and readActions rolls across month files with filters', (t) => {
  const { bank, repo, proj } = makeSandbox(t);
  // 2026-02-01 00:05 local time (in UTC+1 this is 2026-01-31T23:05Z; local month must be 2026-02)
  const localFeb = new Date(2026, 1, 1, 0, 5, 0);
  assert.equal(actionLedgerFile(proj, localFeb, bank), join(actionLedgerDir(proj, bank), `${today(localFeb).slice(0, 7)}.jsonl`));

  const jan = new Date(2026, 0, 15, 12, 0, 0);
  const feb = new Date(2026, 1, 10, 12, 0, 0);
  appendAction({ action: 'backlog:add', item: 'a-1', detail: 'first' }, { bank, cwd: repo, env: cleanEnv({ ORCA_TERMINAL_HANDLE: 'term_a', OPENCODE: '1', OPENCODE_SESSION_ID: 'oc-11112222' }), now: jan });
  appendAction({ action: 'commit', item: 'b-2', detail: 'second' }, { bank, cwd: repo, env: cleanEnv({ ORCA_TERMINAL_HANDLE: 'term_b', ANTIGRAVITY_AGENT: '1', ANTIGRAVITY_CONVERSATION_ID: 'agy-33334444' }), now: feb });
  appendAction({ action: 'backlog:done', item: 'a-1', detail: 'third' }, { bank, cwd: repo, env: cleanEnv({ ORCA_TERMINAL_HANDLE: 'term_a', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'cl-55556666' }), now: new Date(2026, 1, 12, 8, 0, 0) });

  assert.equal(readActions({ project: proj, bank }).length, 3);
  assert.deepEqual(readActions({ project: proj, item: 'a-1', bank }).map(r => r.detail), ['first', 'third']);
  assert.deepEqual(readActions({ project: proj, actor: 'term_b', bank }).map(r => r.detail), ['second']);
  assert.deepEqual(readActions({ project: proj, session: 'agy-3333', bank }).map(r => r.detail), ['second']);
  assert.deepEqual(readActions({ project: proj, since: '2026-02-01', bank }).map(r => r.detail), ['second', 'third']);
  const febEvents = readActions({ project: proj, since: '20d', bank, now: new Date(2026, 1, 15, 12, 0, 0) });
  assert.deepEqual(febEvents.map(r => r.detail), ['second', 'third']);
});

test('detail collapses whitespace and truncates cleanly within ledger.detail_max_bytes and env override', (t) => {
  const { bank, repo, proj } = makeSandbox(t);
  const longDetail = 'line1\nline2\t' + '😀'.repeat(80);
  const maxBytes = cfgDefault('ledger.detail_max_bytes');
  const row = appendAction(
    { action: 'commit', detail: longDetail },
    { bank, cwd: repo, env: cleanEnv(), now: new Date(2026, 10, 26, 10, 0, 0) },
  );
  assert.ok(row);
  assert.ok(!/[\r\n]/.test(row.detail));
  assert.ok(Buffer.byteLength(row.detail, 'utf8') <= maxBytes);
  assert.ok(!row.detail.includes('\uFFFD'));

  const shortRow = appendAction(
    { action: 'commit', detail: 'abcdefghijklmnopqrstuvwxyz' },
    { bank, cwd: repo, env: cleanEnv({ BANK_LEDGER_DETAIL_MAX_BYTES: '16' }), now: new Date(2026, 10, 26, 10, 1, 0) },
  );
  assert.ok(shortRow);
  assert.ok(Buffer.byteLength(shortRow.detail, 'utf8') <= 16);
  assert.equal(readActions({ project: proj, bank }).length, 2);
});

test('appendAction fails open when bank is missing or ledger dir is unwritable', (t) => {
  const { root, bank, repo, proj } = makeSandbox(t);
  assert.equal(appendAction({ action: 'commit', detail: 'x' }, { bank: join(root, 'missing-bank'), cwd: repo, env: cleanEnv() }), null);

  if (process.getuid?.() !== 0) {
    const workProj = join(bank, 'work', proj);
    mkdirSync(workProj, { recursive: true });
    chmodSync(workProj, 0o555);
    t.after(() => { try { chmodSync(workProj, 0o755); } catch {} });
    assert.equal(appendAction({ action: 'commit', detail: 'x' }, { bank, cwd: repo, env: cleanEnv() }), null);
  }
});
