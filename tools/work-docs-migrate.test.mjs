import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp } from '../bin/testkit.mjs';
import { classify, citedIn } from './work-docs-migrate.mjs';

const base = { type: 'other', repoCiters: 0, durableCiters: 0, itemCiters: [], planOwners: [], logCiters: [], repoDocs: true, project: 'p' };
const pick = r => ({ class: r.class, dest: r.dest });

test('classify: stub-only citer uses the doc slug, not the stub id', () => {
  const r = classify('2026-11-01-foo-bar-report.md', { ...base, type: 'report', logCiters: ['2026-11-02-0900-stub-abc12345.md'] });
  assert.deepEqual(pick(r), { class: 'session:2026-11-01-foo-bar', dest: '2026-11-01-foo-bar/2026-11-01-foo-bar-report.md' });
});

test('classify: named log wins over stub and gives the earliest log slug', () => {
  const r = classify('2026-11-01-x-report.md', { ...base, type: 'report', logCiters: ['2026-11-03-1000-later.md', '2026-11-02-0900-stub-abc.md', '2026-11-02-1000-early-one.md'] });
  assert.equal(r.class, 'session:2026-11-02-early-one');
});

test('classify: plan owner wins over other citers', () => {
  const r = classify('2026-11-01-x-plan.md', { ...base, type: 'plan', itemCiters: ['a', 'b'], planOwners: ['b'], logCiters: ['2026-11-02-0900-named.md'] });
  assert.deepEqual(pick(r), { class: 'item:b', dest: 'b/2026-11-01-x-plan.md' });
});

test('classify: several citing items without a single plan owner is ?', () => {
  assert.equal(classify('2026-11-01-x-plan.md', { ...base, type: 'plan', itemCiters: ['a', 'b'] }).class, '?');
});

test('classify: repo-cited report is durable', () => {
  const r = classify('2026-11-01-x-report.md', { ...base, type: 'report', repoCiters: 1 });
  assert.deepEqual(pick(r), { class: 'repo:docs/reports/2026-11-01-x-report.md', dest: 'docs/reports/2026-11-01-x-report.md' });
});

test('classify: docless repo sends durable to bank docs', () => {
  const r = classify('2026-11-01-x-proposal.md', { ...base, type: 'proposal', repoDocs: false });
  assert.deepEqual(pick(r), { class: 'bank:docs/p/proposals/2026-11-01-x-proposal.md', dest: 'docs/p/proposals/2026-11-01-x-proposal.md' });
});

test('classify: companion py follows its report', () => {
  const r = classify('2026-11-01-x-parse.py', { ...base, companion: { class: 'item:z', dest: 'z/2026-11-01-x-report.md' } });
  assert.deepEqual(pick(r), { class: 'item:z', dest: 'z/2026-11-01-x-parse.py' });
});

test('classify: uncited file is ?', () => {
  assert.equal(classify('2026-11-01-x-report.md', { ...base, type: 'report' }).class, '?');
});

test('citedIn: basename inside a longer name is not a citer', () => {
  const f = 'x-plan.md', p = 'p';
  assert.equal(citedIn('see x-plan.md.', f, p), true);
  assert.equal(citedIn('see work/p/docs/x-plan.md)', f, p), true);
  assert.equal(citedIn('x-plan.md.txt', f, p), false);
  assert.equal(citedIn('y-x-plan.md', f, p), false);
  assert.equal(citedIn('x-plan.md-old', f, p), false);
});

test('cli: writes manifest.tsv from a temp bank', () => {
  const bank = tmp('wdm-'), repo = tmp('wdm-repo-');
  const w = (rel, t) => { const f = path.join(bank, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  w('work/p/docs/2026-11-01-a-plan.md', '#');
  w('work/p/docs/2026-11-01-b-report.md', '#');
  w('work/p/docs/2026-11-01-c-report.md', '#');
  w('work/p/docs/work-docs-cleanup/manifest.tsv', 'old');
  w('work/p/backlog/it.md', 'Plan: work/p/docs/2026-11-01-a-plan.md\n');
  w('work/p/log/2026-11-02-0900-sess.md', 'made 2026-11-01-b-report.md\n');
  fs.mkdirSync(path.join(repo, 'docs'));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./work-docs-migrate.mjs', import.meta.url)), '--project', 'p', '--repo', repo], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const rows = fs.readFileSync(path.join(bank, 'work/p/docs/work-docs-cleanup/manifest.tsv'), 'utf8').trim().split('\n').map(l => l.split('\t'));
  assert.deepEqual(rows.map(x => x.slice(0, 3)), [
    ['src', 'class', 'dest'],
    ['2026-11-01-a-plan.md', 'item:it', 'it/2026-11-01-a-plan.md'],
    ['2026-11-01-b-report.md', 'session:2026-11-02-sess', '2026-11-02-sess/2026-11-01-b-report.md'],
    ['2026-11-01-c-report.md', '?', ''],
  ]);
});

// --apply: every test uses a temp bank and a temp repo; the real bank is never touched.
const TOOL = fileURLToPath(new URL('./work-docs-migrate.mjs', import.meta.url));
function fixture() {
  const bank = tmp('wdm-'), repo = tmp('wdm-repo-');
  const w = (rel, t, root = bank) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  const run = (...extra) => spawnSync(process.execPath, [TOOL, '--project', 'p', '--repo', repo, ...extra], { env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  const r = (rel, root = bank) => fs.readFileSync(path.join(root, rel), 'utf8');
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  return { bank, repo, w, run, r, has: (rel, root = bank) => fs.existsSync(path.join(root, rel)) };
}
const A = '2026-11-01-a-plan.md', B = '2026-11-01-b-report.md', D = '2026-11-01-d-data';

test('apply: moves, rewrites citers, appends RENAMES', () => {
  const x = fixture();
  x.w(`work/p/docs/${A}`, '#'); x.w(`work/p/docs/${B}`, 'b'); x.w(`work/p/docs/${D}/in.csv`, '1,2');
  x.w('work/p/backlog/it.md', `Plan: work/p/docs/${A}\n`);
  x.w('work/p/log/2026-11-02-0900-sess.md', `see ${D}/in.csv and work/p/docs/${D}/in.csv\n`);
  x.w('work/p/docs/other-notes.md', `refs ${A}\n`);
  x.w('knowledge/p/k.md', `see ${B}\n`);
  x.w('curate/decisions.jsonl', `{"d":"work/p/docs/${A}"}\n`);
  x.w('docs/ref.md', `cites ${B}\n`, x.repo);
  const logF = path.join(x.bank, 'work/p/log/2026-11-02-0900-sess.md');
  const old = new Date('2026-01-01T00:00:00Z'); fs.utimesSync(logF, old, old);
  assert.equal(x.run().status, 0);
  const manifest = x.r('work/p/docs/work-docs-cleanup/manifest.tsv');
  const ap = x.run('--apply');
  assert.equal(ap.status, 0, ap.stderr);
  assert.match(ap.stdout, /moved 3, skipped 0, unresolved 1/);
  assert.equal(x.has(`work/p/docs/it/${A}`), true);
  assert.equal(x.has(`work/p/docs/${A}`), false);
  assert.equal(x.has(`work/p/docs/2026-11-02-sess/${D}/in.csv`), true);
  assert.equal(x.r(`docs/reports/${B}`, x.repo), 'b');
  assert.equal(x.has(`work/p/docs/${B}`), false);
  assert.equal(x.r('work/p/backlog/it.md'), `Plan: work/p/docs/it/${A}\n`);
  assert.equal(x.r('work/p/log/2026-11-02-0900-sess.md'), `see 2026-11-02-sess/${D}/in.csv and work/p/docs/2026-11-02-sess/${D}/in.csv\n`);
  assert.equal(fs.statSync(logF).mtimeMs, old.getTime());
  assert.equal(x.r('work/p/docs/other-notes.md'), `refs it/${A}\n`);
  assert.equal(x.r('knowledge/p/k.md'), `see docs/reports/${B}\n`);
  assert.equal(x.r('curate/decisions.jsonl'), `{"d":"work/p/docs/it/${A}"}\n`);
  assert.equal(x.r('docs/ref.md', x.repo), `cites docs/reports/${B}\n`);
  assert.equal(x.r('work/p/docs/work-docs-cleanup/manifest.tsv'), manifest);
  const ren = x.r('work/p/RENAMES.md').trim().split('\n');
  assert.equal(ren.length, 3);
  assert.ok(ren.includes(`work/p/docs/${A} -> work/p/docs/it/${A} (${new Date().toLocaleDateString('en-CA')})`));
  // idempotent: a second apply changes nothing
  const snap = [x.r('work/p/RENAMES.md'), x.r('work/p/backlog/it.md'), x.r('work/p/log/2026-11-02-0900-sess.md'), x.r('knowledge/p/k.md')];
  const again = x.run('--apply');
  assert.match(again.stdout, /moved 0, skipped 3, unresolved 1/);
  assert.deepEqual([x.r('work/p/RENAMES.md'), x.r('work/p/backlog/it.md'), x.r('work/p/log/2026-11-02-0900-sess.md'), x.r('knowledge/p/k.md')], snap);
});

test('apply: rerun after partial apply is a no-op for done rows', () => {
  const x = fixture();
  x.w(`work/p/docs/${A}`, '#'); x.w('work/p/docs/2026-11-01-c-plan.md', '#');
  x.w('work/p/backlog/it.md', `Plan: ${A}\n`); x.w('work/p/backlog/jt.md', 'Plan: 2026-11-01-c-plan.md\n');
  x.run();
  fs.mkdirSync(path.join(x.bank, 'work/p/docs/it'));
  fs.renameSync(path.join(x.bank, `work/p/docs/${A}`), path.join(x.bank, `work/p/docs/it/${A}`));
  const ap = x.run('--apply');
  assert.match(ap.stdout, /moved 1, skipped 1, unresolved 0/);
  assert.equal(x.r('work/p/RENAMES.md').trim().split('\n').length, 1);
  assert.doesNotMatch(x.r('work/p/RENAMES.md'), /a-plan/);
  assert.equal(x.r('work/p/backlog/it.md'), `Plan: it/${A}\n`);
});

test('apply: basename inside a longer name is not rewritten', () => {
  const x = fixture();
  x.w(`work/p/docs/${A}`, '#'); x.w('work/p/backlog/it.md', `Plan: ${A}\n`);
  const t = `y-${A} ${A}.txt ${A}-old ${A}. end\n`;
  x.w('work/p/log/2026-11-02-0900-s.md', t);
  x.run(); x.run('--apply');
  assert.equal(x.r('work/p/log/2026-11-02-0900-s.md'), `y-${A} ${A}.txt ${A}-old it/${A}. end\n`);
});

test('apply: ? rows are left in place and counted', () => {
  const x = fixture();
  x.w(`work/p/docs/${B}`, 'b');
  x.run();
  const ap = x.run('--apply');
  assert.match(ap.stdout, /moved 0, skipped 0, unresolved 1/);
  assert.equal(x.has(`work/p/docs/${B}`), true);
  assert.equal(x.has('work/p/RENAMES.md'), false);
});

test('apply: a row whose dest already exists with src present is skipped, not overwritten', () => {
  const x = fixture();
  x.w(`work/p/docs/${A}`, 'new'); x.w(`work/p/docs/it/${A}`, 'keep'); x.w('work/p/backlog/it.md', `Plan: ${A}\n`);
  x.run();
  const ap = x.run('--apply');
  assert.match(ap.stdout, /moved 0, skipped 1, unresolved 1/); // the existing it/ folder is itself an unclassified row
  assert.equal(x.r(`work/p/docs/it/${A}`), 'keep');
  assert.equal(x.r(`work/p/docs/${A}`), 'new');
  assert.equal(x.r('work/p/backlog/it.md'), `Plan: ${A}\n`);
});

test('classify: undated stub-only doc is ?', () => {
  const r = classify('notes-report.md', { ...base, type: 'report', logCiters: ['2026-11-02-0900-stub-abc12345.md'] });
  assert.equal(r.class, '?');
});

test('classify: stub-only doc with a date and an invalid slug is ?', () => {
  assert.equal(classify('2026-11-01-Bad_Slug-report.md', { ...base, type: 'report', logCiters: ['2026-11-02-0900-stub-abc12345.md'] }).class, '?');
});
