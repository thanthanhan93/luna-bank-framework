import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from '../testkit.mjs';
import { writeDispatcherRegistration } from '../entity/role-map.mjs';
import { list } from '../entity/question.mjs';
import { questionMain } from './question.mjs';

const itemContent = ({ key = '', title = 'Item Title' } = {}) => [
  '---',
  'created: 2026-12-01',
  ...(key ? [`key: ${key}`] : []),
  'kind: feat',
  'status: running',
  '---',
  `# ${title}`,
  'Intent: test',
  '## Comments',
  '- 2026-12-01 10:00 dispatcher: started',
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

test('questionMain ask: reads recorded dispatcher session without env, supports multi-question, rejects missing opt/rec and skipped item', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));
  writeDispatcherRegistration(proj, { address: 'term-disp-1', sessionId: 'ses-recorded-1', bank: b });

  const bad = await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1', '--q', 'Missing opts?', '--rec', 'A',
  ], { bank: b, env: {} }));
  assert.equal(bad.code, 2);

  const ok = await captureLogs(() => questionMain([
    'ask', '--project', proj,
    '--item', 'DM-1', '--q', 'First Q?', '--opt', 'A:Alpha — fast', '--opt', 'B:Beta — safe', '--rec', 'A',
    '--item', '', '--q', 'Second Q?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'B',
  ], { bank: b, env: {} }));
  assert.equal(ok.code, 0);
  assert.match(ok.out, /#1 \[DM-1\] First Q\? — A\. Alpha ★ \/ B\. Beta/);
  assert.match(ok.out, /#2 Second Q\? — A\. Yes \/ B\. No ★/);

  const open = list(proj, { bank: b, status: 'open' });
  assert.equal(open.length, 2);
  assert.equal(open[0].session, 'ses-recorded-1');
  assert.equal(open[1].session, 'ses-recorded-1');

  await captureLogs(() => questionMain(['answer', '1', 'X', '--project', proj], { bank: b, env: {} }));
  const blocked = await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1', '--q', 'Blocked?', '--opt', 'A:1', '--opt', 'B:2', '--rec', 'A',
  ], { bank: b, env: {} }));
  assert.equal(blocked.code, 2);
  assert.match(blocked.err, /#1 \[DM-1\] First Q\?/);

  const unskipped = await captureLogs(() => questionMain(['unskip', 'DM-1', '--project', proj], { bank: b, env: {} }));
  assert.equal(unskipped.code, 0);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 2);
});

test('questionMain answer: UI source sends via stubbed sender using role file, missing role file records and reports not sent', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1', '--session', 'ses-1',
    '--q', 'Send me?', '--opt', 'A:Go', '--opt', 'B:Wait', '--rec', 'A',
    '--q', 'No role?', '--opt', 'A:One', '--opt', 'B:Two', '--rec', 'B',
    '--q', 'Chat only?', '--opt', 'A:One', '--opt', 'B:Two', '--rec', 'A',
  ], { bank: b, env: {} }));

  const sent = [];
  const stubSend = msg => { sent.push(msg); return { ok: true }; };

  const noRole = await captureLogs(() => questionMain([
    'answer', '2', 'B', '--project', proj, '--source', 'ui',
  ], { bank: b, env: {}, send: stubSend }));
  assert.equal(noRole.code, 0);
  assert.match(noRole.out, /not sent/i);
  assert.equal(sent.length, 0);
  assert.equal(list(proj, { bank: b, status: 'settled' }).length, 1);

  put(b, `.cache/roles/${proj}/dispatcher`, 'term-disp-99\n');
  const uiSent = await captureLogs(() => questionMain([
    'answer', '1', 'A', '--project', proj, '--source', 'ui',
  ], { bank: b, env: {}, send: stubSend }));
  assert.equal(uiSent.code, 0);
  assert.match(uiSent.out, /sent to term-disp-99/);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'term-disp-99');
  assert.match(sent[0].body, /1: A/);

  const chatOnly = await captureLogs(() => questionMain([
    'answer', '3', 'A', '--project', proj, '--source', 'chat',
  ], { bank: b, env: {}, send: stubSend }));
  assert.equal(chatOnly.code, 0);
  assert.equal(sent.length, 1);

  const itemMd = readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8');
  assert.match(itemMd, /## Settled/);
  assert.match(itemMd, /user:.*#1/);
  assert.match(itemMd, /user:.*#2/);
});

test('questionMain withdraw and list --json work end to end', async () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  await captureLogs(() => questionMain([
    'ask', '--project', proj, '--item', 'DM-1', '--session', 'ses-1',
    '--q', 'Drop?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'A',
    '--q', 'Keep?', '--opt', 'A:Yes', '--opt', 'B:No', '--rec', 'B',
  ], { bank: b, env: {} }));

  const w = await captureLogs(() => questionMain(['withdraw', '1', '--project', proj], { bank: b, env: {} }));
  assert.equal(w.code, 0);
  assert.match(w.out, /dispatcher bỏ/);

  const listed = await captureLogs(() => questionMain(['list', '--project', proj, '--json'], { bank: b, env: {} }));
  assert.equal(listed.code, 0);
  const parsed = JSON.parse(listed.out);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].n, 2);
});
