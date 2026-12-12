import { test } from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../../../infra/time.mjs';
import { COLORS } from '../../../entity/backlog.mjs';
import { COLOR_HUES, hueOfColor, normalizeTag, groupIndex, parentLanes, tagLanes, isLaneCollapsed, filterBoard, parentChips, allTags, withinDoneWindow } from './kanban-lanes.mjs';

const recent = today(new Date(Date.now() - 2 * 86_400_000));
const old = today(new Date(Date.now() - 30 * 86_400_000));
/** @param {string} id @param {string} status @param {Record<string, any>} [more] */
const open = (id, status, more = {}) => ({ p: `work/a/backlog/${id}.md`, dir: 'work/a/backlog', status, state: 'open', title: id, ...more });
/** @param {string} id @param {string} date @param {Record<string, any>} [more] */
const done = (id, date, more = {}) => ({ p: `work/a/backlog/done/${id}-${date}.md`, dir: 'work/a/backlog/done', status: 'done', state: 'done', doneDate: date, title: id, ...more });

const FILES = [
  open('lbf-1-alpha', 'ready', { key: 'LBF-1', title: 'Alpha', color: 'teal', tags: ['audit'] }),
  open('a-kid', 'running', { parent: 'lbf-1-alpha', tags: ['audit', 'ui'] }),
  done('a-done', recent, { parent: 'lbf-1-alpha' }),
  done('lbf-2-beta', recent, { key: 'LBF-2', title: 'Beta', color: 'rose' }),
  open('b-kid', 'todo', { parent: 'lbf-2-beta' }),
  done('lbf-3-gamma', recent, { key: 'LBF-3', title: 'Gamma', color: 'sky' }),
  done('g-kid', recent, { parent: 'lbf-3-gamma' }),
  done('g-old', old, { parent: 'lbf-3-gamma' }),
  open('loose', 'ready'),
  done('loose-done', recent),
];

test('every colour the backlog can store has a hue, and an unknown colour has none', () => {
  assert.deepEqual(Object.keys(COLOR_HUES).sort(), [...COLORS].sort());
  assert.equal(hueOfColor('teal'), COLOR_HUES.teal);
  assert.equal(hueOfColor(''), null);
  assert.equal(hueOfColor('toString'), null);
  assert.equal(hueOfColor(undefined), null);
});

test('normalizeTag lowercases and joins words with a hyphen', () => {
  assert.equal(normalizeTag('  Needs Review '), 'needs-review');
});

test('groupIndex: a child belongs to its parent, a parent with children to itself, colour and progress come from the parent', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const by = (/** @type {string} */ id) => /** @type {any} */ (FILES.find((f) => f.p.includes(`/${id}`)));
  assert.equal(idx.groupOf(by('a-kid')), 'lbf-1-alpha');
  assert.equal(idx.groupOf(by('lbf-1-alpha')), 'lbf-1-alpha');
  assert.equal(idx.groupOf(by('loose')), '');
  assert.equal(idx.hueOf(by('a-kid')), COLOR_HUES.teal);
  assert.equal(idx.hueOf(by('loose')), null);
  assert.deepEqual(idx.progress('lbf-1-alpha'), { done: 1, total: 2 });
  assert.deepEqual(idx.progress('lbf-3-gamma'), { done: 2, total: 2 });
  assert.equal(idx.hasOpen('lbf-2-beta'), true, 'a done parent with an open child has open work');
  assert.equal(idx.hasOpen('lbf-3-gamma'), false);
  assert.equal(idx.isParent(by('lbf-1-alpha')), true);
  assert.equal(idx.isParent(by('a-kid')), false);
});

test('groupIndex: a group whose parent item is gone has no hue even when a child has a colour', () => {
  const idx = groupIndex(/** @type {any} */ ([open('c1', 'ready', { parent: 'ghost', color: 'amber' }), open('c2', 'ready', { parent: 'ghost' })]));
  assert.equal(idx.hueOfGroup('ghost'), null);
  assert.equal(idx.parentOf('ghost'), undefined);
});

test('groupIndex: a parent without colour yields no hue despite a coloured child; a parent colour wins over its children', () => {
  const idx = groupIndex(/** @type {any} */ ([
    open('p1', 'ready', { color: undefined }),
    open('c1', 'ready', { parent: 'p1', color: 'amber' }),
    open('p2', 'ready', { color: 'teal' }),
    open('c2', 'ready', { parent: 'p2', color: 'rose' }),
  ]));
  assert.equal(idx.hueOfGroup('p1'), null);
  assert.equal(idx.hueOfGroup('p2'), COLOR_HUES.teal);
});

test('parentLanes: open parents first, then done parents with an open child, then no parent; closed groups and no-parent done sit apart', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const list = /** @type {any[]} */ (withinDoneWindow(/** @type {any} */ (FILES), false));
  const { open: o, closed } = parentLanes(list, idx);
  assert.deepEqual(o.map((l) => l.id), ['parent:lbf-1-alpha', 'parent:lbf-2-beta', 'parent:']);
  assert.deepEqual(closed.map((l) => l.id), ['parent:lbf-3-gamma', 'parent:-done']);
  assert.deepEqual(o.map((l) => l.label), ['LBF-1 · Alpha', 'LBF-2 · Beta', 'no parent']);
  assert.equal(o[1].parentDone, true);
  assert.deepEqual(o[0].progress, { done: 1, total: 2 });
  assert.equal(o[0].counts.running, 1);
  assert.equal(o[0].counts.done, 1);
  assert.equal(o[0].hue, COLOR_HUES.teal);
  assert.equal(o[2].items.length, 1, 'the no-parent open lane holds only open items');
  assert.equal(closed[0].items.length, 2, 'the 30-day-old child is outside the done window');
  assert.equal(closed[0].closed && closed[1].closed, true);
  assert.equal(closed[0].hue, COLOR_HUES.sky);
  assert.deepEqual(closed[1].items.map((f) => f.title), ['loose-done']);
});

test('parentLanes: showing all done brings the old child back into the closed group', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const { closed } = parentLanes(/** @type {any[]} */ (withinDoneWindow(/** @type {any} */ (FILES), true)), idx);
  assert.equal(closed[0].items.length, 3);
});

test('parentLanes: no lane for a group with nothing in the list, none for an empty no-parent set', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const onlyBeta = /** @type {any[]} */ (FILES.filter((f) => f.p.includes('b-kid')));
  const { open: o, closed } = parentLanes(onlyBeta, idx);
  assert.deepEqual(o.map((l) => l.id), ['parent:lbf-2-beta']);
  assert.deepEqual(closed, []);
});

test('tagLanes: one lane per tag, an item sits in each of its tags, untagged items land in no tag', () => {
  const { open: o, closed } = tagLanes(/** @type {any[]} */ (FILES));
  assert.deepEqual(o.map((l) => l.id), ['tag:audit', 'tag:ui', 'tag:']);
  assert.deepEqual(o[0].items.map((f) => f.title), ['Alpha', 'a-kid']);
  assert.deepEqual(o[1].items.map((f) => f.title), ['a-kid']);
  assert.equal(o[2].items.length, 8, '10 items minus the 2 tagged');
  assert.equal(o[2].label, 'no tag');
  assert.deepEqual(closed, []);
});

test('isLaneCollapsed: closed lanes start collapsed, a saved choice wins either way', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const { open: o, closed } = parentLanes(/** @type {any[]} */ (withinDoneWindow(/** @type {any} */ (FILES), false)), idx);
  assert.equal(isLaneCollapsed(o[0], {}), false);
  assert.equal(isLaneCollapsed(closed[0], {}), true);
  assert.equal(isLaneCollapsed(o[0], { [o[0].id]: true }), true);
  assert.equal(isLaneCollapsed(closed[0], { [closed[0].id]: false }), false);
});

test('filterBoard keeps items of the chosen parent group (the parent card too) and of any chosen tag', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  const list = /** @type {any[]} */ (FILES);
  assert.deepEqual(filterBoard(list, { parent: 'lbf-1-alpha', tags: [] }, idx).map((f) => f.title), ['Alpha', 'a-kid', 'a-done']);
  assert.deepEqual(filterBoard(list, { parent: '', tags: ['ui'] }, idx).map((f) => f.title), ['a-kid']);
  assert.deepEqual(filterBoard(list, { parent: 'lbf-1-alpha', tags: ['ui'] }, idx).map((f) => f.title), ['a-kid']);
  assert.equal(filterBoard(list, { parent: '', tags: [] }, idx).length, list.length);
});

test('parentChips lists parents with open work, coloured; allTags lists each tag once', () => {
  const idx = groupIndex(/** @type {any} */ (FILES));
  assert.deepEqual(parentChips(/** @type {any[]} */ (FILES), idx), [
    { group: 'lbf-1-alpha', label: 'LBF-1', hue: COLOR_HUES.teal },
    { group: 'lbf-2-beta', label: 'LBF-2', hue: COLOR_HUES.rose },
  ]);
  assert.deepEqual(allTags(/** @type {any[]} */ (FILES)), ['audit', 'ui']);
});
