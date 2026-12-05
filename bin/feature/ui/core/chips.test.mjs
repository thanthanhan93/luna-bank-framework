import { test } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Record<string, unknown>} */ (globalThis).document = {
  /** @param {string} tag */
  createElement: (tag) => ({ tagName: tag.toUpperCase(), textContent: '', className: '' }),
};

const { chip, KANBAN_STATES, itemStateOf, flagChips, stateChips } = await import('./chips.mjs');

test('KANBAN_STATES lists the seven columns in board order', () => {
  assert.deepEqual(KANBAN_STATES, ['triage', 'todo', 'ready', 'running', 'review', 'blocked', 'done']);
});

test('chip creates a span with chip base class and optional extra class', () => {
  const plain = chip('alpha');
  assert.equal(plain.tagName, 'SPAN');
  assert.equal(plain.textContent, 'alpha');
  assert.equal(plain.className, 'chip ');

  const styled = chip('beta', 'chip-running');
  assert.equal(styled.className, 'chip chip-running');
});

test('itemStateOf returns valid kanban status and defaults unknown/missing to triage', () => {
  for (const st of KANBAN_STATES) assert.equal(itemStateOf({ status: st }), st);
  assert.equal(itemStateOf({ status: 'unknown' }), 'triage');
  assert.equal(itemStateOf({}), 'triage');
});

test('flagChips maps gh as of and colon-prefixed flags to chip classes', () => {
  const chips = flagChips({ flags: ['gh as of 2026-12-01', 'stale:3d'] });
  assert.deepEqual(
    chips.map((c) => [c.className, c.textContent]),
    [
      ['chip chip-gh-stale', 'gh as of 2026-12-01'],
      ['chip chip-stale', 'stale:3d'],
    ],
  );
  assert.deepEqual(flagChips({}), []);
});

test('stateChips renders status (with PR when not done), assignee, waits-on, drift, and flags', () => {
  const open = stateChips({
    status: 'review',
    pr: 42,
    assignee: 'claude',
    waitsOn: 'LBF-1',
    drift: 'closed PR',
    flags: ['gh as of 2026-12-01'],
  });
  assert.deepEqual(
    open.map((c) => [c.className, c.textContent]),
    [
      ['chip chip-review', 'review PR 42'],
      ['chip chip-assignee', '@claude'],
      ['chip chip-waits-on', 'waits-on: LBF-1'],
      ['chip chip-drift', 'drift: closed PR'],
      ['chip chip-gh-stale', 'gh as of 2026-12-01'],
    ],
  );

  const done = stateChips({ state: 'done', pr: 99 });
  assert.deepEqual(done.map((c) => [c.className, c.textContent]), [['chip chip-done', 'done']]);

  const fallbackOpen = stateChips({});
  assert.deepEqual(fallbackOpen.map((c) => [c.className, c.textContent]), [['chip chip-open', 'open']]);
});
