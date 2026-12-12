import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import collector from './curate-run.mjs';

const NOW = Date.UTC(2026, 10, 16);
/**
 * @param {string} b
 * @param {string} run
 * @param {string} rel
 * @param {unknown} v
 */
const put = (b, run, rel, v) => {
  const f = join(curateDir(b), run, rel);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v));
};
/** @param {string} b */
const collect = b => Object.fromEntries(collector.collect({ bank: b, now: NOW }).map(r => [r.run, r]));
/** @param {ReturnType<typeof collector.collect>[number]} r */
const counts = r => [r.applied, r.declined, r.vetoed, r.appliedByKind, r.declinedByKind, r.vetoedByKind, r.skippedByKind];

test('apply.json object shape counts applied, declined, vetoed and skipped drafts by layer', () => {
  const b = tmp(), run = '20261020-101010-p';
  put(b, run, 'apply.json', { applied: [{ target: 'rules/global/a.md', kind: 'rule' }, { target: 'p/n.md', kind: 'note' }], declined: [{ target: 'skills/global/s/SKILL.md' }], vetoed: [{ target: 'rules/global/v.md' }] });
  put(b, run, 'drafts.json', [{ target: 'rules/global/a.md' }, { target: 'skills/global/k/SKILL.md', skip: 'dup' }]);
  const r = collect(b)[run];
  assert.equal(r.source, 'dir');
  assert.deepEqual(counts(r), [2, 1, 1, { rule: 1, skill: 0, note: 1 }, { rule: 0, skill: 1 }, { rule: 1, skill: 0 }, { rule: 0, skill: 1 }]);
});

test('apply.json array shape: written entries are applied, declined entries declined, no vetoed', () => {
  const b = tmp(), run = '20261021-000000-p';
  put(b, run, 'apply.json', [{ target: 'rules/global/old.md', outcome: 'written' }, { target: 'rules/global/x.md', outcome: 'declined' }, { target: 'rules/global/y.md', outcome: 'other' }]);
  const r = collect(b)[run];
  assert.deepEqual(counts(r), [1, 1, 0, { rule: 1, skill: 0, note: 0 }, { rule: 1, skill: 0 }, { rule: 0, skill: 0 }, { rule: 0, skill: 0 }]);
});

test('flat layout and nested apply/ and draft/ layout both read; findings only exist for the nested run', () => {
  const b = tmp(), flat = '20261020-111111-p', nested = '20261115-101010-p';
  put(b, flat, 'drafts.json', [{ target: 'rules/global/b.md' }]);
  put(b, flat, 'committed.txt', 'abc\n');
  put(b, nested, 'draft/drafts.json', [{ target: 'rules/global/a.md' }]);
  put(b, nested, 'apply/apply.json', { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [], vetoed: [] });
  put(b, nested, 'committed.txt', 'abc\n');
  /** @param {Record<string, unknown>} o */
  const line = o => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...o });
  put(b, nested, 'findings.jsonl', [line({ severity: 'error', class: 'omission' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'retry' }), 'not json'].join('\n') + '\n');
  const rows = collect(b);
  assert.deepEqual([rows[flat].drafts, rows[flat].applied, rows[flat].findings, rows[flat].committed, rows[flat].files], [1, null, null, true, ['drafts.json', 'committed.txt']]);
  assert.deepEqual([rows[nested].drafts, rows[nested].applied, rows[nested].findings, rows[nested].files], [1, 1, { bySeverity: { error: 1, dropped: 2, retry: 1 }, byClass: { omission: 1, item: 2 } }, ['drafts.json', 'apply.json', 'committed.txt', 'findings.jsonl']]);
});

test('a nested run with no findings.jsonl has zero findings, not null', () => {
  const b = tmp(), run = '20261115-111111-p';
  put(b, run, 'draft/drafts.json', []);
  put(b, run, 'committed.txt', 'abc\n');
  assert.deepEqual(collect(b)[run].findings, { bySeverity: {}, byClass: {} });
});

test('a run with only a ledger line has source ledger and null dir-derived fields', () => {
  const b = tmp(), run = '20261001-000000-p';
  mkdirSync(curateDir(b), { recursive: true });
  writeFileSync(join(curateDir(b), 'runs.jsonl'), JSON.stringify({ run, project: 'p', state: 'failed', step: 'verify', class: 'content', costUsd: 0.5, costUnknown: 0, durationMs: 9, at: 1 }) + '\n');
  const r = collect(b)[run];
  assert.deepEqual([r.source, r.state, r.project, r.costUsd, r.durationMs, r.findings, r.applied, r.drafts, r.files], ['ledger', 'failed', 'p', 0.5, 9, null, null, null, ['runs.jsonl']]);
});

test('each run is filed under the UTC day its newest ledger end names, whatever day it started or was collected', () => {
  const b = tmp(), early = '20261110-230000-p', resumed = '20261111-010000-p', open = '20261112-120000-p';
  mkdirSync(curateDir(b), { recursive: true });
  const end = (/** @type {string} */ run, /** @type {number} */ at, /** @type {number} */ durationMs) => JSON.stringify({ run, state: 'ready', durationMs, at });
  writeFileSync(join(curateDir(b), 'runs.jsonl'), [
    end(early, Date.UTC(2026, 10, 11, 0, 30), 1800000),
    end(resumed, Date.UTC(2026, 10, 11, 1, 30), 10),
    end(resumed, Date.UTC(2026, 10, 14, 9), 20),
  ].join('\n') + '\n');
  put(b, open, 'status.json', { state: 'running', step: 'extract' });
  const rows = collect(b);
  assert.deepEqual([rows[early].day, rows[early].week], ['2026-11-11', '2026-W46']);
  assert.deepEqual([rows[resumed].day, rows[resumed].week], ['2026-11-14', '2026-W46']);
  assert.deepEqual([rows[open].day, rows[open].week], ['2026-11-12', '2026-W46']);
});

test('a run that ended in a later week than it started is filed in the week of its end day', () => {
  const b = tmp(), run = '20261115-230000-p';
  mkdirSync(curateDir(b), { recursive: true });
  writeFileSync(join(curateDir(b), 'runs.jsonl'), JSON.stringify({ run, state: 'ready', durationMs: 1, at: Date.UTC(2026, 10, 16, 0, 20) }) + '\n');
  assert.deepEqual([collect(b)[run].day, collect(b)[run].week], ['2026-11-16', '2026-W47']);
});

test('a run dir carries claims, drafts by kind and accepted items by kind and scope; a ledger-only run carries nulls', () => {
  const b = tmp(), run = '20261120-101010-p', ledger = '20261120-111111-p';
  put(b, run, 'validate/claims-fact.json', [{}, {}, {}]);
  put(b, run, 'claims-lesson.json', [{}, {}]);
  put(b, run, 'write/manifest.json', [{ status: 'new', target: 'global/n1.md' }, { status: 'updated', target: 'p/n2.md' }, { status: 'skip', target: 'p/n3.md' }]);
  put(b, run, 'draft/drafts.json', [{ target: 'skills/global/a/SKILL.md', skip: 'dup' }, { target: 'skills/p/b/SKILL.md' }, { kind: 'rule', target: 'rules/global/c.md' }]);
  put(b, run, 'apply/apply.json', { applied: [{ target: 'skills/p/b/SKILL.md' }, { kind: 'rule', target: 'rules/global/c.md' }], declined: [], vetoed: [] });
  mkdirSync(curateDir(b), { recursive: true });
  writeFileSync(join(curateDir(b), 'runs.jsonl'), JSON.stringify({ run: ledger, state: 'failed', durationMs: 1, at: 1 }) + '\n');
  const rows = collect(b);
  assert.deepEqual([rows[run].claimsFact, rows[run].claimsLesson, rows[run].draftedByKind], [3, 2, { note: 3, skill: 2, rule: 1 }]);
  assert.deepEqual(rows[run].appliedByScope, { note: { project: 1, global: 1 }, skill: { project: 1, global: 0 }, rule: { project: 0, global: 1 } });
  assert.deepEqual([rows[ledger].claimsFact, rows[ledger].claimsLesson, rows[ledger].draftedByKind, rows[ledger].appliedByScope], [null, null, null, null]);
});
