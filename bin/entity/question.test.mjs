import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, put } from '../testkit.mjs';
import { parseBlock, syncQuestions, listQuestions } from './question.mjs';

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

test('parseBlock: parses refs, keys, continuation lines, header without colon, block end, and no block', () => {
  const reply = [
    'Đã xử lý xong phần chuẩn bị.',
    '',
    'Cần anh quyết:',
    '1. [LBF-51] Có nên giữ cache cũ hay',
    '   xoá luôn khi migrate?',
    '   Đề xuất: Xoá luôn khi migrate',
    '',
    '2. [fix-auth] Có cần thêm flag --force không?',
    '   Đề xuất: Không cần',
    '3. Đặt tên command là gì?',
    '   Đề xuất: questions-hook',
    'Ngoài ra em đã chạy test xong.',
    '4. Không thuộc block này',
  ].join('\n');

  assert.deepEqual(parseBlock(reply), [
    { ref: 'LBF-51', text: 'Có nên giữ cache cũ hay xoá luôn khi migrate?', rec: 'Xoá luôn khi migrate' },
    { ref: 'fix-auth', text: 'Có cần thêm flag --force không?', rec: 'Không cần' },
    { ref: '', text: 'Đặt tên command là gì?', rec: 'questions-hook' },
  ]);

  assert.deepEqual(parseBlock('Cần anh quyết\n1. Câu hỏi không dấu hai chấm\n   Đề xuất: Chọn A'), [
    { ref: '', text: 'Câu hỏi không dấu hai chấm', rec: 'Chọn A' },
  ]);

  assert.deepEqual(parseBlock('Chỉ là trả lời bình thường, không có câu hỏi.'), []);
});

test('syncQuestions: add, keep time on normalized match, update rec, remove answered, unattached, done untouched, no-block no-op', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-one.md`, itemContent({ key: 'DM-1', title: 'Item One', withComments: true }));
  put(b, `work/${proj}/backlog/item-two.md`, itemContent({ key: 'DM-2', title: 'Item Two', withComments: false }));
  const doneFile = `work/${proj}/backlog/done/item-done-2026-12-01.md`;
  const doneBefore = itemContent({ key: 'DM-9', title: 'Done Item', withComments: true });
  put(b, doneFile, doneBefore);

  const t1 = new Date(2026, 11, 2, 9, 15);
  syncQuestions(proj, [
    { ref: 'DM-1', text: 'Câu hỏi | số 1\nchi tiết?', rec: 'Phương án A' },
    { ref: 'item-two', text: 'Câu hỏi số 2?', rec: 'Phương án B' },
    { ref: 'DM-9', text: 'Câu hỏi vào done item?', rec: 'Không sửa done' },
    { ref: '', text: 'Câu hỏi chung?', rec: 'Phương án C' },
  ], { bank: b, now: t1 });

  const oneAfter1 = readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8');
  assert.match(oneAfter1, /## Questions\n- 2026-12-02 09:15 \| Câu hỏi \/ số 1 chi tiết\? \| Đề xuất: Phương án A\n\n?## Comments/);
  assert.ok(oneAfter1.indexOf('## Questions') < oneAfter1.indexOf('## Comments'));

  const twoAfter1 = readFileSync(join(b, `work/${proj}/backlog/item-two.md`), 'utf8');
  assert.match(twoAfter1, /## Questions\n- 2026-12-02 09:15 \| Câu hỏi số 2\? \| Đề xuất: Phương án B/);

  assert.equal(readFileSync(join(b, doneFile), 'utf8'), doneBefore);

  const qFile = join(b, `work/${proj}/questions.md`);
  assert.equal(existsSync(qFile), true);
  const qContent1 = readFileSync(qFile, 'utf8');
  assert.match(qContent1, /^# Questions\n/);
  assert.match(qContent1, /- 2026-12-02 09:15 \| Câu hỏi vào done item\? \| Đề xuất: Không sửa done/);
  assert.match(qContent1, /- 2026-12-02 09:15 \| Câu hỏi chung\? \| Đề xuất: Phương án C/);

  // No-block sync is a no-op
  syncQuestions(proj, [], { bank: b, now: new Date(2026, 11, 2, 10, 0) });
  assert.equal(readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8'), oneAfter1);

  // Second sync: item-one kept (different case/whitespace, updated rec), item-two removed (answered), new unattached added
  const t2 = new Date(2026, 11, 2, 11, 30);
  syncQuestions(proj, [
    { ref: 'DM-1', text: 'câu hỏi | số 1   chi tiết?', rec: 'Phương án A2' },
    { ref: '', text: 'Câu hỏi mới?', rec: 'Phương án D' },
  ], { bank: b, now: t2 });

  const oneAfter2 = readFileSync(join(b, `work/${proj}/backlog/item-one.md`), 'utf8');
  assert.match(oneAfter2, /- 2026-12-02 09:15 \| Câu hỏi \/ số 1 chi tiết\? \| Đề xuất: Phương án A2|- 2026-12-02 09:15 \| câu hỏi \/ số 1 chi tiết\? \| Đề xuất: Phương án A2/);
  assert.doesNotMatch(oneAfter2, /Phương án A\n/);

  const twoAfter2 = readFileSync(join(b, `work/${proj}/backlog/item-two.md`), 'utf8');
  assert.doesNotMatch(twoAfter2, /## Questions/);

  const qContent2 = readFileSync(qFile, 'utf8');
  assert.doesNotMatch(qContent2, /Câu hỏi chung/);
  assert.match(qContent2, /- 2026-12-02 11:30 \| Câu hỏi mới\? \| Đề xuất: Phương án D/);
});

test('listQuestions: returns item and unattached questions sorted oldest first', () => {
  const b = mkbank();
  const proj = 'demo';
  put(b, `work/${proj}/backlog/item-a.md`, itemContent({ key: 'DM-1', title: 'Alpha' }));
  put(b, `work/${proj}/backlog/done/item-z-2026-12-01.md`, [
    '---',
    'created: 2026-12-01',
    'key: DM-9',
    'kind: feat',
    'status: done',
    '---',
    '# Done Alpha',
    '## Questions',
    '- 2026-12-01 08:00 | Old done q | Đề xuất: Ignored',
    '',
  ].join('\n'));

  syncQuestions(proj, [
    { ref: '', text: 'Second unattached', rec: 'R2' },
  ], { bank: b, now: new Date(2026, 11, 2, 10, 0) });

  syncQuestions(proj, [
    { ref: 'DM-1', text: 'Second attached', rec: 'R1' },
    { ref: '', text: 'Second unattached', rec: 'R2' },
  ], { bank: b, now: new Date(2026, 11, 2, 11, 0) });

  const list = listQuestions(proj, { bank: b });
  assert.deepEqual(list, [
    { proj, item: '', key: '', title: '', at: '2026-12-02 10:00', text: 'Second unattached', rec: 'R2' },
    { proj, item: 'item-a', key: 'DM-1', title: 'Alpha', at: '2026-12-02 11:00', text: 'Second attached', rec: 'R1' },
  ]);
});
