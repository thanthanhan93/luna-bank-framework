import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../../../infra/time.mjs';
import {
  hasHighQuota,
  formatQuotaReset,
  questionAge,
  buildQuestionItemGroups,
  tokenizeChipText,
  groupDrawerComments,
} from './kanban.mjs';

test('hasHighQuota detects >=90% rounded slots and ignores error rows', () => {
  assert.equal(hasHighQuota(null), false);
  assert.equal(hasHighQuota({ rows: [] }), false);
  assert.equal(hasHighQuota({ rows: [{ session: { usedPercent: 89.4 }, weekly: { usedPercent: 10 } }] }), false);
  assert.equal(hasHighQuota({ rows: [{ session: { usedPercent: 89.6 }, weekly: { usedPercent: 10 } }] }), true);
  assert.equal(hasHighQuota({ rows: [{ session: { usedPercent: 10 }, weekly: { usedPercent: 90 } }] }), true);
  assert.equal(hasHighQuota({ rows: [{ error: 'broken', session: { usedPercent: 99 }, weekly: null }] }), false);
});

test('formatQuotaReset formats past, minute, hour, and day deltas relative to now', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatQuotaReset('', now), '');
  assert.equal(formatQuotaReset('not-a-date', now), '');
  assert.equal(formatQuotaReset(new Date(now - 1000).toISOString(), now), 'now');
  assert.equal(formatQuotaReset(new Date(now + 20_000).toISOString(), now), 'in 1m');
  assert.equal(formatQuotaReset(new Date(now + 15 * 60_000).toISOString(), now), 'in 15m');
  assert.equal(formatQuotaReset(new Date(now + 2 * 3_600_000).toISOString(), now), 'in 2h');
  assert.equal(formatQuotaReset(new Date(now + 2 * 3_600_000 + 30 * 60_000).toISOString(), now), 'in 2h 30m');
  assert.equal(formatQuotaReset(new Date(now + 2 * 86_400_000).toISOString(), now), 'in 2d');
  assert.equal(formatQuotaReset(new Date(now + 2 * 86_400_000 + 5 * 3_600_000).toISOString(), now), 'in 2d 5h');
});

test('questionAge formats space-separated timestamps and falls back to raw text when unparseable', () => {
  assert.equal(questionAge('', 1_700_000_000_000), '');
  assert.equal(questionAge('bad-ts', 1_700_000_000_000), 'bad-ts');
  const d = today();
  const baseMs = new Date(`${d}T10:00`).getTime();
  assert.equal(questionAge(`${d} 10:00`, baseMs + 45 * 60_000), '45m');
  assert.equal(questionAge(`${d} 10:00`, baseMs + 3 * 3_600_000), '3h');
});

test('buildQuestionItemGroups groups by item, sorts oldest-first within and across groups, and puts unattached last on ties', () => {
  const d1 = today(new Date(Date.now() - 3 * 86_400_000));
  const d2 = today(new Date(Date.now() - 2 * 86_400_000));
  const groups = buildQuestionItemGroups([
    { proj: 'alpha', item: 'a-one', key: 'ALP-1', title: 'Alpha One', at: `${d2} 12:00`, text: 'Newer' },
    { proj: 'alpha', item: '', key: '', title: '', at: `${d1} 08:00`, text: 'Unattached' },
    { proj: 'alpha', item: 'a-two', key: '', title: 'Alpha Two', at: `${d2} 09:00`, text: 'Fallback id' },
    { proj: 'alpha', item: 'a-one', key: 'ALP-1', title: 'Alpha One', at: `${d1} 08:00`, text: 'Older' },
  ]);
  assert.deepEqual(groups.map((g) => g.hdrText), ['ALP-1 · Alpha One', 'không gắn item', 'a-two']);
  assert.deepEqual(groups[0].qs.map((q) => q.text), ['Older', 'Newer']);
});

test('tokenizeChipText splits inline code, PR refs, LBF keys, ctx ids, and plain text in order', () => {
  assert.deepEqual(
    tokenizeChipText('See `bin/x.mjs` on PR #845 and ctx_84b5530faf66 for LBF-68.'),
    [
      { kind: 'text', value: 'See ' },
      { kind: 'code', value: 'bin/x.mjs' },
      { kind: 'text', value: ' on ' },
      { kind: 'pr', value: 'PR #845' },
      { kind: 'text', value: ' and ' },
      { kind: 'ctx', value: 'ctx_84b5530faf66' },
      { kind: 'text', value: ' for ' },
      { kind: 'ref', value: 'LBF-68' },
      { kind: 'text', value: '.' },
    ],
  );
  assert.deepEqual(tokenizeChipText('plain text'), [{ kind: 'text', value: 'plain text' }]);
});

test('groupDrawerComments extracts latest owner order, authors, ordering, and day groups', () => {
  const comments = [
    '- 2026-12-03 14:25 dispatcher: assignee claude-lead',
    '- 2026-12-03 19:00 dispatcher: Owner order 2026-12-03: HOLD merge',
    '- 2026-12-05 00:25 user: work the Reviewer part now',
  ];
  const newestAll = groupDrawerComments(comments, 'all', 'newest');
  assert.equal(newestAll.totalCount, 3);
  assert.equal(newestAll.latestOrder?.text, 'work the Reviewer part now');
  assert.deepEqual(newestAll.authors, ['all', 'dispatcher', 'user']);
  assert.deepEqual(newestAll.groups.map((g) => g.date), ['2026-12-05', '2026-12-03']);
  assert.equal(newestAll.groups[1].items[0].time, '19:00');

  const oldestDisp = groupDrawerComments(comments, 'dispatcher', 'oldest');
  assert.equal(oldestDisp.totalCount, 3);
  assert.deepEqual(oldestDisp.groups.map((g) => g.date), ['2026-12-03']);
  assert.deepEqual(oldestDisp.groups[0].items.map((c) => c.time), ['14:25', '19:00']);
});
