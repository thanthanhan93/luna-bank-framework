import { test } from 'node:test';
import { readJson } from '../../infra/util.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { summaryLines, validateReport, appendTodo, outcomeLines } from './index.mjs';
import { lessonGroups, readReports } from './reports.mjs';
import { repair } from './repair.mjs';
import { tmp, put, g, runT, runT as run, runId, runDir, prepBank, KN, rep, verify, flow, commitC, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';

const touch = (b, rel, ms) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); if (!existsSync(f)) writeFileSync(f, KN()); utimesSync(f, ms / 1000, ms / 1000); };

const started = d => JSON.parse(readFileSync(join(d, 'units.json'), 'utf8')).started;

test('verify: manifest id invariant (missing, duplicate, invented)', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  assert.ok(fids.length >= 1);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);

  // Missing claims fails
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: 'valid summary' }
  ]));
  let r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /claims must be a non-empty array/);

  // Empty claims array fails
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: 'valid summary', claims: [] }
  ]));
  r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /claims must be a non-empty array/);

  // Duplicate claim id fails
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: 'valid summary', claims: [fids[0], fids[0]] }
  ]));
  r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /duplicate claim id/);

  // Invented claim id fails
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: 'valid summary', claims: [...fids, 'invented-id:1:1'] }
  ]));
  r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /invented claim id/);
});

test('verify: skips may refer to covering targets in another project', () => {
  const { b, id, d } = flow();
  const facts = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'));
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  rep(d, 'w1', { target: 'other/cover', status: 'skip', reason: 'dup-note', claims: facts.map(c => c.id) });
  wDrafts(d, [{ target: 'rules/other/cover.md', skip: 'covered', reason: 'covered', decline_hint: 'none', claims: lessons.map(c => c.id) }]);
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: written targets may match run project or any claim scope', () => {
  const { b, id, d } = flow();
  const facts = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'));
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  facts[0].scope = 'global';
  lessons[0].scope = 'global';
  putIn(runFiles(d).claimsFact, JSON.stringify(facts));
  putIn(runFiles(d).claimsLesson, JSON.stringify(lessons));
  rep(d, 'w1', { target: 'p/note-one', claims: facts.map(c => c.id) });
  wDrafts(d, [{ target: 'rules/p/rule.md', summary: 'rule', quote: 'commit abcd', decline_hint: 'none', claims: lessons.map(c => c.id) }]);
  let r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  facts.push({ ...facts[0], id: 'extra-fact', scope: 'other' });
  lessons.push({ ...lessons[0], id: 'extra-lesson', scope: 'other' });
  putIn(runFiles(d).claimsFact, JSON.stringify(facts));
  putIn(runFiles(d).claimsLesson, JSON.stringify(lessons));
  rep(d, 'w1', { target: 'other/note-one', claims: facts.map(c => c.id) });
  wDrafts(d, [{ target: 'rules/other/rule.md', summary: 'rule', quote: 'commit abcd', decline_hint: 'none', claims: lessons.map(c => c.id) }]);
  r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: note target cannot use another project scope', () => {
  const { b, id, d } = flow();
  const claims = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'));
  rep(d, 'w1', { target: 'other/note-one', claims: claims.map(c => c.id) });
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /scope.*other/);
  rep(d, 'w1', { target: 'global/note-one', claims: claims.map(c => c.id) });
  const global = verify(b, id);
  assert.equal(global.status, 0, global.stdout);
});

test('verify: summary >80 chars in manifest or note frontmatter passes with a warning in summary.txt', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);

  // Manifest summary > 80 chars
  const longSummary = 'a'.repeat(81);
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: longSummary, claims: fids }
  ]));
  let r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: writer report p\/note-one: summary over 80 chars \(81\)$/m);

  // Note frontmatter summary > 80 chars
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'new', summary: 'ok summary', claims: fids }
  ]));
  writeFileSync(join(b, 'knowledge/p/note-one.md'), KN(longSummary));
  utimesSync(join(b, 'knowledge/p/note-one.md'), (started(d) + 5000) / 1000, (started(d) + 5000) / 1000);
  r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: note frontmatter summary over 80 chars in knowledge\/p\/note-one\.md$/m);
});

test('verify: skip entry summary >80 chars warns with the length', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  putIn(runFiles(d).manifest, JSON.stringify([
    { target: 'p/note-one', status: 'skip', reason: 'thin', summary: 'a'.repeat(84), claims: fids }
  ]));
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: writer report p\/note-one: summary over 80 chars \(84\)$/m);
});

test('verify: note source under work/ (a log path) is rejected as not re-checkable', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  putIn(runFiles(d).manifest, JSON.stringify([{ target: 'p/note-one', status: 'new', summary: 'ok summary', claims: fids }]));
  const f = join(b, 'knowledge/p/note-one.md');
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, KN().replace('source: src/a.ts', 'source: work/p/log/2026-01-01-0900-x.md'));
  utimesSync(f, (started(d) + 5000) / 1000, (started(d) + 5000) / 1000);
  let r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /note frontmatter source is a log path \(not re-checkable\) in knowledge\/p\/note-one\.md/);
  writeFileSync(f, KN());
  utimesSync(f, (started(d) + 5000) / 1000, (started(d) + 5000) / 1000);
  r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: note source under work/<p>/docs/ (a bank work doc) is accepted; log and archive paths are rejected', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  putIn(runFiles(d).manifest, JSON.stringify([{ target: 'p/note-one', status: 'new', summary: 'ok summary', claims: fids }]));
  const f = join(b, 'knowledge/p/note-one.md');
  mkdirSync(join(f, '..'), { recursive: true });
  const run = src => {
    writeFileSync(f, KN().replace('source: src/a.ts', `source: ${src}`));
    utimesSync(f, (started(d) + 5000) / 1000, (started(d) + 5000) / 1000);
    return verify(b, id);
  };
  assert.equal(run('work/p/docs/2026-01-01-x-report.md').status, 0);
  assert.equal(run('work/p/log/archive/2026-01-01-0900-x.md').status, 1);
  assert.equal(run('work/p/log/2026-01-01-0900-stub-ab12cd34.md').status, 1);
});

test('verify: new note written after started passes; unreported knowledge file does not halt', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); touch(b, 'knowledge/p/sneaky.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /^verified 1 reports$/m);
  assert.ok(!existsSync(join(d, 'staged.json'))); assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('verify: false receipt (new/updated note missing or mtime before started) is a warning, not a failure', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', {}); // note absent
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /^warn: false receipt: new note-one but knowledge\/p\/note-one\.md not written during run$/m);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: false receipt: new note-one/m);
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  r = verify(b, id); assert.equal(r.status, 0); assert.match(r.stdout, /warn: false receipt: new note-one but .* not written during run/);
  rep(d, 'w1', { status: 'updated' }); r = verify(b, id); assert.equal(r.status, 0); assert.match(r.stdout, /warn: false receipt: updated/);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), '');
});

test('verify: skip naming a note touched after started warns; untouched or absent path has no warning', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', reason: 'dup-note', summary: 'dup note' }); assert.equal(verify(b, id).status, 0);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  let r = verify(b, id); assert.equal(r.status, 0); assert.match(r.stdout, /warn: false receipt: skip note-one but knowledge\/p\/note-one\.md changed during run/);
  rmSync(join(b, 'knowledge/p/note-one.md')); r = verify(b, id); assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /false receipt/);
});

test('verify: skip naming a note written by another report of the same run passes', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: id1 }, { id: id2 }]));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', { claims: [id1] }); rep(d, 'w2', { status: 'skip', reason: 'dup-note', summary: 'dup note', claims: [id2] }); // both reports name p/note-one
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w1', { status: 'updated', claims: [id1] }); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  const mf = runFiles(d).manifest;
  if (existsSync(mf)) {
    const entries = JSON.parse(readFileSync(mf, 'utf8')).filter(e => e.status !== 'updated');
    writeFileSync(mf, JSON.stringify(entries, null, 1) + '\n');
  }
  r = verify(b, id); assert.match(r.stdout, /warn: false receipt: skip .* changed during run/); // no writing report at all
});

test('verify: skip report with note untouched passes; touching fails unless written by another report of same run', () => {
  const { b, id, d } = flow(), id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: id1, claim: 'claim text', log: '2026-01-01-0100-a.md' }, { id: id2, claim: 'claim two', log: '2026-01-01-0100-a.md' }]));
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', reason: 'in-repo', summary: 'already in repo', claims: [id1, id2] });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  const sum = readFileSync(runFiles(d).summary, 'utf8');
  assert.match(sum, /^skip in-repo: 1$/m);

  // note touched after started without writing report fails
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /warn: false receipt: skip note-one but knowledge\/p\/note-one\.md changed during run/);

  // skip with note written by another report (updated) passes
  rep(d, 'w1', { status: 'skip', reason: 'in-repo', summary: 'already in repo', claims: [id1] });
  rep(d, 'w2', { status: 'updated', claims: [id2] });
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: status dup rejected', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', { status: 'dup' });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /status 'dup' not in new\|updated\|skip/);
});

test('verify: skip without reason rejected, skip with each valid reason passes', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);

  // Skip without reason fails
  rep(d, 'w1', { status: 'skip', summary: 'plain summary without reason' });
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /skip needs reason in in-repo\|dup-note\|thin\|pointer/);

  // Invalid reason fails
  rep(d, 'w1', { status: 'skip', reason: 'invalid-reason', summary: 'some summary' });
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /skip needs reason in in-repo\|dup-note\|thin\|pointer/);

  // Each valid reason passes
  for (const reason of ['in-repo', 'dup-note', 'thin', 'pointer', 'unstable', 'procedure', 'user-ordered']) {
    rep(d, 'w1', { status: 'skip', reason, summary: `skipped because ${reason}` });
    r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  }
});

test('verify: missing claims or ungrepped non-boolean rejected in report schema', () => {
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 'ok' }), ['claims must be a non-empty array']);
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 'ok', claims: [] }), ['claims must be a non-empty array']);
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 'ok', claims: ['c1'], ungrepped: 'yes' }), ['ungrepped must be boolean']);
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 'ok', claims: ['c1'], ungrepped: true }), []);
});

test('verify: entry with bad skipped_before fails', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', { skipped_before: '2026-10-01' });
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /bad writer report p\/note-one: skipped_before/);
});

test('verify: skip-only target listing subset of 2-claim group fails and names missing id', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: id1 }, { id: id2 }]));
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', reason: 'in-repo', summary: 'skipped note', claims: [id1] });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`claim id '${id2.replace(/\./g, '\\.')}' missing from writer manifest`));
});

test('verify: skip-only target listing whole group passes', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: id1 }, { id: id2 }]));
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', reason: 'in-repo', summary: 'skipped note', claims: [id1, id2] });
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: skip naming id outside group fails', () => {
  const { b, id, d } = flow(), fid = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'))[0].id;
  touch(b, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', { status: 'skip', reason: 'in-repo', summary: 'skipped note', claims: [fid, '2026-01-01-9999-z.md:1:1'] });
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /invented claim id '2026-01-01-9999-z\.md:1:1' in writer report p\/note-one/);
});

test('verify: mixed target (updated plus skip listing one id) passes', () => {
  const { b, id, d } = flow();
  const id1 = '2026-01-01-0100-a.md:2:1', id2 = '2026-01-01-0100-a.md:5:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: id1 }, { id: id2 }]));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const entries = [
    { target: 'p/note-one', status: 'updated', summary: 'updated note', claims: [id2] },
    { target: 'p/note-one', status: 'skip', reason: 'thin', summary: 'thin claim', claims: [id1] }
  ];
  putIn(runFiles(d).manifest, JSON.stringify(entries, null, 1) + '\n');
  writeFileSync(join(runFiles(d).dir, 'write', 'w1.json'), JSON.stringify(entries));
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: mixed target across two logs - skip line names its claim, updated line loses the skipped log', () => {
  const { b, id, d } = flow(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md';
  const idA = `${A}:2:1`, idB = `${B}:2:1`;
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: idA, scope: 'p', claim: 'claim text', log: A }, { id: idB, scope: 'p', claim: 'other text', log: B }]));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const entries = [
    { target: 'p/note-one', status: 'updated', summary: 'updated note', claims: [idA] },
    { target: 'p/note-one', status: 'skip', reason: 'in-repo', summary: 'skip B', claims: [idB] }
  ];
  putIn(runFiles(d).manifest, JSON.stringify(entries, null, 1) + '\n');
  writeFileSync(join(runFiles(d).dir, 'write', 'w1.json'), JSON.stringify(entries));
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  const sum = readFileSync(runFiles(d).summary, 'utf8');
  assert.ok(sum.includes('skip in-repo: 1'), sum); // skip summarized as a count line per reason
  const upd = sum.split('\n').find(l => l.startsWith('updated note-one:'));
  assert.ok(upd.includes(`(src: ${A})`) && !upd.includes(B), upd); // updated src no longer credits the skip-only log
});

test('verify: status invalidated rejected', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  for (const status of ['invalidated', 'already-in-bank']) {
    rep(d, 'w1', { status });
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, new RegExp(`bad writer report p/note-one: status '${status}' not in new\\|updated\\|skip`)); assert.match(r.stdout, /verify failed/);
  }
});

test('verify: fact id in no report is error', () => {
  const { b, id, d } = flow(), fid = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'))[0].id;
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rmSync(join(d, 'writer'), { recursive: true, force: true }); // no report at all
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, new RegExp(`claim id '${fid.replace(/\./g, '\\.')}' missing from writer manifest`)); assert.match(r.stdout, /verify failed/);
  const otherId = '2026-01-01-0200-b.md:3:1';
  putIn(runFiles(d).claimsFact, JSON.stringify([{ id: fid }, { id: otherId }]));
  rep(d, 'w1', { claims: [fid] }); r = verify(b, id); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, new RegExp(`claim id '${otherId.replace(/\./g, '\\.')}' missing from writer manifest`)); assert.doesNotMatch(r.stdout, new RegExp(`claim id '${fid.replace(/\./g, '\\.')}' missing`));
  touch(b, 'knowledge/p/other.md', started(d) - 5000); rep(d, 'w2', { target: 'p/other', status: 'skip', reason: 'in-repo', claims: [otherId] }); r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  rep(d, 'w3', { target: 'p/ghost', claims: ['invented:1:1'] }); r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stdout, /invented claim id 'invented:1:1' in writer report p\/ghost/);
});

test('verify: slug/path/src derived from target', () => {
  const { b, id, d } = flow(), A = '2026-01-01-0100-a.md', B = '2026-01-01-0200-b.md';
  const claims = [`${A}:2:1`, `${A}:5:2`, `${B}:3:1`];
  putIn(runFiles(d).claimsFact, JSON.stringify(claims.map(id => ({ id }))));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', { claims });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`^new note-one: adds note one \\(src: ${A.replace(/\./g, '\\.')}, ${B.replace(/\./g, '\\.')}\\)$`, 'm')); // slug = last segment, src = distinct logs of the claim ids
  rmSync(join(b, 'knowledge/p/note-one.md')); r = verify(b, id); assert.equal(r.status, 0); assert.match(r.stdout, /warn: false receipt: new note-one but knowledge\/p\/note-one\.md not written during run/); // path = knowledge/<target>.md
  assert.deepEqual(validateReport({ target: 'p/note-one', status: 'new', summary: 's', claims: ['c1'] }), []);
  assert.deepEqual(validateReport({ target: 'note-one', status: 'new', summary: 's', claims: ['c1'] }), ["target 'note-one' must be <scope>/<slug>"]);
  for (const t of ['p/../x', 'a/b/c', 'p/.']) assert.equal(validateReport({ target: t, status: 'new', summary: 's', claims: ['c1'] }).length, 1, t);
});

test('verify: units.json without started fails (older run dir); malformed started too', () => {
  const { b, id, d } = flow(), f = join(d, 'units.json'), u = readJson(f);
  for (const bad of [undefined, 'x', null]) { writeFileSync(f, JSON.stringify({ ...u, started: bad })); const r = verify(b, id); assert.equal(r.status, 1); assert.match(r.stderr, /run predates verify; rerun curate prep/); }
});

test('verify: bad report schema, writer report validation', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', KN(), 0);
  rep(d, 'w1', { status: 'weird' }); assert.match(verify(b, id).stdout, /status 'weird' not in new\|updated\|skip/);
  rep(d, 'w1', { summary: '' }); assert.match(verify(b, id).stdout, /summary missing/);
  rep(d, 'w1', { target: 'p/a/b' }); assert.match(verify(b, id).stdout, /target 'p\/a\/b' must be <scope>\/<slug>/);
});

test('verify: success writes summary, index untouched, rerun ok', () => {
  const { b, d } = flow();
  put(b, 'unrelated.txt', 'dirty\n', 0);
  const r0 = run(b, 'curate', 'prep', '--project', 'p'); // second run
  const d2 = join(b, '.cache/curate', runId(r0.stdout));
  putIn(runFiles(d2).extractOut(1), readFileSync(runFiles(d).extractOut(1)));
  const id2 = runId(r0.stdout); assert.equal(run(b, 'curate', 'validate', '--run', id2).status, 0);
  // Contract: verify needs drafts.json covering every lesson claim in any verified run dir
  const lessons2 = JSON.parse(readFileSync(runFiles(d2).claimsLesson, 'utf8'));
  putIn(runFiles(d2).drafts, JSON.stringify([
    { target: 'rules/global/c.md', skip: 'no-evidence', reason: 'lesson', decline_hint: 'rules/global/c.md', claims: lessons2.map(x => x.id) }
  ], null, 1) + '\n');
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d2, 'w1', {});
  const r = verify(b, id2);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^new note-one: adds note one \(src: 2026-01-01-0100-a\.md\)$/m);
  assert.equal(readFileSync(runFiles(d2).summary, 'utf8').trim().split('\n').filter(l => !l.startsWith('warn: dropped unknown-project:ghost')).length, 1);
  assert.equal(g(b, 'diff', '--cached', '--name-only'), ''); // stage no longer touches the index
  assert.match(r.stdout, /^verified 1 reports$/m); assert.ok(!existsSync(join(d2, 'staged.json')));
  assert.equal(verify(b, id2).status, 0); // idempotent
  assert.doesNotMatch(g(b, 'diff', '--cached', '--name-only'), /unrelated/);
  writeFileSync(join(b, 'unrelated.txt'), 'dirty\n');
  assert.equal(verify(b, id2).status, 0);
});

// Run ids are second-resolution: two preps for one project in the same second must not alias
// into one run dir. runDir resolves deterministically: newest-mtime run dir for the project.
test('prep: two runs in one second get distinct run ids; runDir picks the newest run dir', () => {
  const b = prepBank();
  const r1 = run(b, 'curate', 'prep', '--project', 'p'), r2 = run(b, 'curate', 'prep', '--project', 'p');
  const id1 = runId(r1.stdout), id2 = runId(r2.stdout);
  assert.notEqual(id2, id1, `run ids collide: ${id1}`);
  assert.equal(JSON.parse(readFileSync(join(runDir(b, 'p'), 'units.json'), 'utf8')).run, id2);
});

test('verify: legacy todos-done.json in the run dir is ignored; no todo lines in summary', () => {
  const { b, id, d } = flow();
  put(b, 'work/p/backlog/done/item-x-2026-10-01.md', 'closed\n', 0);
  writeFileSync(join(d, 'todos-done.json'), JSON.stringify([
    { target: 'item-x', claim: 'do the thing', log: '2026-01-01-0100-a.md', outcome: 'todo-closed' }
  ]));
  rep(d, 'w1', {}); touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /todo/);
  assert.ok(!readFileSync(runFiles(d).summary, 'utf8').includes('todo'));
  assert.match(r.stdout, /^verified 1 reports$/m);
  const c = commitC(b, id); assert.equal(c.status, 0, c.stdout + c.stderr); // commit body matches summary.txt
  const body = g(b, 'log', '-1', '--format=%b').split('\n');
  assert.ok(!body.some(l => l.includes('todo')), body.join('\n'));
  assert.ok(body.some(l => l.includes('2026-01-01-0100-a.md -> knowledge:note-one')));
});

test('summaryLines: writes one line each, skips one count line per reason', () => {
  const reports = [
    { target: 'p/note-one', status: 'new', summary: 'adds note one', claims: ['l1.md:2:1'] },
    { target: 'p/skipped', status: 'skip', reason: 'thin', summary: 'thin note', claims: ['l2.md:2:1'] },
  ];
  assert.deepEqual(summaryLines(reports), ['new note-one: adds note one (src: l1.md)', 'skip thin: 1']);
});

test('verify: summary prints skip counts per reason and no todo lines', () => {
  const { b, id, d, A } = flow();
  const batch = JSON.parse(readFileSync(runFiles(d).extractOut(1), 'utf8'));
  batch[A].push({ log: A, line: 4, claim: 'fact two', label: 'fact', scope: 'p', section: 's' });
  putIn(runFiles(d).extractOut(1), JSON.stringify(batch));
  assert.equal(run(b, 'curate', 'validate', '--run', id).status, 0);
  const ids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  put(b, 'knowledge/p/note-one.md', KN(), 0); rep(d, 'w1', { claims: [ids[0]] });
  rep(d, 'w2', { target: 'p/skipped', status: 'skip', reason: 'thin', summary: 'thin note', claims: [ids[1]] });
  const s = verify(b, id);
  assert.equal(s.status, 0, s.stdout);
  assert.match(s.stdout, /^new note-one: adds note one \(src: /m);
  assert.match(s.stdout, /^skip thin: 1$/m);
  assert.doesNotMatch(s.stdout, /todo/);
});

const item = (b, id) => readFileSync(join(b, `work/p/backlog/${id}.md`), 'utf8');

test('verify: does not write backlog', () => {
  const { b, id, d } = flow();
  rep(d, 'w1', {}); touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(b, 'work/p/backlog/item-x.md')));
  put(b, 'work/p/backlog/item-x.md', '# X\nTodo:\n', 0); assert.equal(verify(b, id).status, 0); assert.equal(item(b, 'item-x'), '# X\nTodo:\n');
  assert.ok(!existsSync(join(d, 'todos.json'))); // todos.json not written by validate
});

test('appendTodo: existing line is not appended twice', () => {
  const c = appendTodo('# X\nTodo:\n', '- [ ] a (src: l.md)');
  assert.equal(appendTodo(c, '- [ ] a (src: l.md)'), c);
});

test('verify: accepts subject note with per-fact (source: ...) and rejects log-path per-fact source', () => {
  const { b, id, d } = flow();
  put(b, 'knowledge/p/note-one.md', '---\ncreated: 2026-11-22\nsummary: Subject\n---\n- Fact one (source: src/a.ts)\n');
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {});
  assert.equal(verify(b, id).status, 0);
  put(b, 'knowledge/p/note-one.md', '---\ncreated: 2026-11-22\nsummary: Subject\n---\n- Fact one (source: work/p/log/2026-01-01-x.md)\n');
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  const bad = verify(b, id);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /log path/);
});

// --- drafter output checks in verify ---
const wDrafts = (d, arr) => putIn(runFiles(d).drafts, JSON.stringify(arr));

test('verify: rule target cannot use another project scope', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/other/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid] }]);
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /scope.*rules\/other\/my-rule\.md/);
  wDrafts(d, [{ target: 'rules/global/my-rule.md', summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid] }]);
  const global = verify(b, id);
  assert.equal(global.status, 0, global.stdout);
});

test('verify: checks the rule frontmatter apply will publish without blocking existing defects', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid] }]);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'Rule body\n');
  put(b, target, '---\nsource: https://example.com\nsource: commit 1234\ncreated: 2026-01-01\n---\nOld rule\n');
  let r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /lesson source must be external evidence/);
  put(b, target, '---\nsource: https://example.com\ncreated: 2026-01-01\n---\nOld rule\n');
  r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: rejects unsupported rule frontmatter', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'commit abcd', decline_hint: 'none', claims: [lid] }]);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), '---\npaths: [secret]\n---\nRule body\n');
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /frontmatter 'paths:' is not supported/);
});

test('verify: draft without staged file warns', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  wDrafts(d, [{ target, summary: 'my rule', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: draft rules\/p\/my-rule\.md: staged file missing$/m);
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: rule draft summary required; over 80 chars warns', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  const draft = o => wDrafts(d, [{ target, quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', claims: [lid], ...o }]);
  for (const summary of ['', '  ', undefined]) {
    draft({ summary });
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/p\/my-rule\.md: summary missing/);
  }
  draft({ summary: 'x'.repeat(81) });
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: draft rules\/p\/my-rule\.md: summary over 80 chars \(81\)$/m);
  draft({ summary: 'x'.repeat(80) });
  r = verify(b, id); assert.equal(r.status, 0, r.stdout); assert.doesNotMatch(r.stdout, /warn: (?!dropped unknown-project:ghost)/);
});

test('verify: malformed or non-array writer manifest is one clear error, not per-claim "missing"', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  for (const body of ['{not json', '{"target":"p/note-one"}']) {
    putIn(runFiles(d).manifest, body);
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /writer manifest: not a JSON array/);
    assert.doesNotMatch(r.stdout, /missing from writer manifest/);
  }
});

test('verify: malformed writer manifest fails even with no fact claims', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  putIn(runFiles(d).claimsFact, '[]');
  putIn(runFiles(d).manifest, 'oops');
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /writer manifest: not a JSON array/);
});

test('verify: skip requires valid skip value and non-empty reason; skip declined is rejected', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';

  wDrafts(d, [{ target, skip: 'invalid-reason', reason: 'x', decline_hint: 'h', claims: [lid] }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: bad skip reason 'invalid-reason'/);

  wDrafts(d, [{ target, skip: 'declined', reason: 'prior decline', decline_hint: 'h', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: bad skip reason 'declined'/);

  for (const skip of ['no-evidence', 'not-rule', 'user-ordered', 'covered']) {
    wDrafts(d, [{ target, skip, decline_hint: 'h', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`draft rules/p/my-rule\\.md: skip ${skip} needs reason`));

    wDrafts(d, [{ target, skip, reason: '   ', decline_hint: 'h', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`draft rules/p/my-rule\\.md: skip ${skip} needs reason`));

    wDrafts(d, [{ target, skip, reason: 'valid one-line reason', decline_hint: 'h', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  }
});

test('verify: declined_before validation and commit body has no (declined-skip)', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/global/no-repeat.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'global'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule body\n');

  const validDb = { summary: 'earlier declined summary', src: '2026-10-01-a.md', run: '20261001-120000-p', date: '2026-10-01' };
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', declined_before: validDb, claims: [lid] }]);
  let r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);

  for (const badDb of [
    null,
    'str',
    [],
    { ...validDb, summary: '' },
    { ...validDb, src: '  ' },
    { ...validDb, run: 123 },
    { summary: 's', src: 'a', run: 'r' },
  ]) {
    wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', declined_before: badDb, claims: [lid] }]);
    r = verify(b, id);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/global\/no-repeat\.md: bad declined_before/);
  }

  // All skipped with valid reason -> commit succeeds without apply.json and commit body has no (declined-skip)
  wDrafts(d, [{ target, skip: 'no-evidence', reason: 'no user quote or file:line in log', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  assert.equal(verify(b, id).status, 0);
  const R = { ...JSON.parse(readFileSync(join(d, 'units.json'), 'utf8')), dir: d };
  const outs = outcomeLines(R, [], []);
  assert.ok(!outs.join('\n').includes('declined-skip'), outs.join('\n'));
  const c = commitC(b, id);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  const body = g(b, 'log', '-1', '--format=%b');
  assert.doesNotMatch(body, /declined-skip/);
});

test('verify: non-skip draft requires decline_hint and valid non-log evidence quote', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');

  // missing decline_hint
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', claims: [lid] }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  // empty decline_hint
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: '   ', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  // non-string decline_hint
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 123, claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  // quote missing
  wDrafts(d, [{ target, summary: 's', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  // quote empty / non-string
  wDrafts(d, [{ target, summary: 's', quote: '  ', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  wDrafts(d, [{ target, summary: 's', quote: 42, decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote missing/);

  // quote is log line citations
  for (const badQuote of [
    'log work/p/log/2026-01-01-0100-a.md:12: user said something',
    'work/p/log/2026-01-01-0100-a.md:12',
    'work/proj/log/session.md:10',
    'log some/file.js:10',
    'just plain text quote',
  ]) {
    wDrafts(d, [{ target, summary: 's', quote: badQuote, decline_hint: 'rules/global/x.md', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/p\/my-rule\.md: quote is a log line, not evidence/);
  }

  // valid quote formats pass
  for (const goodQuote of [
    'user 2026-01-01 "hello"',
    'commit 1a2b3c4d',
    'bin/curate-verify.mjs:100',
    'src/index.ts:42',
  ]) {
    wDrafts(d, [{ target, summary: 's', quote: goodQuote, decline_hint: 'rules/global/x.md', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  }

  // log miss-record citation: allowed when the cited line carries its own (source: …)
  put(b, 'work/p/log/2026-01-01-0700-miss.md', `---\nsession: sess-m7\n---\nDone:\nnone\nFailures:\n- push went straight to main, 20 min lost (source: bin/git.mjs:42)\nLessons:\n- (user 2026-01-01 "always PR") push via PR\nFacts:\n- none\nOpen:\n- none\n`);
  wDrafts(d, [{ target, summary: 's', quote: 'work/p/log/2026-01-01-0700-miss.md:7', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);

  // archive log miss-record citation: allowed when cited line in archive carries (source: …)
  put(b, 'work/p/log/archive/2026-01-01-0800-archmiss.md', `---\nsession: sess-arch\n---\nDone:\nnone\nFailures:\n- archived miss line (source: bin/foo.mjs:10)\nLessons:\n- none\nFacts:\n- none\nOpen:\n- none\n`);
  wDrafts(d, [{ target, summary: 's', quote: 'work/p/log/archive/2026-01-01-0800-archmiss.md:7', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);

  // citing the claim's own log line is not a witness
  const own = lid.split(':');
  wDrafts(d, [{ target, summary: 's', quote: `work/p/log/${own[0]}:${own[1]}`, decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /quote cites the claim's own log line/);

  // a log line without its own (source: …) is not a recorded miss
  wDrafts(d, [{ target, summary: 's', quote: 'work/p/log/2026-01-01-0700-miss.md:9', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited log line has no \(source: /);

  // a work/<p>/docs/ line is a non-log path: it needs no (source: …), only an existing line
  put(b, 'work/other/docs/2026-01-01-plan.md', '# Plan\n\nstep one\nstep two\n');
  wDrafts(d, [{ target, summary: 's', quote: 'work/other/docs/2026-01-01-plan.md:3', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  wDrafts(d, [{ target, summary: 's', quote: 'work/other/docs/2026-01-01-plan.md:9', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited line out of range: work\/other\/docs\/2026-01-01-plan\.md:9/);
  wDrafts(d, [{ target, summary: 's', quote: 'work/other/docs/missing.md:1', decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /cited line unreadable: work\/other\/docs\/missing\.md:1/);

  // a work/ path that reaches a log line through ., .. or // is still a log citation
  for (const q of [
    'work/p/docs/../log/2026-01-01-0700-miss.md:9',
    'work/p/./log/2026-01-01-0700-miss.md:9',
    'work//p/log/2026-01-01-0700-miss.md:9',
  ]) {
    wDrafts(d, [{ target, summary: 's', quote: q, decline_hint: 'rules/global/x.md', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 1, `${q}\n${r.stdout}`);
    assert.match(r.stdout, /cited log line has no \(source: /, q);
  }
  wDrafts(d, [{ target, summary: 's', quote: `work/p/docs/../log/${own[0]}:${own[1]}`, decline_hint: 'rules/global/x.md', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /quote cites the claim's own log line/);

  // a work/ path that escapes the bank is not evidence
  const outside = join(b, '..', `verify-outside-${process.pid}.txt`);
  writeFileSync(outside, 'l1\nl2\n');
  try {
    const q = `work/../../verify-outside-${process.pid}.txt:1`;
    wDrafts(d, [{ target, summary: 's', quote: q, decline_hint: 'rules/global/x.md', claims: [lid] }]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /cited path outside the bank: work\/\.\.\/\.\.\/verify-outside-/);
  } finally {
    rmSync(outside, { force: true });
  }
});

test('verify --json: unparsable drafts.json is a drafter error line, not a crash', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  putIn(runFiles(d).drafts, '[{"target": ');
  const r = runT(b, 'curate', 'verify', '--run', id, '--json');
  assert.equal(r.status, 1, r.stderr);
  const res = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(res.drafter.length, 1);
  assert.match(res.drafter[0], /^drafts\.json: not JSON/);
});

test('verify: draft claims invariant vs claims-lesson.json', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');

  // draft has no/empty claims
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h' }]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: claims must be a non-empty array of strings/);

  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: claims must be a non-empty array of strings/);

  // skip draft has no decline_hint
  wDrafts(d, [{ target, skip: 'no-evidence', reason: 'no evidence', claims: [lid] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /draft rules\/p\/my-rule\.md: decline_hint missing/);

  // lesson id in no draft
  wDrafts(d, [{ target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: ['other.md:1:1'] }]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`claim ${lid.replace(/\./g, '\\.')} not in any draft`));
  assert.match(r.stdout, /claim other\.md:1:1 not in claims-lesson\.json/);

  // id in two drafts
  const t2 = 'rules/p/my-rule-2.md';
  putIn(runFiles(d).draftFile(t2), 'rule 2');
  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [lid] },
    { target: t2, summary: 's2', quote: 'user 2026-01-01 "y"', decline_hint: 'h2', claims: [lid] },
  ]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`claim ${lid.replace(/\./g, '\\.')} in more than one draft`));

  // duplicate target in drafts is rejected by verify
  const lid2 = '2026-01-01-0100-a.md:5:1';
  const lessonsOrig = readFileSync(runFiles(d).claimsLesson, 'utf8');
  putIn(runFiles(d).claimsLesson, JSON.stringify([...JSON.parse(lessonsOrig), { id: lid2 }]));
  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [lid] },
    { target, summary: 's2', quote: 'user 2026-01-01 "y"', decline_hint: 'h', claims: [lid2] },
  ]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`duplicate draft target ${target.replace(/\./g, '\\.')}`));
  // repair merges the duplicate (claims union, first entry wins), so verify then passes the merged set
  const log = console.log;
  console.log = () => {};
  try { repair({ dir: d, staged: false }); } finally { console.log = log; }
  const merged = JSON.parse(readFileSync(runFiles(d).drafts, 'utf8'));
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].claims, [lid, lid2]);
  assert.equal(merged[0].summary, 's');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  putIn(runFiles(d).claimsLesson, lessonsOrig);

  // full valid set passes
  wDrafts(d, [
    { target, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'h', claims: [lid] },
  ]);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('lessonGroups: returns target -> ids from drafts.json and merges repeated target', () => {
  const dir = tmp('test-lesson-groups-');
  mkdirSync(dir, { recursive: true });
  putIn(runFiles(dir).drafts, JSON.stringify([
    { target: 'rules/a.md', claims: ['c1', 'c2'] },
    { target: 'rules/b.md', claims: ['c3'] },
    { target: 'rules/a.md', claims: ['c4'] },
  ]));
  const m = lessonGroups({ dir });
  assert.deepEqual(m.get('rules/a.md'), ['c1', 'c2', 'c4']);
  assert.deepEqual(m.get('rules/b.md'), ['c3']);
  assert.equal(lessonGroups({ dir: '/nonexistent-' + Date.now() }).size, 0);
  rmSync(dir, { recursive: true, force: true });
});

test('lessonGroups: reports malformed drafts.json on stderr and returns empty Map', () => {
  const dir = tmp('test-lesson-groups-malformed-');
  mkdirSync(dir, { recursive: true });
  const capture = fn => {
    const orig = console.error;
    const lines = [];
    console.error = (...args) => lines.push(args.join(' '));
    try {
      const res = fn();
      return { res, err: lines.join('\n') };
    } finally {
      console.error = orig;
    }
  };

  // 1. Absent file: silent, empty Map
  const { res: rAbsent, err: errAbsent } = capture(() => lessonGroups({ dir: '/nonexistent-' + Date.now() }));
  assert.equal(rAbsent.size, 0);
  assert.equal(errAbsent, '');

  // 2. Empty file: JSON.parse error
  putIn(runFiles(dir).drafts, '');
  const { res: rEmpty, err: errEmpty } = capture(() => lessonGroups({ dir }));
  assert.equal(rEmpty.size, 0);
  assert.match(errEmpty, /^bank: curate: drafts\.json malformed: /);

  // 3. Truncated JSON
  putIn(runFiles(dir).drafts, '[{"target": "a"');
  const { res: rTrunc, err: errTrunc } = capture(() => lessonGroups({ dir }));
  assert.equal(rTrunc.size, 0);
  assert.match(errTrunc, /^bank: curate: drafts\.json malformed: /);

  // 4. Valid {} object (not an array)
  putIn(runFiles(dir).drafts, '{}');
  const { res: rObj, err: errObj } = capture(() => lessonGroups({ dir }));
  assert.equal(rObj.size, 0);
  assert.equal(errObj, 'bank: curate: drafts.json malformed: not a JSON array');

  rmSync(dir, { recursive: true, force: true });
});

test('readReports: reports malformed manifest.json on stderr and returns empty array', () => {
  const dir = tmp('test-read-reports-malformed-');
  mkdirSync(runFiles(dir).dir + '/write', { recursive: true });
  const capture = fn => {
    const orig = console.error;
    const lines = [];
    console.error = (...args) => lines.push(args.join(' '));
    try {
      const res = fn();
      return { res, err: lines.join('\n') };
    } finally {
      console.error = orig;
    }
  };

  // 1. Absent manifest file (and no writer dir): silent, empty array
  const { res: rAbsent, err: errAbsent } = capture(() => readReports({ dir: '/nonexistent-' + Date.now() }));
  assert.deepEqual(rAbsent, []);
  assert.equal(errAbsent, '');

  // 2. Empty file: JSON.parse error
  putIn(runFiles(dir).manifest, '');
  const { res: rEmpty, err: errEmpty } = capture(() => readReports({ dir }));
  assert.deepEqual(rEmpty, []);
  assert.match(errEmpty, /^bank: curate: write\/manifest\.json malformed: /);

  // 3. Truncated JSON
  putIn(runFiles(dir).manifest, '[{"target": "a"');
  const { res: rTrunc, err: errTrunc } = capture(() => readReports({ dir }));
  assert.deepEqual(rTrunc, []);
  assert.match(errTrunc, /^bank: curate: write\/manifest\.json malformed: /);

  // 4. Valid {} object (not an array)
  putIn(runFiles(dir).manifest, '{}');
  const { res: rObj, err: errObj } = capture(() => readReports({ dir }));
  assert.deepEqual(rObj, []);
  assert.equal(errObj, 'bank: curate: write/manifest.json malformed: not a JSON array');

  rmSync(dir, { recursive: true, force: true });
});



// --- skill drafts in verify ---
const skillSetup = () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const stage = (target, body = 'skill body\n') => { mkdirSync(join(d, target, '..'), { recursive: true }); putIn(runFiles(d).draftFile(target), body); };
  const draft = (target, over = {}) => ({ target, summary: 's', quote: 'user 2026-01-01 "hello"', description: 'Use when doing x.', decline_hint: 'skills/global/x/SKILL.md', claims: [lid], ...over });
  return { b, id, d, lid, stage, draft };
};

test('verify: valid new skill draft passes', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  stage(t); wDrafts(d, [draft(t)]);
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /warn: (?!dropped unknown-project:ghost)/);
});

test('verify: skill draft missing summary fails', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  const dr = draft(t); delete dr.summary;
  stage(t); wDrafts(d, [dr]);
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`skill draft ${t}: summary missing`));
});

test('verify: skill draft summary over 80 chars warns', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  stage(t); wDrafts(d, [draft(t, { summary: 'a'.repeat(81) })]);
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`warn: skill draft ${t}: summary over 80 chars`));
});

test('verify: bad skill drafts fail with skill draft / target message', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  const nodesc = draft(t); delete nodesc.description;
  const cases = [
    [nodesc, new RegExp(`skill draft ${t}: description`)],
    [draft(t, { description: 'a'.repeat(251) }), new RegExp(`skill draft ${t}: description .*250`)],
    [draft(t, { description: 'two\nlines' }), new RegExp(`skill draft ${t}: description .*one line`)],
    [draft(t, { description: 'tab\there' }), new RegExp(`skill draft ${t}: description .*one line`)],
    [draft(t, { description: 'a b' }), new RegExp(`skill draft ${t}: description .*one line`)],
    [draft(t, { description: 'a b' }), new RegExp(`skill draft ${t}: description .*one line`)],
    [draft(t, { description: `it's "both"` }), new RegExp(`skill draft ${t}: description has a double quote`)],
    [draft(t, { description: `it's C:\\x` }), new RegExp(`skill draft ${t}: description has a double quote`)],
    [draft(t, { from: 'skills/global/y/SKILL.md' }), new RegExp(`skill draft ${t}: from not allowed`)],
  ];
  stage(t);
  for (const [dr, re] of cases) {
    wDrafts(d, [dr]);
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, re);
  }
  assert.equal(draft(t, { description: 'a'.repeat(250) }).description.length, 250);
  wDrafts(d, [draft(t, { description: 'a'.repeat(250) })]);
  assert.equal(verify(b, id).status, 0);
  // staged file missing
  const t2 = 'skills/global/y/SKILL.md';
  wDrafts(d, [draft(t2)]);
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`warn: skill draft ${t2}: staged file missing`));
  // targets outside the layer
  for (const bad of ['skills/global/../x/SKILL.md', 'agent-skills/x/SKILL.md']) {
    stage(bad.replace('/../', '/_/'));
    wDrafts(d, [draft(bad)]);
    r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, new RegExp(`target ${bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} not under rules/ or skills/<scope>/<name>/SKILL\\.md`));
  }
});

test('verify: staged skill body with frontmatter fails', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  stage(t, '---\nname: x\n---\nbody\n'); wDrafts(d, [draft(t)]);
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`skill draft ${t}: staged body has frontmatter`));
});

test('verify: skill skips use DRAFT_SKIPS and need no staged file; null-layer target fails even for skip', () => {
  const { b, id, d, lid } = skillSetup();
  const skillSkipDraft = (target, skip, reason = 'r') => ({ target, skip, reason, decline_hint: 'h', claims: [lid] });
  wDrafts(d, [skillSkipDraft('skills/global/x/SKILL.md', 'not-rule')]);
  assert.equal(verify(b, id).status, 0);
  wDrafts(d, [skillSkipDraft('skills/global/x/SKILL.md', 'in-repo')]);
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /bad skip reason 'in-repo'/);
  wDrafts(d, [skillSkipDraft('skills/global/check-cases-x/SKILL.md', 'no-evidence', 'covered by check-cases')]);
  assert.equal(verify(b, id).status, 0);
  wDrafts(d, [skillSkipDraft('skills/global/check-cases-x/SKILL.md', 'covered', 'covered by check-cases')]);
  assert.equal(verify(b, id).status, 0);
  wDrafts(d, [skillSkipDraft('agent-skills/check-cases/SKILL.md', 'no-evidence', 'covered by check-cases')]);
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /target agent-skills\/check-cases\/SKILL\.md not under rules\/ or skills\/<scope>\/<name>\/SKILL\.md/);
});

test('verify: skill edit removing over half the lines warns, exit unchanged', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const t = 'skills/global/x/SKILL.md';
  const lines = n => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  put(b, t, `---\nname: x\ndescription: d\n---\n${lines(10)}`);
  wDrafts(d, [draft(t)]);
  stage(t, lines(4));
  let r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn: skill edit skills\/global\/x\/SKILL\.md removes 6 of 10 lines$/m);
  assert.ok(r.stdout.indexOf('warn:') < r.stdout.indexOf('verified'), r.stdout);
  stage(t, lines(8));
  r = verify(b, id); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /warn: (?!dropped unknown-project:ghost)/);
});

test('verify: rule draft from must be a bank file under rules/ or skills/, not the target', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/p/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'p'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  put(b, 'rules/p/old-rule.md', 'old\n');
  const draft = from => [{ target, from, summary: 's', quote: 'user 2026-01-01 "hello"', decline_hint: 'rules/global/x.md', claims: [lid] }];
  for (const from of ['../victim.txt', join(b, 'rules/p/old-rule.md'), target, 'rules/p/missing.md']) {
    wDrafts(d, draft(from));
    const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /draft rules\/p\/my-rule\.md: from /);
  }
  wDrafts(d, draft('rules/p/old-rule.md'));
  const r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

// Staged runs (units.json staged:true): writer notes live under <run>/stage/knowledge, not in the bank.
const stagedFlow = () => {
  const f = flow(), uf = join(f.d, 'units.json');
  writeFileSync(uf, JSON.stringify({ ...JSON.parse(readFileSync(uf, 'utf8')), staged: true }));
  return f;
};
const stagedTouch = (d, rel, ms) => touch(runFiles(d).stage, rel, ms);

test('verify: staged run accepts a new note present only under stage/knowledge', () => {
  const { b, id, d } = stagedFlow();
  stagedTouch(d, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('verify: staged run rejects a new note present only in the bank (false receipt)', () => {
  const { b, id, d } = stagedFlow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /warn: false receipt: new .* not written during run/);
});

test('verify: staged note older than started is a false receipt', () => {
  const { b, id, d } = stagedFlow();
  stagedTouch(d, 'knowledge/p/note-one.md', started(d) - 5000);
  rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /warn: false receipt: new .* not written during run/);
});

test('verify: an orphan staged file is left to repair, not rejected', () => {
  const { b, id, d } = stagedFlow();
  stagedTouch(d, 'knowledge/p/note-one.md', started(d) + 5000);
  stagedTouch(d, 'knowledge/p/deep/orphan-note.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
});

test('verify: staged run, skip entry needs no staged file', () => {
  const { b, id, d } = stagedFlow();
  rep(d, 'w1', { status: 'skip', reason: 'dup-note', summary: 'dup note' });
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('verify: unstaged run ignores stage/knowledge files', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  stagedTouch(d, 'knowledge/p/stray.md', started(d) + 5000);
  rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('verify: a project fact claim with no repo path is reported as a warn line and in summary.txt', () => {
  const { b, id, d } = flow();
  const facts = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8'));
  putIn(runFiles(d).claimsGrepped, JSON.stringify(facts.map(c => ({ ...c, ungrepped: true, gap: 'no-repo-path' }))));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: project p has no ## Repo path/m);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: project p has no ## Repo path/m);
});

test('verify: skill target scope is checked like a rule target: another project is rejected, global and run project pass', () => {
  const { b, id, d, stage, draft } = skillSetup();
  const bad = 'skills/other/x/SKILL.md';
  stage(bad); wDrafts(d, [draft(bad)]);
  const r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /target skills\/other\/x\/SKILL\.md not under/);
  for (const t of ['skills/global/x/SKILL.md', 'skills/p/x/SKILL.md']) {
    stage(t); wDrafts(d, [draft(t)]);
    const ok = verify(b, id); assert.equal(ok.status, 0, `${t}: ${ok.stdout}`);
  }
});

test('verify: a user quote must occur in the cited log; a commit sha must exist in the claim scope repo', () => {
  const { b, id, d } = flow();
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const lid = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].id;
  const target = 'rules/global/my-rule.md';
  mkdirSync(join(runFiles(d).draftDir, 'rules', 'global'), { recursive: true });
  putIn(runFiles(d).draftFile(target), 'rule content');
  const logName = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'))[0].log;
  put(b, `work/p/log/${logName}`, `${readFileSync(join(b, 'work/p/log', logName), 'utf8')}Lessons:\n- fetch first (user 2026-01-01 "fetch   before\nbranching", global)\n`);
  const draft = quote => wDrafts(d, [{ target, summary: 's', quote, decline_hint: 'h', claims: [lid] }]);

  draft('user 2026-01-01 "never invented by anyone"');
  let r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /user quote not found in the cited log: "never invented by anyone"/);

  draft('user 2026-01-01 "fetch before branching"');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);

  put(b, `work/p/log/${logName}`, `${readFileSync(join(b, 'work/p/log', logName), 'utf8')}- saw it (user 2026-01-01 "does the line \\"(test: x)\\" stay?", global)\n`);
  draft('user 2026-01-01 "does the line "(test: x)" stay?"');
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);

  const repo = tmp(); g(repo, 'init', '-q'); writeFileSync(join(repo, 'a'), 'x'); g(repo, 'add', '.'); g(repo, 'commit', '-q', '-m', 'init');
  const sha = g(repo, 'rev-parse', 'HEAD').trim();
  mkdirSync(join(b, 'knowledge/global'), { recursive: true });
  writeFileSync(join(b, 'knowledge/global/overview.md'), `## Repo path\n${repo}\n`);
  mkdirSync(join(b, 'knowledge/p'), { recursive: true });
  writeFileSync(join(b, 'knowledge/p/overview.md'), `## Repo path\n${repo}\n`);
  const lessons = JSON.parse(readFileSync(runFiles(d).claimsLesson, 'utf8'));
  putIn(runFiles(d).claimsLesson, JSON.stringify(lessons.map(c => ({ ...c, scope: 'p' }))));
  draft('commit deadbeefdeadbeef');
  r = verify(b, id); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /commit deadbeefdeadbeef not found in the cited repo/);
  draft(`commit ${sha}`);
  r = verify(b, id); assert.equal(r.status, 0, r.stdout);
});

test('verify: a claim dropped as unknown-project is listed in a warn line and in summary.txt', () => {
  const { b, id, d } = flow();
  putIn(runFiles(d).drops, JSON.stringify([{ id: 'a.md:7:1', claim: 'typo project point', scope: 'tpyo', reason: 'unknown-project:tpyo', label: 'drop' }]));
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000); rep(d, 'w1', {});
  const r = verify(b, id);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^warn: dropped unknown-project:tpyo a\.md:7:1: typo project point$/m);
  assert.match(readFileSync(runFiles(d).summary, 'utf8'), /^warn: dropped unknown-project:tpyo a\.md:7:1: typo project point$/m);
});

test('findings: a failing verify records each writer and drafter error with its target, and its warn lines', () => {
  const { b, id, d } = flow();
  mkdirSync(runFiles(d).dir + '/write', { recursive: true });
  const fids = JSON.parse(readFileSync(runFiles(d).claimsFact, 'utf8')).map(x => x.id);
  touch(b, 'knowledge/p/note-one.md', started(d) + 5000);
  putIn(runFiles(d).manifest, JSON.stringify([{ target: 'p/note-one', status: 'new', summary: 'a'.repeat(81), claims: [...fids, 'invented-id:1:1'] }]));
  putIn(runFiles(d).drafts, JSON.stringify([{ target: 'rules/p/x.md', claims: [] }]));
  const r = verify(b, id);
  assert.equal(r.status, 1, r.stdout);
  const F = readFindings(d).filter(f => f.step === 'verify');
  const inv = F.find(f => /invented claim id 'invented-id:1:1'/.test(f.message));
  assert.deepEqual([inv.severity, inv.step, inv.role, inv.target], ['error', 'verify', 'writer', 'p/note-one']);
  const dr = F.find(f => /claims must be a non-empty array/.test(f.message) && f.role === 'drafter');
  assert.deepEqual([dr.severity, dr.step, dr.target], ['error', 'verify', 'rules/p/x.md']);
  const w = F.find(f => f.severity === 'warn' && /summary over 80/.test(f.message));
  assert.deepEqual([w.step, w.target, w.message], ['verify', 'p/note-one', 'warn: writer report p/note-one: summary over 80 chars (81)']);
  const printed = r.stdout.split('\n').filter(l => l && l !== 'verify failed' && !l.startsWith('{'));
  assert.equal(F.length, printed.length, 'one finding per printed error or warn line');
});
