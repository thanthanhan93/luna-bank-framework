import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from '../testkit.mjs';
import {
  ask,
  answer,
  answerQuestion,
  withdraw,
  unskip,
  list,
  listQuestions,
  closeSession,
  closeSessionFromHook,
  parseChatAnswers,
  formatCompactQuestion,
} from './question.mjs';

const itemContent = ({ key = '', title = 'Item Title', withComments = true } = {}) => [
  '---',
  'created: 2026-12-01',
  ...(key ? [`key: ${key}`] : []),
  'kind: feat',
  'status: running',
  '---',
  `# ${title}`,
  'Intent: test intent',
  'Todo:',
  '- [ ] step 1',
  ...(withComments ? ['## Comments', '- 2026-12-01 10:00 dispatcher: started'] : []),
  '',
].join('\n');

test('ask: rejects missing options, missing rec, invalid rec, or unknown item', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  const noOpts = ask(proj, { item: 'DM-1', text: 'Pick one?', options: [{ key: 'A', text: 'Only A' }], rec: 'A' }, { bank: b });
  assert.equal(noOpts.ok, false);
  assert.match(noOpts.error, /2 options|at least two/i);

  const noRec = ask(proj, { item: 'DM-1', text: 'Pick one?', options: [{ key: 'A', text: 'Opt A' }, { key: 'B', text: 'Opt B' }], rec: '' }, { bank: b });
  assert.equal(noRec.ok, false);
  assert.match(noRec.error, /--rec|recommended/i);

  const badRec = ask(proj, { item: 'DM-1', text: 'Pick one?', options: [{ key: 'A', text: 'Opt A' }, { key: 'B', text: 'Opt B' }], rec: 'C' }, { bank: b });
  assert.equal(badRec.ok, false);

  const badItem = ask(proj, { item: 'DM-99', text: 'Pick one?', options: [{ key: 'A', text: 'Opt A' }, { key: 'B', text: 'Opt B' }], rec: 'A' }, { bank: b });
  assert.equal(badItem.ok, false);
});

test('ask: appends with monotonic per-project numbers across items, done, and unattached, and formats compact lines', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));
  put(b, `work/${proj}/backlog/done/item-old-2026-12-01.md`, [
    '---',
    'created: 2026-12-01',
    'key: DM-9',
    'kind: feat',
    'status: done',
    '---',
    '# Old Done',
    '',
    '## Settled',
    '- #4 | 2026-12-01 08:00 | settled:2026-12-01 08:10 | source:chat | rec:A | session:ses-0 | Earlier done?',
    '  - A: Yes',
    '  - B: No',
    '  - answer: A',
    '',
  ].join('\n'));

  const t1 = new Date(2026, 11, 5, 9, 0);
  const r1 = ask(proj, [
    {
      item: 'DM-1',
      text: 'Sửa guard handle?',
      options: [
        { key: 'A', text: 'Bỏ guard — không cần ORCA_TERMINAL_HANDLE' },
        { key: 'B', text: 'Session id — đọc từ payload' },
      ],
      rec: 'A',
    },
    {
      text: 'Unattached question?',
      options: [
        { key: 'A', text: 'Do X — fast' },
        { key: 'B', text: 'Do Y — safe' },
      ],
      rec: 'B',
    },
  ], { bank: b, session: 'ses-1', now: t1 });

  assert.equal(r1.ok, true);
  assert.equal(r1.questions.length, 2);
  assert.equal(r1.questions[0].n, 5);
  assert.equal(r1.questions[1].n, 6);
  assert.equal(formatCompactQuestion(r1.questions[0]), '#5 [DM-1] Sửa guard handle? — A. Bỏ guard ★ / B. Session id');
  assert.equal(formatCompactQuestion(r1.questions[1]), '#6 Unattached question? — A. Do X / B. Do Y ★');

  const r2 = ask(proj, {
    item: 'item-one',
    text: 'Second on item-one?',
    options: [{ key: 'A', text: 'One' }, { key: 'B', text: 'Two' }],
    rec: 'A',
  }, { bank: b, session: 'ses-1', now: new Date(2026, 11, 5, 9, 5) });
  assert.equal(r2.ok, true);
  assert.equal(r2.questions[0].n, 7);

  const itemMd = readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8');
  assert.match(itemMd, /## Questions/);
  assert.match(itemMd, /#5 \|/);
  assert.match(itemMd, /#7 \|/);
  assert.ok(itemMd.indexOf('## Questions') < itemMd.indexOf('## Comments'));
  assert.equal(list(proj, { bank: b }).length, 3);
  assert.equal(listQuestions(proj, { bank: b }).length, 3);
});

test('answer: moves open to settled with comment, handles X skip and blocks later ask until unskip', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  const rAsk = ask(proj, [
    { item: 'DM-1', text: 'First?', options: [{ key: 'A', text: 'Yes — fast' }, { key: 'B', text: 'No' }], rec: 'A' },
    { item: 'DM-1', text: 'Second?', options: [{ key: 'A', text: 'Keep' }, { key: 'B', text: 'Drop' }], rec: 'B' },
  ], { bank: b, session: 'ses-1', now: new Date(2026, 11, 5, 10, 0) });
  assert.equal(rAsk.ok, true);

  const ans1 = answer(proj, 1, 'a', { bank: b, source: 'chat', now: new Date(2026, 11, 5, 10, 5) });
  assert.equal(ans1.ok, true);
  assert.equal(ans1.status, 'settled');
  assert.equal(ans1.answer, 'A');

  const itemAfterAns = readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8');
  assert.match(itemAfterAns, /## Settled[\s\S]*#1[\s\S]*source:chat[\s\S]*answer: A/);
  assert.match(itemAfterAns, /## Comments[\s\S]*2026-12-05 10:05 user:.*#1/);

  const skip2 = answer(proj, 2, 'X', { bank: b, source: 'ui', now: new Date(2026, 11, 5, 10, 6) });
  assert.equal(skip2.ok, true);
  assert.equal(skip2.status, 'skipped');
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 1);

  const blockedAsk = ask(proj, {
    item: 'DM-1',
    text: 'New Q on skipped item?',
    options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }],
    rec: 'A',
  }, { bank: b, session: 'ses-1' });
  assert.equal(blockedAsk.ok, false);
  if (blockedAsk.ok !== false || !blockedAsk.skipped) assert.fail('expected blockedAsk to return skipped questions');
  assert.equal(blockedAsk.skipped.length, 1);
  assert.equal(blockedAsk.skipped[0].n, 2);

  const un = unskip(proj, 'DM-1', { bank: b, session: 'ses-2' });
  assert.equal(un.ok, true);
  assert.equal(un.reopened.length, 1);
  assert.equal(un.reopened[0].n, 2);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 1);
  assert.equal(list(proj, { bank: b, status: 'skipped' }).length, 0);

  const afterUnskip = ask(proj, {
    item: 'DM-1',
    text: 'Allowed now?',
    options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }],
    rec: 'A',
  }, { bank: b, session: 'ses-2' });
  assert.equal(afterUnskip.ok, true);
  assert.equal(afterUnskip.questions[0].n, 3);
});

test('withdraw: moves open question to settled as dispatcher bỏ', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  ask(proj, { item: 'DM-1', text: 'Drop me?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'A' }, { bank: b, session: 'ses-1' });
  const w = withdraw(proj, 1, { bank: b, now: new Date(2026, 11, 5, 11, 0) });
  assert.equal(w.ok, true);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
  const settled = list(proj, { bank: b, status: 'settled' });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].source, 'dispatcher bỏ');
});

test('parseChatAnswers: parses <n><letter>, <n>: text, <n>X and ignores prose', () => {
  assert.deepEqual(parseChatAnswers('12A'), [{ n: 12, answer: 'A' }]);
  assert.deepEqual(parseChatAnswers('12a\n13: dùng Redis\n14x'), [
    { n: 12, answer: 'A' },
    { n: 13, answer: 'dùng Redis' },
    { n: 14, answer: 'X' },
  ]);
  assert.deepEqual(parseChatAnswers('Cứ làm theo đề xuất đi em.'), []);
  assert.deepEqual(parseChatAnswers('12:00 chiều họp nhé, câu 12A hợp lý.'), []);
  assert.deepEqual(parseChatAnswers('12 apples on the table'), []);
  assert.deepEqual(parseChatAnswers(''), []);
});

test('parseChatAnswers: a prompt with any non-answer line settles nothing (numbered list in a multi-line prompt)', () => {
  assert.deepEqual(parseChatAnswers('Steps:\n1: fix the header\n2: run tests\nthanks'), []);
  assert.deepEqual(parseChatAnswers('1A\nthanks'), []);
  assert.deepEqual(parseChatAnswers('1A\n\n2: ok\n'), [{ n: 1, answer: 'A' }, { n: 2, answer: 'ok' }]);
});

test('closeSession and closeSessionFromHook: closes only that session open questions as session đóng and keeps skipped', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));

  ask(proj, [
    { item: 'DM-1', text: 'Open s1?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'A' },
    { item: 'DM-1', text: 'Skip s1?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'A' },
  ], { bank: b, session: 'ses-1' });
  answer(proj, 2, 'X', { bank: b, source: 'chat' });

  ask(proj, { text: 'Open s2?', options: [{ key: 'A', text: 'A' }, { key: 'B', text: 'B' }], rec: 'B' }, { bank: b, session: 'ses-2' });

  const closed = closeSessionFromHook(JSON.stringify({ session_id: 'ses-1', hook_event_name: 'SessionEnd' }), { bank: b });
  assert.equal(closed.closed, 1);

  const open = list(proj, { bank: b, status: 'open' });
  assert.equal(open.length, 1);
  assert.equal(open[0].n, 3);
  assert.equal(open[0].session, 'ses-2');

  const skipped = list(proj, { bank: b, status: 'skipped' });
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].n, 2);

  const settled = list(proj, { bank: b, status: 'settled' });
  assert.equal(settled.length, 1);
  assert.equal(settled[0].n, 1);
  assert.equal(settled[0].source, 'session đóng');

  const badHook = closeSessionFromHook('not json', { bank: b });
  assert.equal(badHook.closed, 0);
  assert.equal(closeSession('', { bank: b }).closed, 0);
});

test('answerQuestion: UI source calls sendFn with dispatcher role address, respects send=false, and closeSession(proj, sid) works', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One' }));
  ask(proj, [
    { item: 'DM-1', text: 'Q1?', options: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }], rec: 'A' },
    { item: 'DM-1', text: 'Q2?', options: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }], rec: 'A' },
    { item: 'DM-1', text: 'Q3?', options: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }], rec: 'A' },
  ], { bank: b, session: 'ses-ui' });

  /** @type {Array<{ to: string, subject: string, body: string }>} */
  const calls = [];
  /** @param {{ to: string, subject: string, body: string }} msg */
  const sendFn = msg => { calls.push(msg); return { ok: true }; };

  const missingRole = answerQuestion(proj, 1, 'A', { source: 'ui', send: true, bank: b, sendFn });
  assert.equal(missingRole.ok, true);
  assert.equal(missingRole.sent, false);
  assert.equal(calls.length, 0);

  put(b, `.cache/roles/${proj}/dispatcher`, 'term-disp-ui\n');
  const noSend = answerQuestion(proj, 2, 'B', { source: 'ui', send: false, bank: b, sendFn });
  assert.equal(noSend.ok, true);
  assert.equal(noSend.sent, false);
  assert.equal(calls.length, 0);

  const sent = answerQuestion(proj, 3, 'A', { source: 'ui', send: true, bank: b, sendFn });
  assert.equal(sent.ok, true);
  assert.equal(sent.sent, true);
  assert.equal(sent.to, 'term-disp-ui');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'term-disp-ui');

  ask(proj, { item: 'DM-1', text: 'Q4?', options: [{ key: 'A', text: 'Yes' }, { key: 'B', text: 'No' }], rec: 'A' }, { bank: b, session: 'ses-ui' });
  const closed = closeSession(proj, 'ses-ui', { bank: b });
  assert.equal(closed.closed, 1);
  assert.equal(list(proj, { bank: b, status: 'open' }).length, 0);
});
