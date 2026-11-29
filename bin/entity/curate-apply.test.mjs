import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryKind, applyLists } from './curate-apply.mjs';

test('entryKind prefers explicit kind when valid and falls back to target directory', () => {
  assert.equal(entryKind({ kind: 'rule', target: 'skills/g/s.md' }), 'rule');
  assert.equal(entryKind({ kind: 'skill' }), 'skill');
  assert.equal(entryKind({ kind: 'note' }), 'note');
  assert.equal(entryKind({ kind: 'other', target: 'rules/g/a.md' }), 'rule');
  assert.equal(entryKind({ target: 'skills/g/s/SKILL.md' }), 'skill');
  assert.equal(entryKind({ target: 'knowledge/p/k.md' }), 'note');
  assert.equal(entryKind({ target: 'unknown/p/x.md' }), null);
  assert.equal(entryKind(null), null);
});

test('applyLists normalizes both array and object apply.json shapes', () => {
  const arr = [
    { target: 'a', outcome: 'written' },
    { target: 'b', outcome: 'declined' },
    { target: 'c', outcome: 'other' },
    null,
  ];
  assert.deepEqual(applyLists(arr), {
    applied: [{ target: 'a', outcome: 'written' }],
    declined: [{ target: 'b', outcome: 'declined' }],
    vetoed: [],
  });

  assert.deepEqual(applyLists({ applied: ['x'], declined: ['y'], vetoed: ['z'] }), {
    applied: ['x'],
    declined: ['y'],
    vetoed: ['z'],
  });
  assert.deepEqual(applyLists(null), { applied: [], declined: [], vetoed: [] });
});
