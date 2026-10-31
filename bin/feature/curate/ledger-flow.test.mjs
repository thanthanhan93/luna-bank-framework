// End-to-end curate ledger flow, CLI only: migration, declines, skips, merge (RF4),
// bounded slices (RF3), and bank check over the final bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runT, flow, rep, verify, commitC, inHead, g, put, LOG, runDir } from '../../testkit.mjs';
import { validateDecision } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';

const wDrafts = (d, arr) => writeFileSync(join(d, 'drafts.json'), JSON.stringify(arr));
const wStaged = (d, target, content) => { const f = join(d, target); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, content); };
const SKIP_TARGET = 'rules/global/no-evidence-skip.md';
const DECLINE_TARGET = 'rules/p/decline-me.md';
const NOTE_TARGET = 'p/note-one';

test('curate ledger flow: skips and declines persist across runs, slices stay bounded, legacy file migrates', () => {
  const T = today();
  const legacy = JSON.stringify({ target: 'rules/p/old.md', kind: 'new', summary: 'old sum', reason: 'old reason', src: 'work/p/log/2026-01-01-0100-a.md', run: '20260101-000000-p', date: T }) + '\n';
  const { b, id, d, A, B, C } = flow(bb => {
    put(bb, 'rules/declined.jsonl', legacy);
    g(bb, 'add', '-A'); g(bb, 'commit', '-q', '-m', 'legacy declined'); // tracked, so its deletion is recordable
  });

  // writer skip + one drafter skip + one non-skip draft (staged file, so apply is needed);
  // verify needs a claim per draft: add a second lesson candidate and revalidate
  rep(d, 'skip-note', { target: NOTE_TARGET, status: 'skip', reason: 'dup-note', summary: 'covered by x' });
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', keep: true, ...o });
  writeFileSync(join(d, 'batch-1.json'), JSON.stringify({
    [A]: [c(A), c(A, { line: 5, label: 'lesson', scope: 'p' })],
    [B]: [c(B, { keep: false })],
    [C]: [c(C, { label: 'lesson', scope: 'global' })],
  }));
  assert.equal(runT(b, 'curate', 'validate', '--run', id).status, 0);
  const lessons = JSON.parse(readFileSync(join(d, 'claims-lesson.json'), 'utf8'));
  const lessonId = l => lessons.find(x => x.log === l)?.id;
  wDrafts(d, [
    { target: SKIP_TARGET, skip: 'no-evidence', reason: 'no quote or file:line', decline_hint: 'h', claims: [lessonId(C)] },
    { target: DECLINE_TARGET, summary: 'wants a rule', quote: `user ${today()} "please add this"`, decline_hint: 'h', claims: [lessonId(A)] },
  ]);
  wStaged(d, DECLINE_TARGET, 'rule body\n');

  // inputs migrates the legacy file into the ledger and slices it
  const rIn = runT(b, 'curate', 'inputs', '--run', id);
  assert.equal(rIn.status, 0, rIn.stdout + rIn.stderr);
  assert.ok(!existsSync(join(b, 'rules/declined.jsonl')), 'legacy file migrated away');
  const ledgerFile = join(b, 'curate', 'decisions.jsonl');
  assert.ok(existsSync(ledgerFile), 'ledger written');
  assert.match(readFileSync(join(d, 'decisions-rule.txt'), 'utf8'), /declined-new rules\/p\/old\.md/);

  // decline the non-skip draft, verify, commit: ledger holds migrated decline + decline + 2 skips
  const rAp = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'user declined' }));
  assert.equal(rAp.status, 0, rAp.stdout + rAp.stderr);
  assert.equal(verify(b, id).status, 0);
  assert.equal(commitC(b, id).status, 0);
  assert.ok(inHead(b).includes('curate/decisions.jsonl'), 'commit carries the ledger');
  assert.ok(inHead(b).includes('rules/declined.jsonl'), 'commit carries the legacy deletion');
  const rows = () => readFileSync(ledgerFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  let rs = rows();
  assert.equal(rs.length, 4);
  assert.deepEqual(rs.map(r => r.target), ['rules/p/old.md', DECLINE_TARGET, SKIP_TARGET, `knowledge/${NOTE_TARGET}.md`]);
  assert.deepEqual(rs.map(r => r.run), ['20260101-000000-p', id, id, id]);
  for (const r of rs) assert.deepEqual(validateDecision(r), [], JSON.stringify(r));

  // second run on the same bank: fresh log, same skip + decline -> merge keeps 4 lines (RF4)
  put(b, 'work/p/log/2026-01-02-0100-e.md', LOG('sess-e5'));
  const r2 = runT(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const id2 = r2.stdout.match(/^run (\S+) /m)[1];
  const d2 = runDir(b, 'p');
  const c2 = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', keep: true, ...o });
  writeFileSync(join(d2, 'batch-1.json'), JSON.stringify({
    '2026-01-02-0100-e.md': [c2('2026-01-02-0100-e.md'), c2('2026-01-02-0100-e.md', { line: 5, label: 'lesson', scope: 'p' }), c2('2026-01-02-0100-e.md', { line: 8, label: 'lesson', scope: 'global' })],
  }));
  assert.equal(runT(b, 'curate', 'validate', '--run', id2).status, 0);
  const facts = JSON.parse(readFileSync(join(d2, 'claims-fact.json'), 'utf8'));
  writeFileSync(join(d2, 'dedup-fact.json'), JSON.stringify([{ target: NOTE_TARGET, claims: facts.map(x => x.id) }]));
  rep(d2, 'skip-note', { target: NOTE_TARGET, status: 'skip', reason: 'dup-note', summary: 'covered by x' });
  const lessons2 = Object.fromEntries(JSON.parse(readFileSync(join(d2, 'claims-lesson.json'), 'utf8')).map(x => [x.line, x.id]));
  wDrafts(d2, [
    { target: SKIP_TARGET, skip: 'no-evidence', reason: 'no quote or file:line', decline_hint: 'h', claims: [lessons2[5]] },
    { target: DECLINE_TARGET, summary: 'wants a rule', quote: `user ${today()} "please add this"`, decline_hint: 'h', claims: [lessons2[8]] },
  ]);
  wStaged(d2, DECLINE_TARGET, 'rule body\n');
  assert.equal(runT(b, 'curate', 'inputs', '--run', id2).status, 0);
  const rAp2 = runT(b, 'curate', 'apply', '--run', id2, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'still no' }));
  assert.equal(rAp2.status, 0, rAp2.stdout + rAp2.stderr);
  assert.equal(verify(b, id2).status, 0);
  assert.equal(commitC(b, id2).status, 0);
  rs = rows();
  assert.equal(rs.length, 4, 'merge keeps one line per root cause');
  assert.deepEqual(rs.map(r => r.run), ['20260101-000000-p', id2, id2, id2], 'repeated decisions carry the new run id');

  // 3000 extra old-and-new note lines: slices stay bounded (RF3)
  const old = rs[3], extra = [];
  for (let i = 0; i < 3000; i++) {
    extra.push(JSON.stringify({ layer: 'note', target: `knowledge/p/n${i}.md`, kind: 'skip', skip: 'thin', summary: `s${i}`, reason: 'thin note', claims: [], src: 'work/p/log/x.md', run: '20260101-000000-p', date: i % 2 ? '2026-01-01' : T }));
  }
  writeFileSync(ledgerFile, rs.map(r => JSON.stringify(r)).concat(extra).join('\n') + '\n');
  const rIn2 = runT(b, 'curate', 'inputs', '--run', id2);
  assert.equal(rIn2.status, 0, rIn2.stdout + rIn2.stderr);
  const noteTxt = readFileSync(join(d2, 'decisions-note.txt'), 'utf8');
  assert.ok(Buffer.byteLength(noteTxt) <= 20000, `note slice ${Buffer.byteLength(noteTxt)} bytes`);
  const ruleTxt = readFileSync(join(d2, 'decisions-rule.txt'), 'utf8');
  assert.match(ruleTxt, /declined-new rules\/p\/decline-me\.md/, 'recent decline survives in the rule slice');

  // check exits 0 on the final bank
  const chk = runT(b, 'check');
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
});
