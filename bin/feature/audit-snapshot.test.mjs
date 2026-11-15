import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, runT } from '../testkit.mjs';
import { HISTORY_REL, isoWeek, readHistory, appendRows } from '../entity/audit-history.mjs';

const mkBank = () => { const b = tmp(); mkdirSync(join(b, 'work', 'p'), { recursive: true }); return b; };
const put = (b, rel, s) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, typeof s === 'string' ? s : JSON.stringify(s)); };
const RUN = '20261020-101010-p';
const runDir = (b, run = RUN) => join('.cache', 'curate', run);
const snap = (b, ...a) => runT(b, 'audit', 'snapshot', ...a);
const rows = (b, kind) => readHistory(b).filter(r => r.kind === kind);

test('isoWeek: ISO 8601 weeks across a year boundary', () => {
  assert.equal(isoWeek(new Date('2026-11-15T12:00:00Z')), '2026-W46');
  assert.equal(isoWeek(new Date('2027-01-01T12:00:00Z')), '2026-W53');
  assert.equal(isoWeek(new Date('2024-12-30T12:00:00Z')), '2025-W01');
});

test('audit snapshot: a run dir with only apply.json, drafts.json and committed.txt still yields a row; a rerun adds nothing', () => {
  const b = mkBank();
  put(b, join(runDir(b), 'drafts.json'), [{ target: 'rules/global/a.md' }, { target: 'skills/global/s/SKILL.md' }]);
  put(b, join(runDir(b), 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }, { target: 'p/n.md', kind: 'note' }], declined: [{ target: 'skills/global/s/SKILL.md' }], vetoed: [] });
  put(b, join(runDir(b), 'committed.txt'), 'abc\n');
  const r1 = snap(b);
  assert.equal(r1.status, 0, r1.stderr);
  const [row] = rows(b, 'curate-run');
  assert.equal(row.key, `${RUN}|committed`);
  assert.equal(row.state, 'committed');
  assert.equal(row.drafts, 2);
  assert.equal(row.applied, 2);
  assert.equal(row.declined, 1);
  assert.deepEqual(row.appliedByKind, { rule: 1, skill: 0, note: 1 });
  assert.equal(row.committed, true);
  assert.equal(row.week, '2026-W43');
  assert.equal(rows(b, 'snapshot').length, 1);
  assert.ok(rows(b, 'context-size').length >= 1, 'context sizes recorded');
  const before = readFileSync(join(b, HISTORY_REL), 'utf8');
  const r2 = snap(b);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8'), before, 'rerun appended nothing');
});

test('audit snapshot: a run that moves ready to reviewed yields a second row; a ledger line whose dir is pruned yields a row', () => {
  const b = mkBank();
  put(b, join(runDir(b), 'status.json'), { state: 'ready', project: 'p', counts: { drafts: 3, newNotes: 1, updates: 0 }, costUsd: 1.5, costUnknown: 0, roleCosts: { drafter: 1.5 }, at: Date.now() });
  appendFileSync(join(b, '.cache', 'curate', 'runs.jsonl'), JSON.stringify({ run: '20261001-000000-p', project: 'p', state: 'failed', step: 'verify', class: 'content', costUsd: 0.5, costUnknown: 0, durationMs: 9 }) + '\n');
  assert.equal(snap(b).status, 0);
  put(b, join(runDir(b), 'committed.txt'), 'abc\n');
  assert.equal(snap(b).status, 0);
  const keys = rows(b, 'curate-run').map(r => r.key);
  assert.deepEqual(keys, ['20261001-000000-p|failed', `${RUN}|ready`, `${RUN}|reviewed`]);
  const pruned = rows(b, 'curate-run')[0];
  assert.equal(pruned.costUsd, 0.5);
  assert.deepEqual(pruned.files, ['runs.jsonl']);
});

test('audit snapshot: guard counts cover ended weeks only', () => {
  const b = mkBank();
  const sig = (ts, kind, result) => JSON.stringify({ ts, guard: 'g1', version: '1', kind, ...(result ? { result } : {}) }) + '\n';
  const old = new Date(Date.now() - 14 * 864e5).toISOString(), now = new Date().toISOString();
  put(b, '.cache/guards/p/2026-01-01-abc.jsonl', sig(old, 'run', 'changed') + sig(old, 'fire') + sig(now, 'run', 'unchanged'));
  assert.equal(snap(b).status, 0);
  const g = rows(b, 'guard');
  assert.equal(g.length, 1);
  assert.equal(g[0].week, isoWeek(new Date(old)));
  assert.equal(g[0].project, 'p');
  assert.deepEqual(g[0].kinds, { run: 1, fire: 1, error: 0, dispatcher: 0 });
  assert.equal(g[0].results.changed, 1);
});

test('audit snapshot --due: skips when the last snapshot is fresh, runs when it is older than audit.snapshot_days', () => {
  const b = mkBank();
  appendRows(b, [{ kind: 'snapshot', week: '2026-W01' }], new Date());
  const r = snap(b, '--due');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not due/);
  assert.equal(readHistory(b).length, 1);
  const b2 = mkBank();
  appendRows(b2, [{ kind: 'snapshot', week: '2026-W01' }], new Date(Date.now() - 8 * 864e5));
  assert.equal(snap(b2, '--due').status, 0);
  assert.equal(rows(b2, 'snapshot').length, 2);
});

test('audit history: a torn last line is skipped by the reader and does not swallow the next row', () => {
  const b = mkBank();
  put(b, HISTORY_REL, '{"v":1,"kind":"snapshot","key":"2026-W01","week":"2026-W01","at":"2026-01-01T00:00:00.000Z"}\n{"v":1,"kind":"gu');
  appendRows(b, [{ kind: 'snapshot', week: '2026-W02' }]);
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W01', '2026-W02']);
});

test('audit snapshot: a held lock refuses a second snapshot; no bank exits 0 under --bg', () => {
  const b = mkBank();
  mkdirSync(join(b, '.cache', 'audit', 'bg.lock'), { recursive: true });
  const r = snap(b);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lock/);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
  assert.equal(runT(join(tmp(), 'none'), 'audit', 'snapshot', '--due', '--bg').status, 0);
});

test('audit snapshot: a new-layout run reads step-folder files and counts findings by severity and class; a flat run has findings null', () => {
  const b = mkBank();
  const NEW = '20261115-101010-p';
  put(b, join(runDir(b, NEW), 'draft', 'drafts.json'), [{ target: 'rules/global/a.md' }]);
  put(b, join(runDir(b, NEW), 'apply', 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [], vetoed: [] });
  put(b, join(runDir(b, NEW), 'committed.txt'), 'abc\n');
  const line = o => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...o });
  put(b, join(runDir(b, NEW), 'findings.jsonl'), [line({ severity: 'error', class: 'omission' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'retry' }), 'not json'].join('\n') + '\n');
  put(b, join(runDir(b), 'drafts.json'), [{ target: 'rules/global/b.md' }]);
  put(b, join(runDir(b), 'committed.txt'), 'abc\n');
  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  const byRun = Object.fromEntries(rows(b, 'curate-run').map(x => [x.run, x]));
  const n = byRun[NEW], flat = byRun[RUN];
  assert.equal(n.drafts, 1);
  assert.equal(n.applied, 1);
  assert.deepEqual(n.findings, { bySeverity: { error: 1, dropped: 2, retry: 1 }, byClass: { omission: 1, item: 2 } });
  assert.deepEqual(n.files, ['drafts.json', 'apply.json', 'committed.txt', 'findings.jsonl']);
  assert.equal(flat.drafts, 1);
  assert.equal(flat.findings, null);
});

test('audit snapshot: a new-layout run with no findings file has zero findings, not null', () => {
  const b = mkBank();
  const NEW = '20261115-111111-p';
  put(b, join(runDir(b, NEW), 'draft', 'drafts.json'), []);
  put(b, join(runDir(b, NEW), 'committed.txt'), 'abc\n');
  assert.equal(snap(b).status, 0);
  assert.deepEqual(rows(b, 'curate-run').find(x => x.run === NEW).findings, { bySeverity: {}, byClass: {} });
});
