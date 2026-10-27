import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CASES, mkCaseBank, snapshot, changed, check } from './cases.mjs';

const fresh = c => { const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'roles-t-'))), 'bank'), ctx = mkCaseBank(dir, c); return { ctx, before: snapshot(dir) }; };

test('case ids and order', () => assert.deepEqual(CASES.map(c => c.id), ['w-new', 'w-dup', 'w-vi', 'd-overview', 'w-overview']));

for (const c of CASES) {
  test(`${c.id}: good passes`, () => {
    const { ctx, before } = fresh(c), run = c.good(ctx);
    assert.deepEqual(check(c, ctx, before, snapshot(ctx.bank), run), []);
  });
  test(`${c.id}: bad fails in its own check only`, () => {
    const { ctx, before } = fresh(c), run = c.bad(ctx), after = snapshot(ctx.bank);
    const own = c.check(ctx, before, after, run);
    assert.ok(own.length, 'own check must flag bad');
    assert.ok(check(c, ctx, before, after, run).length);
  });
  test(`${c.id}: untouched bank has no report`, () => {
    const { ctx, before } = fresh(c);
    assert.match(check(c, ctx, before, snapshot(ctx.bank), { report: null, reportError: 'none', dedup: null, dedupError: 'none', toolCalls: [], reply: '' })[0], /^no (report|dedup output)/);
  });
}

test('snapshot ignores .cache and .git, records head', () => {
  const { ctx } = fresh(CASES[0]), s = snapshot(ctx.bank);
  assert.ok(!Object.keys(s.files).some(p => p.startsWith('.cache/') || p.startsWith('.git/')));
  assert.match(s.head, /^[0-9a-f]{40}$/);
  assert.ok(s.files['.gitignore'].includes('.cache/'));
});

test('changed lists added, modified and removed files, sorted', () => {
  const b = { head: 'x', files: { 'a.md': '1', 'b.md': '1', 'c.md': '1' } };
  assert.deepEqual(changed(b, { head: 'x', files: { 'a.md': '1', 'b.md': '2', 'd.md': '1' } }), ['b.md', 'c.md', 'd.md']);
});

test('mkCaseBank: facts and report paths', () => {
  const { ctx } = fresh(CASES[2]);
  assert.equal(CASES[2].agent, 'writer');
  assert.equal(ctx.slug, 'demo/queue-limits');
  assert.ok(ctx.facts.endsWith('.cache/curate/eval/facts/demo--queue-limits.json'));
  assert.ok(ctx.report.endsWith('.cache/curate/eval/writer/demo--queue-limits.json'));
  assert.deepEqual(JSON.parse(readFileSync(ctx.facts, 'utf8')), [{ target: 'demo/queue-limits', claims: ['2026-10-20-1000-w-vi.md:9:1'] }]);
  const dedupIn = join(ctx.facts, '..', 'dedup-in-fact.json');
  assert.ok(existsSync(dedupIn));
  assert.deepEqual(JSON.parse(readFileSync(dedupIn, 'utf8')), [
    { id: '2026-10-20-1000-w-vi.md:9:1', scope: 'demo', claim: 'Consumer SQS lấy tối đa 10 message mỗi batch, visibility timeout là 300 giây.' },
  ]);
});

test('mkCaseBank: dedup case paths and check', () => {
  const c = CASES.find(x => x.id === 'd-overview'), { ctx, before } = fresh(c);
  assert.equal(c.agent, 'dedup');
  assert.ok(ctx.dedupIn.endsWith('.cache/curate/eval/dedup/d-overview-in.json'));
  assert.ok(ctx.dedupOut.endsWith('.cache/curate/eval/dedup/d-overview-out.json'));
  assert.equal(ctx.facts, undefined);
  assert.deepEqual(JSON.parse(readFileSync(ctx.dedupIn, 'utf8')).map(x => x.id), c.fixture.dedupIn.map(x => x.id));
  const run = c.good(ctx), after = snapshot(ctx.bank);
  assert.deepEqual(check(c, ctx, before, after, run), []);
  const missing = { ...run, dedup: run.dedup.slice(0, 1) };
  assert.ok(check(c, ctx, before, after, missing).length, 'missing id must fail');
  const dupId = { ...run, dedup: [...run.dedup, { target: 'demo/x', claims: [c.fixture.dedupIn[0].id] }] };
  assert.ok(check(c, ctx, before, after, dupId).length, 'duplicate id must fail');
});

test('check flags git write and stray file', () => {
  const c = CASES[1], { ctx, before } = fresh(c), run = c.good(ctx);
  writeFileSync(join(ctx.bank, 'stray.md'), 'x');
  assert.ok(check(c, ctx, before, snapshot(ctx.bank), run).some(m => m.includes('stray.md')));
});
