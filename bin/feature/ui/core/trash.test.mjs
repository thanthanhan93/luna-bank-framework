import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupTrash } from './trash.mjs';

test('groupTrash groups entries by kind in canonical order and sorts unknown kinds alphabetically', () => {
  const entries = [
    { id: '1', p: 'zebra/a.md' },
    { id: '2', p: 'skills/global/s/SKILL.md' },
    { id: '3', p: 'alpha/b.md' },
    { id: '4', p: 'docs/p/d.md' },
    { id: '5', p: 'work/p/w.md' },
    { id: '6', p: 'knowledge/p/k2.md' },
    { id: '7', p: 'rules/global/r.md' },
    { id: '8', p: 'knowledge/p/k1.md' },
    { id: '9', p: '' },
  ];
  const groups = groupTrash(entries);
  assert.deepEqual(
    groups.map((g) => g.kind),
    ['rules', 'knowledge', 'work', 'docs', 'skills', 'alpha', 'other', 'zebra'],
  );
  assert.deepEqual(groups[1].items.map((x) => x.id), ['6', '8']);
});

test('groupTrash returns empty array for empty input', () => {
  assert.deepEqual(groupTrash([]), []);
});
