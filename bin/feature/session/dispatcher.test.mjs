import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put, tmp } from '../../testkit.mjs';
import { readDispatcherRole, readDispatcherSession, readSessionRoles, workerSessionsPath } from '../../entity/role-map.mjs';
import { ask, answer, list } from '../../entity/question.mjs';
import { dispatcherMain } from './dispatcher.mjs';
import { FOREVER } from '../audit/forever.mjs';
import { questionMain } from '../work/question.mjs';

const itemContent = ({ key = '', title = 'Item Title' } = {}) => [
  '---',
  'created: 2026-12-01',
  ...(key ? [`key: ${key}`] : []),
  'kind: feat',
  'status: running',
  '---',
  `# ${title}`,
  'Intent: test',
  '',
].join('\n');

/** @param {() => Promise<number> | number} fn */
async function captureLogs(fn) {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try {
    const code = await fn();
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

test('dispatcher register on opencode records the session bound to the live terminal handle', async () => {
  const b = mkbank();
  put(b, '.cache/opencode-session-handles/ses_old_tab.json', JSON.stringify({ sessionId: 'ses_old_tab', handle: 'term-oc-1', writtenAt: '2026-12-01T00:00:00.000Z' }));
  put(b, '.cache/opencode-session-handles/ses_disp_oc.json', JSON.stringify({ sessionId: 'ses_disp_oc', handle: 'term-oc-1', writtenAt: '2026-12-02T00:00:00.000Z' }));
  put(b, '.cache/opencode-session-handles/ses_other.json', JSON.stringify({ sessionId: 'ses_other', handle: 'term-oc-9', writtenAt: '2026-12-03T00:00:00.000Z' }));

  const r = await captureLogs(() => dispatcherMain(
    ['register', '--project', 'demo'],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-oc-1' }, cwd: tmp() },
  ));
  assert.equal(r.code, 0);
  assert.equal(readDispatcherSession('demo', b)?.sessionId, 'ses_disp_oc');
});

test('dispatcher register: writes role file, records session, closes previous session open questions and keeps skipped', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  const r1 = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-disp-1', CLAUDE_CODE_SESSION_ID: 'ses-disp-1' }, cwd: tmp() },
  ));
  assert.equal(r1.code, 0);
  assert.equal(readFileSync(join(b, `.cache/roles/${proj}/dispatcher`), 'utf8'), 'term-disp-1\n');
  assert.equal(readDispatcherRole(proj, b), 'term-disp-1');
  assert.equal(readDispatcherSession(proj, b)?.sessionId, 'ses-disp-1');

  ask(proj, [
    { item: 'DM-1', text: 'Open in s1?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'A' },
    { item: 'DM-1', text: 'Skipped in s1?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'A' },
  ], { bank: b, session: 'ses-disp-1' });
  answer(proj, 2, 'X', { bank: b, source: 'chat' });

  const same = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-disp-1', CLAUDE_CODE_SESSION_ID: 'ses-disp-1' }, cwd: tmp() },
  ));
  assert.equal(same.code, 0);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 1);

  const r2 = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj, '--session', 'ses-disp-2'],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-disp-2' }, cwd: tmp() },
  ));
  assert.equal(r2.code, 0);
  assert.equal(readDispatcherRole(proj, b), 'term-disp-2');
  assert.equal(readDispatcherSession(proj, b)?.sessionId, 'ses-disp-2');
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 1);
  const settled = list(proj, { bank: b, status: 'settled' });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].source, 'session đóng');
});

test('dispatcher register: uses bot:<name> in bot home and rejects outside Orca/bot home', async () => {
  const b = mkbank();
  const home = tmp();
  const botCwd = join(home, '.orca', 'bots', 'Orcafy');
  mkdirSync(botCwd, { recursive: true });
  writeFileSync(join(botCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: ['/repos/demo'], preset: 'cheap' }));

  const ok = await captureLogs(() => dispatcherMain(
    ['register', '--project', 'demo', '--session', 'ses-bot-1'],
    { bank: b, env: {}, cwd: botCwd, home },
  ));
  assert.equal(ok.code, 0);
  assert.equal(readDispatcherRole('demo', b), 'bot:bot');

  const fail = await captureLogs(() => dispatcherMain(
    ['register', '--project', 'demo'],
    { bank: b, env: {}, cwd: tmp(), home },
  ));
  assert.equal(fail.code, 2);
});

test('dispatcher register (opencode-shaped): mints per-registration id without session env, ignores ORCA_AGENT_SESSION_ID, and closes prior open questions while keeping skipped', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  const t0 = 1733385600000;
  const rA = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-oc-a' }, cwd: tmp(), now: t0 },
  ));
  assert.equal(rA.code, 0);
  const sidA = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sidA, `reg-term-oc-a-${t0}`);

  const asked = await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1',
    '--q', 'Open in oc A?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'A',
    '--q', 'Skipped in oc A?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'A',
  ], { bank: b, env: {}, now: t0 + 100 }));
  assert.equal(asked.code, 0);
  assert.equal(list(proj, { bank: b, status: 'open' })[0].session, sidA);

  await captureLogs(() => questionMain(['answer', '2', 'X', '--project', proj], { bank: b, env: {} }));

  const rB = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-oc-b' }, cwd: tmp(), now: t0 + 5000 },
  ));
  assert.equal(rB.code, 0);
  const sidB = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sidB, `reg-term-oc-b-${t0 + 5000}`);
  assert.notEqual(sidB, sidA);

  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 1);
  const settled = list(proj, { bank: b, status: 'settled' });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].source, 'session đóng');

  const rSameTabSameMinute = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-oc-b', ORCA_AGENT_SESSION_ID: 'shared-oc-server', CLAUDE_SESSION_ID: 'legacy-claude-id' }, cwd: tmp(), now: t0 + 5010 },
  ));
  assert.equal(rSameTabSameMinute.code, 0);
  const sidC = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sidC, sidB);

  const botHome = join(tmp(), '.orca', 'bots', 'Orcafy');
  mkdirSync(botHome, { recursive: true });
  writeFileSync(join(botHome, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: ['/repos/demo'], preset: 'cheap' }));
  const rLocal = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_AGENT_SESSION_ID: 'shared-oc-server' }, cwd: botHome, home: join(botHome, '..', '..', '..'), now: t0 + 5020 },
  ));
  assert.equal(rLocal.code, 0);
  const sidLocal = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sidLocal, `reg-local-${t0 + 5020}`);

  const unskipped = await captureLogs(() => questionMain(['unskip', 'DM-1', '--project', proj], { bank: b, env: {} }));
  assert.equal(unskipped.code, 0);
  assert.equal(list(proj, { bank: b, status: 'open' })[0].session, sidLocal);
});

test('dispatcher register (no session env): same address reuses session id and keeps open questions; different address closes open as session đóng and keeps skipped', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  const t0 = 1733385600000;
  const r1 = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term_b' }, cwd: tmp(), now: t0 },
  ));
  assert.equal(r1.code, 0);
  const sid1 = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sid1, `reg-term_b-${t0}`);

  const asked = await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1',
    '--q', 'Open on term_b?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'A',
    '--q', 'Skipped on term_b?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'A',
  ], { bank: b, env: {}, now: t0 + 100 }));
  assert.equal(asked.code, 0);
  await captureLogs(() => questionMain(['answer', '2', 'X', '--project', proj], { bank: b, env: {} }));

  const r2 = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term_b' }, cwd: tmp(), now: t0 + 5000 },
  ));
  assert.equal(r2.code, 0);
  assert.equal(readDispatcherSession(proj, b)?.sessionId, sid1);
  assert.doesNotMatch(r2.out, /closed/);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 1);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 1);

  const r3 = await captureLogs(() => dispatcherMain(
    ['register', '--project', proj],
    { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term_c' }, cwd: tmp(), now: t0 + 9000 },
  ));
  assert.equal(r3.code, 0);
  const sid3 = readDispatcherSession(proj, b)?.sessionId;
  assert.equal(sid3, `reg-term_c-${t0 + 9000}`);
  assert.notEqual(sid3, sid1);
  assert.match(r3.out, /closed 1 open question\(s\)/);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 1);
  const settled = list(proj, { bank: b, status: 'settled' });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].source, 'session đóng');
});

test('dispatcher register: records the session id as role dispatcher in session-roles, once', async () => {
  const b = mkbank();
  const env = { ORCA_TERMINAL_HANDLE: 'term-x', CLAUDE_CODE_SESSION_ID: 'ses-disp-x' };
  for (let i = 0; i < 2; i++) {
    const r = await captureLogs(() => dispatcherMain(['register', '--project', 'demo'], { bank: b, env, cwd: tmp() }));
    assert.equal(r.code, 0);
  }
  assert.equal(readSessionRoles(b).get('ses-disp-x'), 'dispatcher');
  assert.equal(FOREVER['session-roles']({ bank: b })['ses-disp-x'], 'dispatcher');
  const rows = readFileSync(workerSessionsPath(b), 'utf8').split('\n').filter(l => l.startsWith('ses-disp-x'));
  assert.equal(rows.length, 1);
});

test('dispatcher register: a minted reg- id writes no session-roles row', async () => {
  const b = mkbank();
  const r = await captureLogs(() => dispatcherMain(['register', '--project', 'demo'], { bank: b, env: { ORCA_TERMINAL_HANDLE: 'term-y' }, cwd: tmp() }));
  assert.equal(r.code, 0);
  assert.equal(readSessionRoles(b).size, 0);
});
