import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put, tmp } from '../testkit.mjs';
import { readDispatcherRole, readDispatcherSession } from '../entity/role-map.mjs';
import { ask, answer, list } from '../entity/question.mjs';
import { dispatcherMain } from './dispatcher.mjs';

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
  const out = [];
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
  const botCwd = join(home, '.orca', 'bots', 'Dispatcher');

  const ok = await captureLogs(() => dispatcherMain(
    ['register', '--project', 'demo', '--session', 'ses-bot-1'],
    { bank: b, env: {}, cwd: botCwd, home },
  ));
  assert.equal(ok.code, 0);
  assert.equal(readDispatcherRole('demo', b), 'bot:dispatcher');

  const fail = await captureLogs(() => dispatcherMain(
    ['register', '--project', 'demo'],
    { bank: b, env: {}, cwd: tmp(), home },
  ));
  assert.equal(fail.code, 2);
});
