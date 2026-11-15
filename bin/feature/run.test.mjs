import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkbank, mkrepo, put, g } from '../testkit.mjs';

// Fake `gh`: `pr list` prints $GH_OUT.
const fakeGh = () => {
  const bin = tmp();
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nprintf "%s" "$GH_OUT"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const setup = ({ claim = true } = {}) => {
  const bank = mkbank(), repo = mkrepo('r', 'feat'), home = tmp(), bin = fakeGh();
  put(bank, 'work/r/backlog/x.md', '---\nkind: feat\n---\n# X\nIntent: x\n');
  if (claim) put(bank, 'work/r/backlog/x.claim', 'feat\ncheckout: c\nlinked: 2026-11-15T00:00:00Z\n');
  return { bank, repo, home, bin };
};
const bank = (s, args, env = {}) => spawnSync('node', [SCRIPT, 'run', ...args], {
  cwd: s.repo, encoding: 'utf8',
  env: { PATH: `${s.bin}:${process.env.PATH}`, HOME: s.home, MEMORY_BANK: s.bank, BANK_GIT_TIMEOUT_MS: '60000', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'sid-1', ...env },
});
const records = s => { try { return readdirSync(join(s.bank, 'work/r/runs')).map(f => JSON.parse(readFileSync(join(s.bank, 'work/r/runs', f), 'utf8'))); } catch { return []; } };

test('run start, events and end write one record with program-seen fields', () => {
  const s = setup();
  const tx = join(s.home, '.claude/projects/-r'); mkdirSync(tx, { recursive: true });
  writeFileSync(join(tx, 'sid-1.jsonl'), [
    { type: 'attachment', content: 'x'.repeat(70000) },
    { type: 'user', timestamp: '2026-11-15T07:00:00.000Z', origin: { kind: 'human' } },
    { type: 'assistant', timestamp: '2026-11-15T07:01:00.000Z', message: { model: 'claude-opus-4' } },
    { type: 'user', timestamp: '2026-11-15T08:00:00.000Z', origin: { kind: 'human' } },
    { type: 'user', timestamp: '2026-11-15T08:00:30.000Z', origin: { kind: 'task-notification' } },
    { type: 'user', timestamp: '2026-11-15T08:00:40.000Z' },
  ].map(o => JSON.stringify(o)).join('\n') + '\n');
  assert.equal(bank(s, ['start', '--steps', 'plan, implement,verify']).status, 0);
  assert.equal(bank(s, ['event', 'decision', '--reason', 'pick option A or B']).status, 0);
  assert.equal(bank(s, ['event', 'stop', '--reason', 'review round 2 red']).status, 0);
  const head = g(s.repo, 'rev-parse', 'HEAD').trim();
  const end = bank(s, ['end', '--verified-head', head], { GH_OUT: '[{"number":12,"state":"OPEN","baseRefName":"main","mergedAt":null,"headRefOid":"abc"}]' });
  assert.equal(end.status, 0, end.stderr);
  const rs = records(s);
  assert.equal(rs.length, 1);
  const r = rs[0];
  assert.match(r.run, /^\d{8}-\d{6}-x$/);
  assert.deepEqual([r.item, r.branch, r.kind, r.platform, r.model, r.session, r.requested], ['x', 'feat', 'feat', 'claude', 'claude-opus-4', 'sid-1', '2026-11-15T08:00:00.000Z']);
  assert.deepEqual(r.steps, ['plan', 'implement', 'verify']);
  assert.deepEqual(r.events.map(e => [e.type, e.reason]), [['decision', 'pick option A or B'], ['stop', 'review round 2 red']]);
  assert.deepEqual([r.verifiedHead, r.head, r.pr, r.accepted], [head, head, 12, null]);
  assert.ok(r.ended);
});

test('a second run end is idempotent', () => {
  const s = setup();
  bank(s, ['start', '--kind', 'fix']);
  const end = bank(s, ['end', '--verified-head', 'aaa']);
  assert.equal(end.status, 0);
  assert.match(end.stderr, /bank: run end: gh failed, PR not recorded/);
  const first = records(s)[0];
  const again = bank(s, ['end', '--verified-head', 'bbb']);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(records(s), [first]);
});

test('event or end without a start opens the run itself, with no steps', () => {
  const s = setup();
  const ev = bank(s, ['event', 'stop', '--reason', 'r']);
  assert.equal(ev.status, 0, ev.stderr);
  const end = bank(s, ['end', '--verified-head', 'aaa']);
  assert.equal(end.status, 0, end.stderr);
  const rs = records(s);
  assert.equal(rs.length, 1);
  assert.deepEqual(rs[0].steps, []);
  assert.deepEqual(rs[0].events.map(e => e.reason), ['r']);
  assert.equal(rs[0].verifiedHead, 'aaa');
});

test('start on a branch with an open run reuses it; bad usage exits 2', () => {
  const s = setup();
  bank(s, ['start', '--steps', 'a']);
  bank(s, ['start', '--steps', 'a,b']);
  assert.deepEqual(records(s).map(r => r.steps), [['a', 'b']]);
  assert.equal(bank(s, ['event', 'pause', '--reason', 'r']).status, 2);
  assert.equal(bank(s, ['event', 'stop']).status, 2);
  assert.equal(bank(s, ['nope']).status, 2);
});

test('start without a claimed item still records the branch run', () => {
  const s = setup({ claim: false });
  assert.equal(bank(s, ['start', '--kind', 'chore'], { CLAUDECODE: '', OPENCODE: '1', CLAUDE_CODE_SESSION_ID: '', OPENCODE_SESSION_ID: 'ses_1' }).status, 0);
  const r = records(s)[0];
  assert.deepEqual([r.item, r.kind, r.platform, r.session], ['', 'chore', 'opencode', 'ses_1']);
  assert.match(r.run, /^\d{8}-\d{6}-feat$/);
});

test('a start from another session leaves the open run end-less and starts a new run', () => {
  const s = setup();
  bank(s, ['start', '--steps', 'a']);
  bank(s, ['start', '--steps', 'b'], { CLAUDE_CODE_SESSION_ID: 'sid-2' });
  const rs = records(s).sort((x, y) => x.session.localeCompare(y.session));
  assert.deepEqual(rs.map(r => [r.session, r.steps, r.ended]), [['sid-1', ['a'], null], ['sid-2', ['b'], null]]);
});
