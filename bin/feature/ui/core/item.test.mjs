import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstSentence, parseTodo, parseComment, parseItemMarkdown } from './item.mjs';

test('firstSentence splits at sentence boundary >= 24 chars, semicolon, or truncates at 130', () => {
  assert.equal(firstSentence(''), '');
  assert.equal(firstSentence('Extract pure UI modules from serve.html. Then wire tests.'), 'Extract pure UI modules from serve.html.');
  assert.equal(firstSentence('Keep the existing vm harness; inject module exports into ctx'), 'Keep the existing vm harness');
  const long = 'a'.repeat(140);
  assert.equal(firstSentence(long), `${'a'.repeat(127)}…`);
});

test('parseTodo separates main text from trailing Tests: or result: suffix', () => {
  assert.deepEqual(parseTodo('Add unit tests for parser; Tests: item.test.mjs passes'), {
    main: 'Add unit tests for parser',
    short: 'Add unit tests for parser',
    hasMore: false,
    tests: 'Tests: item.test.mjs passes',
  });
  assert.deepEqual(parseTodo('Run full suite result: 42 passed'), {
    main: 'Run full suite',
    short: 'Run full suite',
    hasMore: false,
    tests: 'result: 42 passed',
  });
});

test('parseComment parses timestamped, dated-author, and plain comments with role flags', () => {
  const order = parseComment('- 2026-12-05 06:09 user: Owner order: proceed', 0);
  assert.deepEqual(order, {
    idx: 0,
    date: '2026-12-05',
    time: '06:09',
    author: 'user',
    role: 'user',
    text: 'Owner order: proceed',
    isOrder: true,
    isEvent: false,
    isResult: false,
  });

  const ev = parseComment('- 2026-12-05 07:00 dispatcher: moved to running', 1);
  assert.equal(ev.isEvent, true);
  assert.equal(ev.isResult, false);

  const res = parseComment('- claude 2026-12-05: PR #864 opened, full suite green', 2);
  assert.equal(res.author, 'claude');
  assert.equal(res.date, '2026-12-05');
  assert.equal(res.isResult, true);
});

test('parseItemMarkdown extracts frontmatter, title, intent, parent, todos, notes, and comments', () => {
  const md = [
    '---',
    'key: LBF-84',
    'status: running',
    '---',
    '# Bank UI module split',
    'Intent: split serve.html into native ES modules',
    'Parent: LBF-80',
    'Todo:',
    '- [x] PR1: CSS split',
    '- [ ] PR2: pure modules',
    '## Notes',
    '### Scope',
    '- Pure refactor only',
    '## Comments',
    '- 2026-12-05 08:00 user: go ahead',
  ].join('\n');

  assert.deepEqual(parseItemMarkdown(md), {
    fm: { key: 'LBF-84', status: 'running' },
    title: 'Bank UI module split',
    intent: 'split serve.html into native ES modules',
    parent: 'LBF-80',
    todos: [
      { done: true, text: 'PR1: CSS split' },
      { done: false, text: 'PR2: pure modules' },
    ],
    notes: ['### Scope', 'Pure refactor only'],
    comments: ['- 2026-12-05 08:00 user: go ahead'],
  });
});
