import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sc,
  itemIdOf,
  isBacklogItem,
  isOpenWork,
  rowName,
  workType,
  slugify,
  sumOf,
  topDir,
  refKindLabel,
} from './files.mjs';

test('sc extracts scope segment from bank path', () => {
  assert.equal(sc({ p: 'rules/global/a.md' }), 'global');
  assert.equal(sc({ p: 'knowledge/proj/note.md' }), 'proj');
});

test('itemIdOf strips .md and trailing done-date suffix for done backlog items', () => {
  assert.equal(itemIdOf({ p: 'work/p/backlog/lbf-84.md' }), 'lbf-84');
  assert.equal(itemIdOf({ p: 'work/p/backlog/done/lbf-84-2026-12-05.md' }), 'lbf-84');
  assert.equal(itemIdOf({ p: 'work/p/backlog/done/lbf-84.md' }), 'lbf-84');
});

test('isBacklogItem requires backlog path and defined state', () => {
  assert.equal(isBacklogItem({ p: 'work/p/backlog/a.md', state: 'open' }), true);
  assert.equal(isBacklogItem({ p: 'work/p/backlog/a.md' }), false);
  assert.equal(isBacklogItem({ p: 'work/p/log/a.md', state: 'open' }), false);
});

test('isOpenWork matches active statuses, legacy active states, and drift', () => {
  for (const status of ['running', 'review', 'blocked', 'ready']) {
    assert.equal(isOpenWork({ status }), true, status);
  }
  assert.equal(isOpenWork({ status: 'todo' }), false);
  assert.equal(isOpenWork({ status: 'done' }), false);
  for (const state of ['in review', 'in worktree', 'idle']) {
    assert.equal(isOpenWork({ state }), true, state);
  }
  assert.equal(isOpenWork({ status: 'todo', state: 'in worktree' }), false);
  assert.equal(isOpenWork({ status: 'todo', drift: 'closed PR' }), true);
});

test('rowName formats skill and non-skill paths in flat and nested modes', () => {
  assert.equal(rowName({ p: 'skills/global/foo/SKILL.md' }, false), 'foo');
  assert.equal(rowName({ p: 'skills/global/foo/SKILL.md' }, true), 'skills/global/foo');
  assert.equal(rowName({ p: 'knowledge/p/note.md' }, false), 'note');
  assert.equal(rowName({ p: 'knowledge/p/note.md' }, true), 'knowledge/p/note');
});

test('workType classifies logs, stubs, backlog items, and work doc subtypes', () => {
  for (const t of ['plan', 'draft', 'proposal', 'spec', 'report', 'design', 'eval', 'audit', 'decision']) {
    assert.equal(workType(`work/p/docs/x/2026-11-22-y-${t}.md`), t, t);
  }
  assert.equal(workType('work/p/docs/x/2026-11-22-y-draft.html'), 'draft');
  assert.equal(workType('work/p/docs/x/2026-11-22-notes.md'), 'doc');
  assert.equal(workType('work/p/log/2026-11-22-1000-s.md'), 'log');
  assert.equal(workType('work/p/log/2026-11-22-1000-stub-abc12345.md'), 'stub');
  assert.equal(workType('work/p/backlog/item.md'), 'backlog');
  assert.equal(workType('docs/p/proposals/2026-11-22-x-proposal.md'), '');
});

test('slugify normalizes text and sumOf hides redundant summaries', () => {
  assert.equal(slugify('Hello, World! 123'), 'hello-world-123');
  assert.equal(sumOf({ p: 'knowledge/p/my-note.md', summary: 'My Note' }), '');
  assert.equal(sumOf({ p: 'knowledge/p/my-note.md', summary: 'Different summary' }), 'Different summary');
  assert.equal(sumOf({ p: 'knowledge/p/my-note.md' }), '');
});

test('topDir caps work at 3 segments and docs at 2 segments', () => {
  assert.equal(topDir({ p: 'work/p/log/a.md', dir: 'work/p/log/archive' }), 'work/p/log');
  assert.equal(topDir({ p: 'docs/p/adr/0001.md', dir: 'docs/p/adr' }), 'docs/p');
  assert.equal(topDir({ p: 'knowledge/p/a.md', dir: 'knowledge/p' }), 'knowledge/p');
});

test('refKindLabel splits work logs from other work files', () => {
  assert.equal(refKindLabel('work/p/log/2026-12-05-a.md'), 'work logs');
  assert.equal(refKindLabel('work/p/backlog/a.md'), 'work');
  assert.equal(refKindLabel('knowledge/p/a.md'), 'knowledge');
});
