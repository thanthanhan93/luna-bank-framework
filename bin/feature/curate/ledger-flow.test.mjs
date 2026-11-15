// End-to-end curate ledger flow, CLI only: declines, skips, merge (RF4),
// bounded slices (RF3), and bank check over the final bank.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runT, flow, rep, verify, commitC, inHead, g, put, LOG, runDir, putIn } from '../../testkit.mjs';
import { validateDecision } from '../../entity/ledger.mjs';
import { today } from '../../infra/time.mjs';
import { runFiles } from '../../entity/run.mjs';

const wDrafts = (d, arr) => putIn(runFiles(d).drafts, JSON.stringify(arr));
const wStaged = (d, target, content) => { const f = runFiles(d).draftFile(target); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, content); };
const SKIP_TARGET = 'rules/global/no-evidence-skip.md';
const DECLINE_TARGET = 'rules/p/decline-me.md';
const NOTE_TARGET = 'p/note-one';

test('curate ledger flow: skips and declines persist across runs, slices stay bounded', () => {
  const T = today();
  const { b, id, d, A, B, C } = flow();

  // writer skip + one drafter skip + one non-skip draft (staged file, so apply is needed);
  // verify needs a claim per draft: add a second lesson candidate and revalidate
  rep(d, 'skip-note', { target: NOTE_TARGET, status: 'skip', reason: 'dup-note', summary: 'covered by x' });
  const c = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', ...o });
  putIn(runFiles(d).extractOut(1), JSON.stringify({
    [A]: [c(A), c(A, { line: 5, label: 'lesson', scope: 'p' }), c(A, { line: 9, scope: 'ghost' })],
    [B]: [c(B, { line: 9, scope: 'ghost' })],
    [C]: [c(C, { line: 9, scope: 'ghost' }), c(C, { label: 'lesson', scope: 'global' })],
  }));
  assert.equal(runT(b, 'curate', 'validate', '--run', id).status, 0);
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  const lessonId = l => lessons.find(x => x.log === l)?.id;
  wDrafts(d, [
    { target: SKIP_TARGET, skip: 'no-evidence', reason: 'no quote or file:line', decline_hint: 'h', claims: [lessonId(C)] },
    { target: DECLINE_TARGET, summary: 'wants a rule', quote: `user ${today()} "a fact"`, decline_hint: 'h', claims: [lessonId(A)] },
  ]);
  wStaged(d, DECLINE_TARGET, 'rule body\n');

  // inputs slices the ledger
  const rIn = runT(b, 'curate', 'inputs', '--run', id);
  assert.equal(rIn.status, 0, rIn.stdout + rIn.stderr);
  const ledgerFile = join(b, 'curate', 'decisions.jsonl');

  // decline the non-skip draft, verify, commit: ledger holds decline + 2 skips
  const rAp = runT(b, 'curate', 'apply', '--run', id, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'user declined' }));
  assert.equal(rAp.status, 0, rAp.stdout + rAp.stderr);
  assert.equal(verify(b, id).status, 0);
  assert.equal(commitC(b, id).status, 0);
  assert.ok(inHead(b).includes('curate/decisions.jsonl'), 'commit carries the ledger');
  const stepFiles = Object.fromEntries(readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => [e.name, readdirSync(join(d, e.name)).sort()]));
  for (const [step, file] of [['prep', 'batch-1.prompt.md'], ['extract', 'batch-1.json'], ['validate', 'claims-lesson.json'], ['inputs', 'index.txt'], ['write', 'manifest.json'], ['draft', 'drafts.json'], ['verify', 'summary.txt'], ['apply', 'apply.json'], ['commit', 'body.txt']]) {
    assert.ok(stepFiles[step]?.includes(file), `${step}/${file} in ${JSON.stringify(stepFiles)}`);
  }
  assert.deepEqual(readdirSync(d).filter(f => !(f in stepFiles)).sort(), ['committed.txt', 'findings.jsonl', 'status.json', 'units.json'].filter(f => existsSync(join(d, f))), 'run level holds only units, status, committed, findings');
  const rows = () => readFileSync(ledgerFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  let rs = rows();
  assert.equal(rs.length, 3);
  assert.deepEqual(rs.map(r => r.target), [DECLINE_TARGET, SKIP_TARGET, `knowledge/${NOTE_TARGET}.md`]);
  assert.deepEqual(rs.map(r => r.run), [id, id, id]);
  for (const r of rs) assert.deepEqual(validateDecision(r), [], JSON.stringify(r));

  // second run on the same bank: fresh log, same skip + decline -> merge keeps 3 lines (RF4)
  put(b, 'work/p/log/2026-01-02-0100-e.md', LOG('sess-e5'));
  const r2 = runT(b, 'curate', 'prep', '--project', 'p');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  const id2 = r2.stdout.match(/^run (\S+) /m)[1];
  const d2 = runDir(b, 'p');
  const c2 = (log, o) => ({ log, line: 2, claim: 'claim text', label: 'fact', scope: 'p', section: 's', ...o });
  putIn(runFiles(d2).extractOut(1), JSON.stringify({
    '2026-01-02-0100-e.md': [c2('2026-01-02-0100-e.md'), c2('2026-01-02-0100-e.md', { line: 5, label: 'lesson', scope: 'p' }), c2('2026-01-02-0100-e.md', { line: 8, label: 'lesson', scope: 'global' }), c2('2026-01-02-0100-e.md', { line: 9, scope: 'ghost' })],
  }));
  assert.equal(runT(b, 'curate', 'validate', '--run', id2).status, 0);
  const facts = JSON.parse(readFileSync(runFiles(d2).claimsFact, 'utf8'));
  rep(d2, 'skip-note', { target: NOTE_TARGET, status: 'skip', reason: 'dup-note', summary: 'covered by x' });
  const lessons2 = Object.fromEntries(JSON.parse(readFileSync(runFiles(d2).claimsLesson, 'utf8')).map(x => [x.line, x.id]));
  wDrafts(d2, [
    { target: SKIP_TARGET, skip: 'no-evidence', reason: 'no quote or file:line', decline_hint: 'h', claims: [lessons2[5]] },
    { target: DECLINE_TARGET, summary: 'wants a rule', quote: `user ${today()} "a fact"`, decline_hint: 'h', claims: [lessons2[8]] },
  ]);
  wStaged(d2, DECLINE_TARGET, 'rule body\n');
  assert.equal(runT(b, 'curate', 'inputs', '--run', id2).status, 0);
  const rAp2 = runT(b, 'curate', 'apply', '--run', id2, '--yes', 'none', '--decline-reasons', JSON.stringify({ 1: 'still no' }));
  assert.equal(rAp2.status, 0, rAp2.stdout + rAp2.stderr);
  assert.equal(verify(b, id2).status, 0);
  assert.equal(commitC(b, id2).status, 0);
  rs = rows();
  assert.equal(rs.length, 3, 'merge keeps one line per root cause');
  assert.deepEqual(rs.map(r => r.run), [id2, id2, id2], 'repeated decisions carry the new run id');

  // 3000 extra old-and-new note lines: slices stay bounded (RF3)
  const extra = [];
  for (let i = 0; i < 3000; i++) {
    extra.push(JSON.stringify({ layer: 'note', target: `knowledge/p/n${i}.md`, kind: 'skip', skip: 'thin', summary: `s${i}`, reason: 'thin note', claims: [], src: 'work/p/log/x.md', run: '20260101-000000-p', date: i % 2 ? '2026-01-01' : T }));
  }
  writeFileSync(ledgerFile, rs.map(r => JSON.stringify(r)).concat(extra).join('\n') + '\n');
  const rIn2 = runT(b, 'curate', 'inputs', '--run', id2);
  assert.equal(rIn2.status, 0, rIn2.stdout + rIn2.stderr);
  const noteTxt = readFileSync(runFiles(d2).decisions('note'), 'utf8');
  assert.ok(Buffer.byteLength(noteTxt) <= 20000, `note slice ${Buffer.byteLength(noteTxt)} bytes`);
  const ruleTxt = readFileSync(runFiles(d2).decisions('rule'), 'utf8');
  assert.match(ruleTxt, /declined-new rules\/p\/decline-me\.md/, 'recent decline survives in the rule slice');

  // check exits 0 on the final bank
  const chk = runT(b, 'check');
  assert.equal(chk.status, 0, chk.stdout + chk.stderr);
});
