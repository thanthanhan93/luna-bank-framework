import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, tmp, putGuard, putSignals, guardMd } from '../testkit.mjs';
import { readGuards } from './guard.mjs';
import { removeGuard, readRemoved, removedDir, REMOVED_LOG, REASON_CLASSES } from './guard-removed.mjs';
import { today } from '../infra/time.mjs';

const NOW = new Date('2026-11-02T10:00:00Z');
const rm = (bank, id, over = {}) => removeGuard(id, { reasonClass: 'noisy', reason: 'r', who: 'tester', bank, now: NOW, ...over });
const ver = (bank, id, scope = 'global') => readGuards(bank).find(g => g.id === id && g.scope === scope).version;
const logLines = (bank, id, scope = 'global') => readFileSync(join(removedDir(bank, scope, id), REMOVED_LOG), 'utf8').split('\n');
const tree = d => readdirSync(d, { recursive: true }).sort();
const code = (fn, c) => assert.throws(fn, e => e.code === c, c);

test('removeGuard: moves the whole folder to .removed/<id>/<version>/ and the live guard is gone', () => {
  const bank = mkbank();
  const live = putGuard(bank, 'global', 'g-one', { check: 'export default () => true', fixtures: { a: { expect: 'fire' }, b: { expect: 'pass' } } });
  const version = ver(bank, 'g-one');
  const { dir } = rm(bank, 'g-one');
  assert.equal(dir, join(removedDir(bank, 'global', 'g-one'), version));
  for (const f of ['GUARD.md', 'check.mjs', 'fixtures/a.json', 'fixtures/b.json']) assert.ok(existsSync(join(dir, f)), f);
  assert.ok(!readGuards(bank).some(g => g.id === 'g-one'));
  assert.ok(!existsSync(live));
});

test('removeGuard: appends one removed entry with date, who, class, reason, lessons, hash', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const { hash } = rm(bank, 'g-one', { reasonClass: 'check-wrong', reason: 'too loud' });
  const last = JSON.parse(logLines(bank, 'g-one').filter(Boolean).at(-1));
  assert.deepEqual(last, { date: today(NOW), who: 'tester', class: 'check-wrong', reason: 'too loud', lessons: ['user order'], hash });
});

test('removeGuard: reason with quotes, a newline, tabs and unicode round-trips as one line', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  rm(bank, 'g-one', { reason: 'said "no" \\ \n\tnext é 日本 \u{1F600}' });
  assert.equal(readRemoved(bank)[0].removed[0].reason, 'said "no" \\ next é 日本 \u{1F600}');
  assert.equal(logLines(bank, 'g-one').length, 2);
});

test('removeGuard: empty or whitespace-only reason throws bad-reason and moves nothing', () => {
  const bank = mkbank();
  const live = putGuard(bank, 'global', 'g-one');
  for (const reason of ['', '  \n\t ', undefined]) {
    code(() => rm(bank, 'g-one', { reason }), 'bad-reason');
    assert.ok(existsSync(live));
    assert.ok(!existsSync(join(bank, 'guards', 'global', '.removed')));
  }
});

test('removeGuard: a class outside the three throws bad-class and moves nothing', () => {
  const bank = mkbank();
  const live = putGuard(bank, 'global', 'g-one');
  assert.deepEqual(REASON_CLASSES, ['not-expected', 'check-wrong', 'noisy']);
  for (const reasonClass of ['x', '', undefined]) {
    code(() => rm(bank, 'g-one', { reasonClass }), 'bad-class');
    assert.ok(existsSync(live));
    assert.ok(!existsSync(join(bank, 'guards', 'global', '.removed')));
  }
});

test('removeGuard: unknown id throws unknown, path-shaped ids match nothing', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const before = tree(bank).filter(p => !p.startsWith('.git'));
  for (const id of ['nope', '../g-one', 'g-one/..', '.removed', '']) code(() => rm(bank, id), 'unknown');
  assert.deepEqual(tree(bank).filter(p => !p.startsWith('.git')), before);
});

test('removeGuard: id in two scopes throws ambiguous naming both, scope option picks one', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const other = putGuard(bank, 'proj', 'g-one');
  assert.throws(() => rm(bank, 'g-one'), e => e.code === 'ambiguous' && ['global', 'proj'].every(s => e.scopes.includes(s)));
  rm(bank, 'g-one', { scope: 'global' });
  assert.ok(existsSync(other));
  assert.deepEqual(readGuards(bank).map(g => `${g.scope}/${g.id}`), ['proj/g-one']);
});

test('removeGuard: removing twice throws unknown the second time and the log keeps one entry', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  rm(bank, 'g-one');
  code(() => rm(bank, 'g-one'), 'unknown');
  assert.equal(logLines(bank, 'g-one').filter(Boolean).length, 1);
});

test('removeGuard: same declaration restored and removed again lands in <version>-2 with a second entry', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const v = ver(bank, 'g-one');
  rm(bank, 'g-one');
  putGuard(bank, 'global', 'g-one');
  assert.equal(ver(bank, 'g-one'), v);
  rm(bank, 'g-one');
  const base = removedDir(bank, 'global', 'g-one');
  assert.ok(existsSync(join(base, v)) && existsSync(join(base, `${v}-2`)));
  assert.deepEqual(readRemoved(bank)[0].removed.map(e => e.hash), [v, `${v}-2`]);
});

test('removeGuard: a changed declaration removed later gets its own hash folder under the same id and the same log', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const v1 = ver(bank, 'g-one');
  rm(bank, 'g-one');
  putGuard(bank, 'global', 'g-one', { body: 'changed' });
  const v2 = ver(bank, 'g-one');
  assert.notEqual(v1, v2);
  rm(bank, 'g-one');
  const base = removedDir(bank, 'global', 'g-one');
  assert.ok(existsSync(join(base, v1)) && existsSync(join(base, v2)));
  assert.deepEqual(readRemoved(bank)[0].removed.map(e => e.hash), [v1, v2]);
});

test('removeGuard: lessons come from source: string, list, absent', () => {
  const bank = mkbank();
  const lessons = (id, fm) => { putGuard(bank, 'global', id, { fm }); return rm(bank, id).entry.lessons; };
  assert.deepEqual(lessons('g-str', { source: 'Lessons: "x"' }), ['Lessons: "x"']);
  assert.deepEqual(lessons('g-list', { source: ['x', 'y'] }), ['x', 'y']);
  const dir = putGuard(bank, 'global', 'g-none');
  writeFileSync(join(dir, 'GUARD.md'), guardMd({ id: 'g-none', behaviour: 'b', effect: 'block', event: 'before-tool' }));
  assert.deepEqual(rm(bank, 'g-none').entry.lessons, []);
});

test('removeGuard: signal history under work/ stays untouched', async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  await putSignals(bank, 'proj', [{ guard: 'g-one', version: 'v1', kind: 'run' }], { now: NOW });
  const files = tree(join(bank, 'work')).filter(p => p.endsWith('.jsonl'));
  assert.ok(files.length);
  const bytes = f => readFileSync(join(bank, 'work', f), 'utf8');
  const before = files.map(bytes);
  rm(bank, 'g-one');
  assert.deepEqual(files.map(bytes), before);
});

test('removeGuard: snapshots recorded only when passed', () => {
  const bank = mkbank(), snap = tmp();
  putGuard(bank, 'global', 'g-a');
  putGuard(bank, 'global', 'g-b');
  assert.equal(rm(bank, 'g-a', { snapshots: snap }).entry.snapshots, snap);
  assert.ok(!('snapshots' in rm(bank, 'g-b').entry));
  assert.equal(readRemoved(bank)[0].removed[0].snapshots, snap);
});

test('removeGuard: who is stored as given', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  assert.equal(rm(bank, 'g-one', { who: 'Ann <a@b.c>' }).entry.who, 'Ann <a@b.c>');
});

test('removeGuard: a pre-existing empty hash folder is not overwritten', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const v = ver(bank, 'g-one');
  mkdirSync(join(removedDir(bank, 'global', 'g-one'), v), { recursive: true });
  const { hash, dir } = rm(bank, 'g-one');
  assert.equal(hash, `${v}-2`);
  assert.ok(existsSync(join(dir, 'GUARD.md')));
  assert.deepEqual(readdirSync(join(removedDir(bank, 'global', 'g-one'), v)), []);
});

test('readRemoved: decl is the removed guard record, newest entry wins', () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  rm(bank, 'g-one');
  putGuard(bank, 'global', 'g-one', { body: 'changed' });
  const v2 = ver(bank, 'g-one');
  rm(bank, 'g-one');
  const [r] = readRemoved(bank);
  assert.equal(r.decl.version, v2);
  assert.equal(r.decl.id, 'g-one');
  assert.equal(r.decl.scope, 'global');
  assert.equal(r.decl.body.trim(), 'changed');
  assert.equal(r.decl.fm.effect, 'block');
});

test('readRemoved: no guards folder, missing log, non-folder entries and malformed log lines are tolerated', () => {
  const bank = mkbank();
  assert.deepEqual(readRemoved(bank), []);
  const base = join(bank, 'guards', 'global', '.removed');
  mkdirSync(join(base, 'g-nolog', 'abc12345'), { recursive: true });
  writeFileSync(join(base, 'g-nolog', 'abc12345', 'GUARD.md'), guardMd({ id: 'g-nolog' }));
  mkdirSync(join(base, 'g-bad'), { recursive: true });
  writeFileSync(join(base, 'g-bad', REMOVED_LOG), 'garbage{\n' + JSON.stringify({ date: '2026-11-02', who: 'w', class: 'noisy', reason: 'r', lessons: [], hash: 'h1' }) + '\n');
  writeFileSync(join(base, 'notes.txt'), 'stray');
  const got = readRemoved(bank);
  assert.deepEqual(got.map(r => r.id), ['g-bad', 'g-nolog']);
  assert.deepEqual(got.find(r => r.id === 'g-nolog').removed, []);
  assert.equal(got.find(r => r.id === 'g-nolog').decl.id, 'g-nolog');
  assert.equal(got.find(r => r.id === 'g-bad').removed.length, 1);
  assert.equal(got.find(r => r.id === 'g-bad').decl, null);
});

test('readRemoved: orders by scope then id', () => {
  const bank = mkbank();
  for (const [s, id] of [['proj', 'g-a'], ['global', 'g-z'], ['global', 'g-b']]) { putGuard(bank, s, id); rm(bank, id); }
  assert.deepEqual(readRemoved(bank).map(r => `${r.scope}/${r.id}`), ['global/g-b', 'global/g-z', 'proj/g-a']);
});
