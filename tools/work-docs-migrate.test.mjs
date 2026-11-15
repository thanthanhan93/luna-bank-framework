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
