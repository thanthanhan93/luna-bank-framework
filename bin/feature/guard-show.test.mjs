import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkbank, tmp, putGuard, putSignals, run } from '../testkit.mjs';
import { readGuards } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { showLines, main } from './guard-show.mjs';

const NOW = new Date('2026-11-02T10:00:00Z');
const DAY = '2026-11-02';
const sig = (guard, kind, extra = {}) => ({ guard, version: 'ffffffff', kind, ...extra });

async function capture(fn) {
  const out = [], err = [], log = console.log, error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try {
    const code = await fn();
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally { console.log = log; console.error = error; }
}
const show = (b, id, recs = [], snapRoot = tmp()) => showLines(readGuards(b).find(g => g.id === id), recs, { bank: b, home: tmp(), snapRoot });

test('show: prints the full block in order: id, scope, behaviour, witness, parent, event, fact, effect, created, version, counts, coverage, message', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'alpha', { fm: { fact: 'a fact', parent: 'bug', source: '[one, two]', event: '[before-tool, after-tool]', effect: 'inject', 'false-positive': 'rare' }, body: 'the message', fixtures: { a: {}, b: {} } });
  await putSignals(b, 'global', [sig('alpha', 'run'), sig('alpha', 'fire')], { now: NOW });
  const lines = await show(b, 'alpha', readSignals(b));
  const keys = ['id:', 'scope:', 'behaviour:', 'witness:', 'parent:', 'event:', 'fact:', 'effect:', 'agent sees fire:', 'cli:', 'created:', 'version:', 'false-positive:', 'tests:', 'counts (all versions):', 'counts v', 'coverage claude:', 'coverage opencode:', 'coverage pi:', 'parent coverage:', 'message:'];
  const at = keys.map(k => lines.findIndex(l => l.startsWith(k)));
  assert.ok(at.every(i => i >= 0), JSON.stringify(keys.filter((k, i) => at[i] < 0)));
  assert.deepEqual([...at].sort((x, y) => x - y), at);
  assert.equal(lines[0], 'id: alpha');
  assert.ok(lines.includes('witness: one | two'));
  assert.ok(lines.includes('event: before-tool, after-tool'));
  assert.ok(lines.includes('agent sees fire: yes'));
  assert.ok(lines.includes('tests: 2 fixture(s)'));
  assert.ok(lines.includes('counts (all versions): runs=1 fires=1 errors=0 caps=0 pending=0 delivered=0'));
  assert.deepEqual(lines.slice(lines.indexOf('message:')), ['message:', '  the message']);
  assert.ok(!lines.some(l => l.startsWith('snapshots:') || l.startsWith('check.mjs')));
});

test('show: counts are split by declaration version and the current one is marked', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'alpha');
  const [g] = readGuards(b);
  const recs = [
    { guard: 'alpha', version: 'aaaaaaaa', kind: 'run', ts: '2026-11-01T00:00:00.000Z' },
    { guard: 'alpha', version: 'aaaaaaaa', kind: 'fire', ts: '2026-11-01T00:00:01.000Z' },
    { guard: 'alpha', version: g.version, kind: 'run', ts: '2026-11-02T00:00:00.000Z' },
  ];
  const lines = await showLines(g, recs, { bank: b, home: tmp(), snapRoot: tmp() });
  assert.ok(lines.includes('counts (all versions): runs=2 fires=1 errors=0 caps=0 pending=0 delivered=0'));
  const v = lines.filter(l => l.startsWith('counts v'));
  assert.equal(v.length, 2);
  assert.ok(v[0].startsWith('counts vaaaaaaaa: runs=1 fires=1'), v[0]);
  assert.ok(v[1].startsWith(`counts v${g.version} (current): runs=1 fires=0`), v[1]);
});

test('show: per-CLI coverage lines for claude, opencode and pi', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'alpha', { fm: { cli: '[claude]', parent: 'bug' } });
  const lines = await show(b, 'alpha');
  assert.ok(lines.includes('cli: claude'));
  assert.ok(lines.includes('coverage claude: runs'));
  const oc = lines.find(l => l.startsWith('coverage opencode:')), pi = lines.find(l => l.startsWith('coverage pi:'));
  for (const [l, c] of [[oc, 'opencode'], [pi, 'pi']]) {
    assert.ok(l.includes('does not run'), l);
    assert.ok(l.includes(`uncovered on ${c}`) || l.includes('parent text covers'), l);
  }
});

test('show: a silent guard prints agent sees fire: no, the message and changed/failed counts', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'snap', { fm: { effect: 'snapshot' }, body: 'snapshot message body' });
  await putSignals(b, 'global', [sig('snap', 'fire', { result: 'changed' }), sig('snap', 'fire', { result: 'failed' })], { now: NOW });
  const lines = await show(b, 'snap', readSignals(b));
  assert.ok(lines.includes('agent sees fire: no'));
  assert.ok(lines.includes('counts (all versions): runs=0 fires=2 errors=0 caps=0 pending=0 delivered=0 changed=1 unchanged=0 failed=1'));
  assert.deepEqual(lines.slice(lines.indexOf('message:')).slice(0, 2), ['message:', '  snapshot message body']);
});

test('show: snapshot guard names the snapshot folder', async () => {
  const b = mkbank(), snapRoot = tmp();
  putGuard(b, 'global', 'snap', { fm: { effect: 'snapshot' } });
  assert.ok((await show(b, 'snap', [], snapRoot)).includes(`snapshots: ${snapRoot}/snap/ (kept 14 days)`));
});

test('show: a block guard has no snapshots line', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'blk');
  assert.ok(!(await show(b, 'blk')).some(l => l.startsWith('snapshots:')));
});

test('show: check.mjs source is printed after the message, labelled trusted', async () => {
  const b = mkbank();
  const src = 'const x = "q";\nconsole.log(`${x} é 日本`);\n// \'end\'\n';
  putGuard(b, 'global', 'chk', { check: src, body: 'm1\nm2' });
  const lines = await show(b, 'chk');
  const at = lines.indexOf('check.mjs (trusted code):');
  assert.ok(at > lines.indexOf('message:'));
  assert.deepEqual(lines.slice(at + 1), src.replace(/\n$/, '').split('\n').map(l => '  ' + l));
});

test('show: empty body prints (empty); CRLF body and a body with quotes and newlines print line by line', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'empty', { body: '' });
  putGuard(b, 'global', 'crlf', { body: 'one\r\ntwo' });
  putGuard(b, 'global', 'quotes', { body: 'say "hi"\n\n`x` \'y\' é' });
  const tail = async id => { const l = await show(b, id); return l.slice(l.indexOf('message:')); };
  assert.deepEqual(await tail('empty'), ['message:', '  (empty)']);
  assert.deepEqual(await tail('crlf'), ['message:', '  one', '  two']);
  assert.deepEqual(await tail('quotes'), ['message:', '  say "hi"', '  ', '  `x` \'y\' é']);
});

test('show: empty signals prints all-zero counts and one version row absent', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'alpha');
  const lines = await show(b, 'alpha');
  assert.ok(lines.includes('counts (all versions): runs=0 fires=0 errors=0 caps=0 pending=0 delivered=0'));
  assert.ok(!lines.some(l => l.startsWith('counts v')));
});

test('show: unknown id -> exit 2 and message on stderr, stdout empty', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'real');
  mkdirSync(join(b, 'guards', 'global', '.removed', 'old', 'abc12345'), { recursive: true });
  for (const id of ['nope', '../x', '.removed']) {
    const r = await capture(() => main([id], { bank: b }));
    assert.equal(r.code, 2, id);
    assert.equal(r.out, '', id);
    assert.equal(r.err, `bank: guard show: unknown guard ${id}`);
  }
});

test('show: id in two scopes -> exit 2 naming both scopes; --scope picks one and exits 0', async () => {
  const b = mkbank();
  putGuard(b, 'global', 'dup');
  putGuard(b, 'proj', 'dup');
  const amb = await capture(() => main(['dup'], { bank: b }));
  assert.equal(amb.code, 2);
  assert.equal(amb.err, 'bank: guard show: dup is declared in scopes global, proj; pass --scope <scope>');
  const ok = await capture(() => main(['dup', '--scope', 'proj'], { bank: b }));
  assert.equal(ok.code, 0);
  assert.ok(ok.out.split('\n').includes('scope: proj'));
});

test('show: no id -> usage, exit 2', async () => {
  const b = mkbank();
  const r = await capture(() => main([], { bank: b }));
  assert.equal(r.code, 2);
  assert.equal(r.err, 'usage: bank.mjs guard show <id> [--scope <scope>]');
  assert.equal((await capture(() => main(['--scope', 'x'], { bank: b }))).code, 2);
});

test('show: a removed id is unknown', async () => {
  const b = mkbank();
  const dir = join(b, 'guards', 'global', '.removed', 'old', 'abc12345');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'GUARD.md'), '---\nid: old\n---\nx\n');
  const r = await capture(() => main(['old'], { bank: b }));
  assert.equal(r.code, 2);
  assert.equal(r.err, 'bank: guard show: unknown guard old');
});

test('show via the CLI: bank guard show <id> exits 0, bank guard show nope exits 2', () => {
  const b = mkbank();
  putGuard(b, 'global', 'viacli');
  const ok = run(b, tmp(), 'guard', 'show', 'viacli');
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(ok.stdout.startsWith('id: viacli\n'), ok.stdout);
  const bad = run(b, tmp(), 'guard', 'show', 'nope');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown guard nope/);
});
