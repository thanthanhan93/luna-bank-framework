import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkbank, putGuard, putSignals } from '../testkit.mjs';
import { readGuards, EFFECTS } from './guard.mjs';
import { readSignals } from './guard-signal.mjs';
import { today } from '../infra/time.mjs';
import { SILENT, CLIS, eventsOf, clisOf, refKey, findGuard, tally, byVersion, parentOf, coverage, cliCoverage, guardRefs, sameEvent } from './guard-view.mjs';

const NOW = new Date('2026-11-02T10:00:00Z');
const at = min => new Date(NOW.getTime() + min * 60000);
const bank = () => mkbank();
const write = (root, rel, text) => { const f = join(root, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text); };
const rec = (guard, kind, extra = {}) => ({ guard, version: 'v1', kind, ...extra });

test('SILENT: every silent effect is a declared effect', () => {
  const declared = Array.isArray(EFFECTS) ? EFFECTS : Object.keys(EFFECTS);
  assert.deepEqual(SILENT, ['snapshot', 'fix', 'rewrite']);
  for (const e of SILENT) assert.ok(declared.includes(e), e);
  assert.deepEqual(CLIS, ['claude', 'opencode', 'pi']);
});

test('eventsOf and clisOf: string, list, absent', () => {
  assert.deepEqual(eventsOf({ event: 'before-tool' }), ['before-tool']);
  assert.deepEqual(eventsOf({ event: ['before-tool', 'after-tool'] }), ['before-tool', 'after-tool']);
  assert.deepEqual(eventsOf({}), []);
  assert.deepEqual(clisOf({ cli: 'pi' }), ['pi']);
  assert.deepEqual(clisOf({ cli: ['claude', 'pi'] }), ['claude', 'pi']);
  assert.deepEqual(clisOf({}), ['claude', 'opencode', 'pi']);
});

test('refKey: scope/id', () => {
  assert.equal(refKey({ scope: 'global', id: 'a' }), 'global/a');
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

test('parentOf: bug, user order, anchor with path and quoted line, anchor line holding the other quote, unquoted garbage and non-string are unknown', () => {
  assert.deepEqual(parentOf({ parent: 'bug' }), { kind: 'bug' });
  assert.deepEqual(parentOf({ parent: '  User Order ' }), { kind: 'user-order' });
  assert.deepEqual(parentOf({ parent: 'rules/global/r.md "never push to main"' }), { kind: 'anchor', path: 'rules/global/r.md', anchor: 'never push to main' });
  assert.deepEqual(parentOf({ parent: 'rules/g/a.md "no \'rm -rf\' ever"' }), { kind: 'anchor', path: 'rules/g/a.md', anchor: "no 'rm -rf' ever" });
  assert.deepEqual(parentOf({ parent: "~/notes/x.md 'say \"hi\" now'" }), { kind: 'anchor', path: '~/notes/x.md', anchor: 'say "hi" now' });
  assert.deepEqual(parentOf({ parent: 'rules/a.md never push' }), { kind: 'unknown', raw: 'rules/a.md never push' });
  assert.deepEqual(parentOf({ parent: 5 }), { kind: 'unknown', raw: 5 });
  assert.deepEqual(parentOf({}), { kind: 'unknown', raw: undefined });
});

test('coverage: anchor present in a bank file -> covered, not local', () => {
  const b = bank();
  write(b, 'rules/global/r.md', '# r\n- never push to main\n');
  const c = coverage({ parent: 'rules/global/r.md "never push to main"' }, { bank: b, home: tmp() });
  assert.deepEqual(c, { state: 'covered', local: false, line: 'covered: rules/global/r.md still holds the anchor' });
});

test('coverage: anchor missing, file missing, parent a directory -> nothing left with the reason', () => {
  const b = bank();
  write(b, 'rules/global/r.md', 'other text\n');
  mkdirSync(join(b, 'rules/global/dir'), { recursive: true });
  const home = tmp();
  const miss = coverage({ parent: 'rules/global/r.md "never push to main"' }, { bank: b, home });
  assert.equal(miss.state, 'nothing-left');
  assert.match(miss.line, /anchor not found in rules\/global\/r\.md/);
  const gone = coverage({ parent: 'rules/global/gone.md "x"' }, { bank: b, home });
  assert.equal(gone.state, 'nothing-left');
  assert.match(gone.line, /rules\/global\/gone\.md is gone/);
  const dir = coverage({ parent: 'rules/global/dir "x"' }, { bank: b, home });
  assert.equal(dir.state, 'nothing-left');
  assert.match(dir.line, /rules\/global\/dir is gone/);
});

test('coverage: path outside the bank is local and the line says this machine only', () => {
  const b = bank();
  const other = tmp();
  write(other, 'r.md', 'keep this line\n');
  const c = coverage({ parent: `${join(other, 'r.md')} "keep this line"` }, { bank: b, home: tmp() });
  assert.equal(c.state, 'covered');
  assert.equal(c.local, true);
  assert.match(c.line, /\(this machine only\)$/);
});

test('coverage: ~/ resolves against the home argument', () => {
  const b = bank();
  const home = tmp();
  write(home, 'notes/x.md', 'a line here\n');
  const c = coverage({ parent: '~/notes/x.md "a line here"' }, { bank: b, home });
  assert.equal(c.state, 'covered');
  assert.equal(c.local, true);
  const none = coverage({ parent: '~/notes/x.md "a line here"' }, { bank: b, home: tmp() });
  assert.equal(none.state, 'nothing-left');
});

test('coverage: bug and user order are nothing left', () => {
  const b = bank();
  const bug = coverage({ parent: 'bug' }, { bank: b });
  assert.equal(bug.state, 'nothing-left');
  assert.equal(bug.line, 'nothing left: parent is a bug');
  const uo = coverage({ parent: 'user order' }, { bank: b });
  assert.equal(uo.line, 'nothing left: parent is a user order');
  assert.equal(coverage({ parent: 'garbage' }, { bank: b }).state, 'unknown');
  assert.equal(coverage({ parent: 'garbage' }, { bank: b }).line, 'unknown: parent not readable');
});

test('coverage: CRLF file and unicode anchor still match', () => {
  const b = bank();
  write(b, 'rules/global/u.md', '# t\r\nne jamais écrire dans /etc ü\r\nend\r\n');
  const c = coverage({ parent: 'rules/global/u.md "ne jamais écrire dans /etc ü"' }, { bank: b });
  assert.equal(c.state, 'covered');
});

test('coverage: anchor line with quotes and regex characters is matched literally', () => {
  const b = bank();
  write(b, 'rules/global/q.md', 'a.c (x) [y] "q"\nabc\n');
  assert.equal(coverage({ parent: `rules/global/q.md 'a.c (x) [y] "q"'` }, { bank: b }).state, 'covered');
  write(b, 'rules/global/q2.md', 'abc\n');
  assert.equal(coverage({ parent: `rules/global/q2.md 'a.c (x) [y] "q"'` }, { bank: b }).state, 'nothing-left');
  assert.equal(coverage({ parent: 'rules/global/q2.md "a.c"' }, { bank: b }).state, 'nothing-left');
});

test('cliCoverage: runs when the cli is targeted and a path exists; excluded cli line says uncovered when nothing covers it', () => {
  const b = bank();
  putGuard(b, 'global', 'g', { fm: { cli: ['claude'], effect: 'block', event: 'before-tool' } });
  const g = readGuards(b)[0];
  const nothing = { state: 'nothing-left', local: false, line: 'nothing left: parent is a bug' };
  assert.deepEqual(cliCoverage(g, 'claude', nothing), { runs: true, line: 'claude: runs' });
  const out = cliCoverage(g, 'opencode', nothing);
  assert.equal(out.runs, false);
  assert.match(out.line, /^opencode: does not run \(excluded by cli field\)/);
  assert.match(out.line, /uncovered on opencode/);
  const covered = cliCoverage(g, 'opencode', { state: 'covered', local: false, line: 'covered: x still holds the anchor' });
  assert.match(covered.line, /covers/);
  assert.doesNotMatch(covered.line, /uncovered/);
});

test('cliCoverage: an (event, effect) with no path on the cli does not run there', () => {
  const b = bank();
  putGuard(b, 'global', 'g', { fm: { cli: ['opencode'], effect: 'continue', event: 'turn-end' } });
  const g = readGuards(b)[0];
  const r = cliCoverage(g, 'opencode', { state: 'nothing-left', local: false, line: '' });
  assert.equal(r.runs, false);
  assert.match(r.line, /no path for continue on turn-end/);
});

test('cliCoverage: a late path says it arrives after the action', () => {
  const b = bank();
  putGuard(b, 'global', 'g', { fm: { cli: ['claude'], effect: 'inject', event: 'before-tool' } });
  const g = readGuards(b)[0];
  const r = cliCoverage(g, 'claude', { state: 'nothing-left', local: false, line: '' });
  assert.equal(r.runs, true);
  assert.equal(r.line, 'claude: runs, arrives after the action on before-tool');
});

test('cliCoverage: a list effect runs when any effect has a path; a non-late path beats a late one', () => {
  const b = bank();
  putGuard(b, 'global', 'g', { fm: { effect: ['inject', 'block'], event: 'before-tool' } });
  const g = readGuards(b)[0];
  const nothing = { state: 'nothing-left', local: false, line: '' };
  assert.deepEqual(cliCoverage(g, 'claude', nothing), { runs: true, line: 'claude: runs' });
  assert.deepEqual(cliCoverage(g, 'opencode', nothing), { runs: true, line: 'opencode: runs' });
});

test('cliCoverage: a list effect with no path names the effects joined with a comma', () => {
  const b = bank();
  putGuard(b, 'global', 'g', { fm: { cli: ['opencode'], effect: ['continue', 'ask'], event: 'turn-end' } });
  const g = readGuards(b)[0];
  const r = cliCoverage(g, 'opencode', { state: 'nothing-left', local: false, line: '' });
  assert.equal(r.runs, false);
  assert.match(r.line, /no path for continue, ask on turn-end/);
});

test('guardRefs: another guard naming the id in body or fm is listed; a longer id sharing the prefix and the guard itself are not', () => {
  const b = bank();
  putGuard(b, 'global', 'a');
  putGuard(b, 'global', 'a-b', { body: 'mentions a-b only' });
  putGuard(b, 'global', 'in-body', { body: 'see a for details' });
  putGuard(b, 'proj', 'in-fm', { fm: { related: 'a' } });
  const gs = readGuards(b);
  const get = id => gs.find(x => x.id === id);
  assert.deepEqual(guardRefs(gs, get('a')).sort(), ['global/in-body', 'proj/in-fm']);
  assert.deepEqual(guardRefs(gs, get('a-b')), []);
  const b2 = bank();
  putGuard(b2, 'global', 'ab');
  putGuard(b2, 'global', 'other', { body: 'see axb' });
  const gs2 = readGuards(b2);
  assert.deepEqual(guardRefs(gs2, gs2.find(x => x.id === 'ab')), []);
  putGuard(b2, 'global', 'dot', { body: 'see a.b' });
  const gs3 = readGuards(b2);
  assert.deepEqual(guardRefs(gs3, { id: 'a.b', scope: 'global' }), ['global/dot']);
  assert.deepEqual(guardRefs(gs3, { id: 'axb', scope: 'x' }), ['global/other']);
  assert.deepEqual(guardRefs(gs3, { id: 'a.c', scope: 'x' }), []);
});

test('sameEvent: lists other guards sharing an event with the shared events, nothing for disjoint events', () => {
  const b = bank();
  putGuard(b, 'global', 'g1', { fm: { event: ['before-tool', 'after-tool'], effect: 'block' } });
  putGuard(b, 'global', 'g2', { fm: { event: ['after-tool', 'turn-end'], effect: 'relay' } });
  putGuard(b, 'proj', 'g3', { fm: { event: 'pre-compact', effect: 'block' } });
  const gs = readGuards(b);
  const g1 = gs.find(x => x.id === 'g1');
  assert.deepEqual(sameEvent(gs, g1), [{ ref: 'global/g2', events: ['after-tool'], effect: 'relay' }]);
  assert.deepEqual(sameEvent(gs, gs.find(x => x.id === 'g3')), []);
});

test('putGuard defaults use today() for created', () => {
  const b = bank();
  putGuard(b, 'global', 'd');
  assert.equal(readGuards(b)[0].fm.created, today());
});
