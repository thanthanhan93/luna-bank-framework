import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkbank, putGuard, putSignals } from '../testkit.mjs';
import { readGuards, EFFECTS } from './guard.mjs';
import { readSignals } from './guard-signal.mjs';
import { today } from '../infra/time.mjs';
import { SILENT, eventsOf, clisOf, findGuard, tally, byVersion } from './guard-view.mjs';
import * as view from './guard-view.mjs';

test('guard-view exports only the list and show read model', () => {
  assert.deepEqual(Object.keys(view).sort(), ['SILENT', 'byVersion', 'clisOf', 'eventsOf', 'findGuard', 'tally']);
});

const NOW = new Date('2026-11-02T10:00:00Z');
const at = min => new Date(NOW.getTime() + min * 60000);
const bank = () => mkbank();
const rec = (guard, kind, extra = {}) => ({ guard, version: 'v1', kind, ...extra });

test('SILENT: every silent effect is a declared effect', () => {
  const declared = Array.isArray(EFFECTS) ? EFFECTS : Object.keys(EFFECTS);
  assert.deepEqual(SILENT, ['snapshot', 'fix', 'rewrite']);
  for (const e of SILENT) assert.ok(declared.includes(e), e);
});

test('eventsOf and clisOf: string, list, absent', () => {
  assert.deepEqual(eventsOf({ event: 'before-tool' }), ['before-tool']);
  assert.deepEqual(eventsOf({ event: ['before-tool', 'after-tool'] }), ['before-tool', 'after-tool']);
  assert.deepEqual(eventsOf({}), []);
  assert.deepEqual(clisOf({ cli: 'pi' }), ['pi']);
  assert.deepEqual(clisOf({ cli: ['claude', 'pi'] }), ['claude', 'pi']);
  assert.deepEqual(clisOf({}), ['claude', 'opencode', 'pi']);
});

test('findGuard: unknown id -> error unknown, path-shaped ids match nothing', () => {
  const b = bank();
  putGuard(b, 'global', 'real');
  const gs = readGuards(b);
  for (const id of ['nope', '../x', 'a/b', '.removed', '']) assert.deepEqual(findGuard(gs, id), { error: 'unknown' }, JSON.stringify(id));
});

test('findGuard: one match returns the guard; two scopes -> ambiguous with both scopes; --scope picks one', () => {
  const b = bank();
  putGuard(b, 'global', 'one');
  putGuard(b, 'global', 'both');
  putGuard(b, 'proj', 'both');
  const gs = readGuards(b);
  assert.equal(findGuard(gs, 'one').guard.scope, 'global');
  assert.deepEqual(findGuard(gs, 'both'), { error: 'ambiguous', scopes: ['global', 'proj'] });
  assert.equal(findGuard(gs, 'both', 'proj').guard.scope, 'proj');
  assert.deepEqual(findGuard(gs, 'one', 'proj'), { error: 'unknown' });
});

const SAMPLE = [
  rec('g', 'run'), rec('g', 'run'), rec('g', 'run'),
  rec('g', 'fire', { result: 'changed' }), rec('g', 'fire', { result: 'unchanged' }), rec('g', 'fire', { result: 'failed' }),
  rec('g', 'error'), rec('g', 'cap'), rec('g', 'pending'), rec('g', 'delivered'),
  rec('other', 'run'), rec('other', 'fire', { result: 'changed' }),
];

test('tally: counts each kind, splits fire results, last is the newest fire ts', async () => {
  const b = bank();
  await putSignals(b, 'p', SAMPLE.slice(0, 4), { now: at(1) });
  await putSignals(b, 'p', SAMPLE.slice(4, 6), { now: at(5) });
  await putSignals(b, 'p', SAMPLE.slice(6), { now: at(9) });
  await putSignals(b, 'p', [rec('g', 'run')], { now: at(20) });
  const t = tally(readSignals(b), 'g');
  assert.deepEqual({ ...t, last: undefined }, { runs: 4, fires: 3, errors: 1, caps: 1, pending: 1, delivered: 1, changed: 1, unchanged: 1, failed: 1, last: undefined });
  assert.equal(t.last, at(5).toISOString());
});

test('tally: empty, malformed and foreign records are skipped, zero counts and last \'\'', () => {
  const zero = { runs: 0, fires: 0, errors: 0, caps: 0, pending: 0, delivered: 0, changed: 0, unchanged: 0, failed: 0, last: '' };
  assert.deepEqual(tally([], 'g'), zero);
  assert.deepEqual(tally([null, 5, 'x', {}, { guard: 'g' }], 'g'), zero);
  assert.deepEqual(tally([rec('other', 'run')], 'g'), zero);
});

test('tally: a version filter counts only that version', () => {
  const recs = [
    { ts: 't1', guard: 'g', version: 'v1', kind: 'run' },
    { ts: 't2', guard: 'g', version: 'v2', kind: 'run' },
    { ts: 't3', guard: 'g', version: 'v2', kind: 'fire', result: 'changed' },
  ];
  assert.equal(tally(recs, 'g', 'v1').runs, 1);
  assert.equal(tally(recs, 'g', 'v1').fires, 0);
  assert.equal(tally(recs, 'g', 'v2').fires, 1);
  assert.equal(tally(recs, 'g').runs, 2);
});

test('byVersion: one row per version in first-seen order, missing version is ?', () => {
  const recs = [
    { ts: '2026-11-02T10:03:00Z', guard: 'g', version: 'v2', kind: 'run' },
    { ts: '2026-11-02T10:01:00Z', guard: 'g', version: 'v1', kind: 'run' },
    { ts: '2026-11-02T10:02:00Z', guard: 'g', kind: 'run' },
    { ts: '2026-11-02T10:04:00Z', guard: 'g', version: 'v1', kind: 'fire', result: 'changed' },
    { ts: '2026-11-02T10:05:00Z', guard: 'other', version: 'v9', kind: 'run' },
  ];
  const rows = byVersion(recs, 'g');
  assert.deepEqual(rows.map(r => r.version), ['v1', '?', 'v2']);
  assert.equal(rows[0].runs, 1);
  assert.equal(rows[0].fires, 1);
  assert.equal(rows[1].runs, 1);
  assert.deepEqual(byVersion([], 'g'), []);
});

test('putGuard defaults use today() for created', () => {
  const b = bank();
  putGuard(b, 'global', 'd');
  assert.equal(readGuards(b)[0].fm.created, today());
});
