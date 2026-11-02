import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, tmp, putGuard, putSignals, runT } from '../testkit.mjs';
import { readGuards } from '../entity/guard.mjs';
import { readRemoved, removedDir, REMOVED_LOG } from '../entity/guard-removed.mjs';
import { today } from '../infra/time.mjs';
import { main, isJudged } from './guard-remove.mjs';

const HAS_17B = ['guard-list.mjs', 'guard-show.mjs'].every(f => existsSync(new URL(f, import.meta.url)));
const BASH = { tool_name: 'Bash', tool_input: { command: 'rm x' } }, READ = { tool_name: 'Read', tool_input: { file_path: '/a' } };
const OK = { fire: { expect: 'fire', event: BASH }, calm: { expect: 'pass', event: READ } };
const BAD = { fire: { expect: 'fire', event: READ }, calm: { expect: 'pass', event: READ } }; // match-tool Bash never hits READ

// Runs main with console.log/error captured; every call prints whole lines.
async function capture(args, ctx) {
  const out = [], err = [], log = console.log, error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try { const code = await main(args, ctx); return { code, out, err }; }
  finally { console.log = log; console.error = error; }
}
const rmArgs = (id, c = 'noisy', r = 'r', ...more) => [id, '--class', c, '--reason', r, ...more];
const live = bank => readGuards(bank).map(g => `${g.scope}/${g.id}`);
const idx = (out, prefix) => out.findIndex(l => l.startsWith(prefix));
const noSnap = async fn => { const old = process.env.BANK_GUARD_SNAPSHOT_DIR; process.env.BANK_GUARD_SNAPSHOT_DIR = tmp(); try { return await fn(); } finally { if (old === undefined) delete process.env.BANK_GUARD_SNAPSHOT_DIR; else process.env.BANK_GUARD_SNAPSHOT_DIR = old; } };

test('remove: moves the guard, prints warnings, coverage, rerun lines and the removed line in order', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one', { fixtures: OK });
  putGuard(bank, 'global', 'g-two', { fixtures: OK, body: 'see g-one for the rule' });
  const { code, out } = await capture(rmArgs('g-one'), { bank });
  assert.equal(code, 0);
  assert.deepEqual(live(bank), ['global/g-two']);
  const order = ['removing global/g-one (noisy)', 'warning: global/g-two names g-one', 'same event: global/g-two (before-tool, block)', 'coverage after removal: ', 'fixtures global/g-two: pass', 'removed global/g-one -> guards/global/.removed/g-one/'].map(p => idx(out, p));
  assert.ok(order.every(i => i >= 0), out.join('\n'));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.equal(out.length, 6);
}));

test('remove: another declaration naming the id is a warning, a longer id with the same prefix is not', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'global', 'g-other', { body: 'mentions g-one-more only' });
  const a = await capture(rmArgs('g-one'), { bank });
  assert.ok(!a.out.some(l => l.startsWith('warning:')), a.out.join('\n'));
  const b = mkbank();
  putGuard(b, 'global', 'g-one');
  putGuard(b, 'global', 'g-other', { body: 'uses g-one here' });
  const r = await capture(rmArgs('g-one'), { bank: b });
  assert.ok(r.out.includes('warning: global/g-other names g-one'));
}));

test('remove: lists other guards on the same event, none when events are disjoint', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'global', 'g-same', { fm: { effect: 'ask' } });
  putGuard(bank, 'proj', 'g-else', { fm: { event: 'turn-end' } });
  const { out } = await capture(rmArgs('g-one'), { bank });
  assert.deepEqual(out.filter(l => l.startsWith('same event:')), ['same event: global/g-same (before-tool, ask)']);
  const b = mkbank();
  putGuard(b, 'global', 'g-one');
  putGuard(b, 'global', 'g-else', { fm: { event: 'turn-end' } });
  assert.ok(!(await capture(rmArgs('g-one'), { bank: b })).out.some(l => l.startsWith('same event:')));
}));

test('remove: coverage line says covered when the parent anchor is still in the bank, nothing left when the parent is a bug', () => noSnap(async () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'rules'), { recursive: true });
  writeFileSync(join(bank, 'rules', 'r.md'), 'line\nnever force push\n');
  putGuard(bank, 'global', 'g-cov', { fm: { parent: 'rules/r.md "never force push"' } });
  putGuard(bank, 'global', 'g-bug', { fm: { parent: 'bug' } });
  const a = await capture(rmArgs('g-cov'), { bank });
  assert.ok(a.out.includes('coverage after removal: covered: rules/r.md still holds the anchor'), a.out.join('\n'));
  const b = await capture(rmArgs('g-bug'), { bank });
  assert.ok(b.out.includes('coverage after removal: nothing left: parent is a bug'), b.out.join('\n'));
}));

test("remove: reruns the remaining guards' fixtures: pass is shown, a failing neighbour is shown as FAIL and the removal still happens, exit 0", () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'global', 'g-good', { fixtures: OK });
  putGuard(bank, 'global', 'g-bad', { fixtures: BAD });
  const { code, out } = await capture(rmArgs('g-one'), { bank });
  assert.equal(code, 0);
  assert.ok(out.includes('fixtures global/g-good: pass'));
  assert.ok(out.includes('fixtures global/g-bad: FAIL fire'), out.join('\n'));
  assert.ok(!live(bank).includes('global/g-one'));
}));

test('remove: a model-judged neighbour is flagged not rerun, a neighbour without fixtures says no fixtures', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'global', 'g-judge', { fm: { 'false-positive': 'quoting the rule' }, fixtures: BAD });
  putGuard(bank, 'global', 'g-bare');
  const { out } = await capture(rmArgs('g-one'), { bank });
  assert.ok(out.includes('fixtures global/g-judge: not rerun (model-judged)'), out.join('\n'));
  assert.ok(out.includes('fixtures global/g-bare: no fixtures'), out.join('\n'));
}));

test("remove: the removed guard's own fixtures are not rerun", () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one', { fixtures: BAD });
  putGuard(bank, 'global', 'g-two', { fixtures: OK });
  const { out } = await capture(rmArgs('g-one'), { bank });
  assert.ok(!out.some(l => l.startsWith('fixtures global/g-one')), out.join('\n'));
  assert.ok(out.includes('fixtures global/g-two: pass'));
}));

test('remove: --reason with quotes, newlines and unicode is stored as one line and printed safely', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const { code, out } = await capture(rmArgs('g-one', 'noisy', 'said "no"\nnext é 日本 \u{1F600}'), { bank });
  assert.equal(code, 0);
  assert.equal(readRemoved(bank)[0].removed[0].reason, 'said "no" next é 日本 \u{1F600}');
  assert.ok(out.every(l => !l.includes('\n')));
}));

test('remove: missing --class, missing --reason, a bad class, a value that starts with -- exit 2 with the usage line on stderr and change nothing', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const USAGE = 'usage: bank.mjs guard remove <id> --class <not-expected|check-wrong|noisy> --reason <text> [--scope <scope>]';
  const cases = [['g-one', '--reason', 'r'], ['g-one', '--class', 'noisy'], rmArgs('g-one', 'bogus'), ['g-one', '--class', 'noisy', '--reason', '--scope'], ['g-one', '--class', '--reason', 'r'], [], rmArgs('g-one', 'noisy', 'r', '--bogus', 'x')];
  for (const args of cases) {
    const { code, out, err } = await capture(args, { bank });
    assert.equal(code, 2, args.join(' '));
    assert.deepEqual(out, []);
    assert.ok(err.includes(USAGE), `${args.join(' ')}: ${err.join('|')}`);
  }
  assert.deepEqual(live(bank), ['global/g-one']);
  assert.ok(!existsSync(join(bank, 'guards', 'global', '.removed')));
}));

test('remove: unknown id exits 2; the second remove of the same id exits 2 with "already removed <date>" and adds no record', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const u = await capture(rmArgs('nope'), { bank });
  assert.equal(u.code, 2);
  assert.ok(u.err.some(l => l.includes('nope')), u.err.join('|'));
  assert.equal((await capture(rmArgs('g-one'), { bank })).code, 0);
  const again = await capture(rmArgs('g-one'), { bank });
  assert.equal(again.code, 2);
  assert.deepEqual(again.err, [`bank: guard remove: g-one is already removed (${today()})`]);
  assert.equal(readFileSync(join(removedDir(bank, 'global', 'g-one'), REMOVED_LOG), 'utf8').split('\n').filter(Boolean).length, 1);
}));

test('remove: id in two scopes exits 2 naming both, --scope removes the chosen one only', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'proj', 'g-one');
  const a = await capture(rmArgs('g-one'), { bank });
  assert.equal(a.code, 2);
  assert.ok(a.err.join('|').includes('global') && a.err.join('|').includes('proj'), a.err.join('|'));
  assert.deepEqual(live(bank), ['global/g-one', 'proj/g-one']);
  const b = await capture(rmArgs('g-one', 'noisy', 'r', '--scope', 'proj'), { bank });
  assert.equal(b.code, 0);
  assert.deepEqual(live(bank), ['global/g-one']);
}));

test('remove: empty signals and a guard with no fixtures and no check still remove cleanly', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  const { code, err } = await capture(rmArgs('g-one'), { bank });
  assert.equal(code, 0);
  assert.deepEqual(err, []);
  assert.deepEqual(live(bank), []);
}));

test('remove: signal history stays and a snapshot folder under the snapshot root is named in the output and the record', async () => {
  const bank = mkbank(), root = tmp(), old = process.env.BANK_GUARD_SNAPSHOT_DIR;
  process.env.BANK_GUARD_SNAPSHOT_DIR = root;
  try {
    putGuard(bank, 'global', 'g-one');
    mkdirSync(join(root, 'g-one', 's1'), { recursive: true });
    writeFileSync(join(root, 'g-one', 's1', 'x'), 'x');
    await putSignals(bank, 'proj', [{ guard: 'g-one', version: 'v1', kind: 'run' }]);
    const sig = join(bank, 'work');
    const before = readFileSync(join(sig, 'proj', 'guards', readdirSync(join(sig, 'proj', 'guards'))[0]), 'utf8');
    const { code, out } = await capture(rmArgs('g-one'), { bank });
    assert.equal(code, 0);
    const dir = join(root, 'g-one');
    assert.ok(out.includes(`snapshots kept: ${dir} (until retention expires)`), out.join('\n'));
    assert.equal(readRemoved(bank)[0].removed[0].snapshots, dir);
    assert.equal(readFileSync(join(sig, 'proj', 'guards', readdirSync(join(sig, 'proj', 'guards'))[0]), 'utf8'), before);
    assert.ok(existsSync(join(dir, 's1', 'x')));
  } finally { if (old === undefined) delete process.env.BANK_GUARD_SNAPSHOT_DIR; else process.env.BANK_GUARD_SNAPSHOT_DIR = old; }
});

test('remove: bank folder missing -> NO_BANK and exit 2', async () => {
  const missing = join(tmp(), 'no-such-bank');
  const { code, err, out } = await capture(rmArgs('g-one'), { bank: missing });
  assert.equal(code, 2);
  assert.deepEqual(out, []);
  assert.ok(err.join('\n').includes('no bank at'), err.join('|'));
});

test('remove: record append failure after the move exits 1 and names the new folder', () => noSnap(async () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  mkdirSync(join(removedDir(bank, 'global', 'g-one'), REMOVED_LOG), { recursive: true });
  const { code, err } = await capture(rmArgs('g-one'), { bank });
  assert.equal(code, 1);
  const moved = readdirSync(removedDir(bank, 'global', 'g-one')).filter(n => n !== REMOVED_LOG);
  assert.equal(moved.length, 1);
  assert.ok(err.join('\n').includes(join(removedDir(bank, 'global', 'g-one'), moved[0])), err.join('|'));
  assert.ok(!live(bank).includes('global/g-one'));
}));

test('remove via the CLI: bank guard remove <id> --class noisy --reason r exits 0, bank guard list no longer shows it, bank guard show <id> exits 2', { skip: !HAS_17B && 'needs task 17b (guard-list.mjs, guard-show.mjs)' }, () => {
  const bank = mkbank();
  putGuard(bank, 'global', 'g-one');
  putGuard(bank, 'global', 'g-two');
  const r = runT(bank, 'guard', 'remove', 'g-one', '--class', 'noisy', '--reason', 'r');
  assert.equal(r.status, 0, r.stderr);
  const list = runT(bank, 'guard', 'list');
  assert.equal(list.status, 0, list.stderr);
  assert.ok(!list.stdout.includes('g-one') && list.stdout.includes('g-two'), list.stdout);
  assert.equal(runT(bank, 'guard', 'show', 'g-one').status, 2);
});

test('isJudged: false-positive present means model-judged', () => {
  assert.equal(isJudged({ fm: { 'false-positive': 'x' } }), true);
  assert.equal(isJudged({ fm: {} }), false);
  assert.equal(isJudged({ fm: null }), false);
});
