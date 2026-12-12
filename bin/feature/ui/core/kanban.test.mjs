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
  isRecentDone,
  workerIcon,
  pad2,
  formatLocalHHMM,
  formatDoneFinish,
  finishSortMs,
  groupDoneItems,
  ghStaleAge,
  workerRowResult,
  kanbanStorageKey,
  defaultKanbanState,
  serializeKanbanState,
  parseKanbanState,
  shouldNarrowSidebar,
  isColRail,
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

test('isRecentDone keeps items within 14 days via doneDate or mtime and rejects older or invalid dates', () => {
  const dToday = today();
  const d14 = today(new Date(Date.now() - 14 * 864e5));
  const d15 = today(new Date(Date.now() - 15 * 864e5));
  assert.equal(isRecentDone({ doneDate: dToday }), true);
  assert.equal(isRecentDone({ mtime: d14 }), true);
  assert.equal(isRecentDone({ doneDate: d15 }), false);
  assert.equal(isRecentDone({ doneDate: 'bad', mtime: dToday }), false);
  assert.equal(isRecentDone({}), false);
});

test('workerIcon and workerRowResult map worker states to display icon, label, and class', () => {
  assert.equal(workerIcon('succeeded'), '\u2714');
  assert.equal(workerIcon('failed'), '\u2716');
  assert.equal(workerIcon('stopped'), '\u2716');
  assert.equal(workerIcon('running'), '\u25cf');

  assert.deepEqual(workerRowResult({ state: 'succeeded' }), { text: '\u2713 ok', cls: 'w-ok' });
  assert.deepEqual(workerRowResult({ state: 'failed' }), { text: '\u2717 failed', cls: 'w-fail' });
  assert.deepEqual(workerRowResult({ state: 'stopped' }), { text: '\u2717 stopped', cls: 'w-fail' });
  assert.deepEqual(workerRowResult({ state: 'live' }), { text: '\u25cf live', cls: 'w-run' });
  assert.deepEqual(workerRowResult({}), { text: '\u25cf running', cls: 'w-run' });
});

test('pad2, formatLocalHHMM, formatDoneFinish, and finishSortMs format local times and sort timestamps', () => {
  assert.equal(pad2(3), '03');
  assert.equal(pad2(12), '12');

  const iso = '2026-12-05T08:07:00.000Z';
  const d = new Date(iso);
  const expectedHHMM = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const expectedMMDD = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  assert.equal(formatLocalHHMM(iso), expectedHHMM);
  assert.equal(formatLocalHHMM(''), '');
  assert.equal(formatLocalHHMM('not-a-date'), '');

  assert.deepEqual(formatDoneFinish(null), { short: '', mmdd: '' });
  assert.deepEqual(formatDoneFinish({ finishedAt: '2026-12-03', finishedDateOnly: true }), { short: '12-03', mmdd: '12-03' });
  assert.deepEqual(formatDoneFinish({ finishedAt: '2026-12-03T10:00:00.000Z', finishedDateOnly: true }), { short: '12-03', mmdd: '12-03' });
  assert.deepEqual(formatDoneFinish({ finishedAt: iso, finishedDateOnly: false }), { short: `${expectedMMDD} ${expectedHHMM}`, mmdd: expectedMMDD });
  assert.deepEqual(formatDoneFinish({ finishedAt: '2026-12-05-ish' }), { short: '12-05', mmdd: '12-05' });

  assert.equal(finishSortMs({ finishedAt: iso, finishedDateOnly: false }), Date.parse(iso));
  assert.equal(finishSortMs({ finishedAt: '2026-12-03', finishedDateOnly: true }), new Date(2026, 11, 3).getTime());
  assert.equal(finishSortMs({}), 0);
});

test('groupDoneItems groups by parent finish, uses newest child when parent is open, and sorts groups newest first', () => {
  const grouped = groupDoneItems([
    { id: 'c1', parent: 'p-open', finishedAt: '2026-12-05T04:00:00.000Z', finishedDateOnly: false },
    { id: 'c2', parent: 'p-open', finishedAt: '2026-12-05T06:00:00.000Z', finishedDateOnly: false },
    { id: 'solo', parent: '', finishedAt: '2026-12-05T05:00:00.000Z', finishedDateOnly: false },
    { id: 'c3', parent: 'p-closed', finishedAt: '2026-12-04T10:00:00.000Z', finishedDateOnly: false },
    { id: 'p-closed', parent: '', finishedAt: '2026-12-05T07:00:00.000Z', finishedDateOnly: false },
    { p: 'work/p/backlog/done/from-path-2026-12-01.md', finishedAt: '2026-12-01', finishedDateOnly: true },
  ], new Set(['p-open']));
  assert.deepEqual(
    grouped.map((g) => ({ key: g.key, parentOpen: g.parentOpen, ids: g.items.map((x) => x.id ?? x.p) })),
    [
      { key: 'p-closed', parentOpen: false, ids: ['p-closed'] },
      { key: 'p-closed', parentOpen: false, ids: ['c3'] },
      { key: 'p-open', parentOpen: true, ids: ['c2', 'c1'] },
      { key: 'solo', parentOpen: false, ids: ['solo'] },
      { key: 'from-path', parentOpen: false, ids: ['work/p/backlog/done/from-path-2026-12-01.md'] },
    ],
  );
});

test('ghStaleAge prefers concrete age over unknown and returns empty string when absent', () => {
  assert.equal(ghStaleAge([{ flags: [] }, { flags: ['other'] }]), '');
  assert.equal(ghStaleAge([{ flags: ['gh as of unknown'] }]), 'unknown');
  assert.equal(ghStaleAge([{ flags: ['gh as of unknown'] }, { flags: ['gh as of 2h'] }]), '2h');
});

test('kanbanStorageKey, serializeKanbanState, and parseKanbanState round-trip valid fields and drop invalid values', () => {
  assert.equal(kanbanStorageKey('/tmp/bank'), 'bank-ui-kanban:/tmp/bank');
  const defaults = defaultKanbanState();
  assert.deepEqual(defaults, { cols: {}, hiddenCols: [], view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: '', tags: [], sidebarOpen: false, sidebarTab: 'questions' });
  assert.deepEqual(parseKanbanState(null), defaults);
  assert.deepEqual(parseKanbanState('{bad json'), defaults);

  const custom = {
    cols: { triage: false, done: true, bogus: true, ready: 'yes' },
    view: 'columns',
    swimBy: 'tag',
    collapsed: { 'parent:a': true, 'parent:b': false, 'tag:x': 'yes' },
    parent: 'LBF-10',
    tags: ['audit', 7, 'ui'],
    sidebarOpen: true,
    sidebarTab: 'quota',
  };
  assert.deepEqual(parseKanbanState(JSON.stringify(custom)), {
    cols: { triage: false, done: true },
    hiddenCols: [],
    view: 'columns',
    swimBy: 'tag',
    collapsed: { 'parent:a': true, 'parent:b': false },
    parent: 'LBF-10',
    tags: ['audit', 'ui'],
    sidebarOpen: true,
    sidebarTab: 'quota',
  });
  const state = { cols: { todo: true }, hiddenCols: ['review', 'blocked'], view: 'swimlane', swimBy: 'parent', collapsed: { 'parent:': true }, parent: 'alpha', tags: ['audit'], sidebarOpen: true, sidebarTab: 'quota' };
  assert.deepEqual(parseKanbanState(serializeKanbanState(/** @type {any} */ (state))), state);
});

test('parseKanbanState hiddenCols drops unknown states and duplicates, ignores non-arrays, and treats all hidden as none hidden', () => {
  const parse = (/** @type {unknown} */ hiddenCols) => parseKanbanState(JSON.stringify({ hiddenCols })).hiddenCols;
  assert.deepEqual(parse(['done', 'bogus', 'done', 7, 'review']), ['review', 'done']);
  assert.deepEqual(parse('done'), []);
  assert.deepEqual(parse(['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']), []);
  assert.deepEqual(parseKanbanState(JSON.stringify({})).hiddenCols, []);
});

test('parseKanbanState reads state saved before the swimlane board: first open is swimlane, retired group and stale keys are ignored and dropped on the next save', () => {
  const saved = JSON.stringify({ cols: { ready: true }, group: 'none', parent: 'alpha', stale: true, sidebarOpen: true, sidebarTab: 'quota' });
  const state = parseKanbanState(saved);
  assert.deepEqual(state, { cols: { ready: true }, hiddenCols: [], view: 'swimlane', swimBy: 'parent', collapsed: {}, parent: 'alpha', tags: [], sidebarOpen: true, sidebarTab: 'quota' });
  const rewritten = JSON.parse(serializeKanbanState(state));
  assert.equal('group' in rewritten, false);
  assert.equal('stale' in rewritten, false);
});

test('shouldNarrowSidebar and isColRail handle narrow sidebar folding and explicit vs default rail states', () => {
  assert.equal(shouldNarrowSidebar(false, 1200), false);
  assert.equal(shouldNarrowSidebar(true, undefined), false);
  assert.equal(shouldNarrowSidebar(true, 1600), false);
  assert.equal(shouldNarrowSidebar(true, 1599), true);

  assert.equal(isColRail('triage', 3, {}, false), true);
  assert.equal(isColRail('done', 2, {}, false), true);
  assert.equal(isColRail('ready', 0, {}, false), true);
  assert.equal(isColRail('ready', 2, {}, false), false);
  assert.equal(isColRail('triage', 3, { triage: false }, false), false);
  assert.equal(isColRail('ready', 2, { ready: true }, false), true);
  assert.equal(isColRail('triage', 3, { triage: false }, true), true);
  assert.equal(isColRail('done', 3, { done: false }, true), true);
  assert.equal(isColRail('ready', 3, { ready: false }, true), false);
});
