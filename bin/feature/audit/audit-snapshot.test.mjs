import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chmodSync } from 'node:fs';
import { tmp, runT, mkbank, g, putSignals, waitUntil } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';
import { HISTORY_REL, readHistory, appendRows } from '../../entity/audit-history.mjs';
import { isoWeek, dayOf } from '../../entity/period.mjs';
import { appendToolEvent } from '../../entity/tool-event.mjs';
import { runMeasures } from './measure-run.mjs';

const fakeBin = tmp();
writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\n[ -n "$FAKE_GH_OUT" ] || exit 1\ncat "$FAKE_GH_OUT"\n');
chmodSync(join(fakeBin, 'gh'), 0o755);
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
delete process.env.FAKE_GH_OUT;
process.env.CLAUDE_CONFIG_DIR = tmp();
process.env.SA_ROUTER_DB = join(tmp(), 'absent.sqlite');
process.env.BANK_OPENCODE_DB = join(tmp(), 'absent.db');
process.env.BANK_AGY_BIN = join(tmp(), 'absent-agy');
process.env.BANK_AGY_DIR = join(tmp(), 'absent-agy');
process.env.BANK_AUDIT_BG_SNAPSHOT = 'on';
const mkBank = () => { const b = tmp(); mkdirSync(join(b, 'work', 'p'), { recursive: true }); return b; };
const put = (/** @type {string} */ b, /** @type {string} */ rel, /** @type {unknown} */ s) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, typeof s === 'string' ? s : JSON.stringify(s)); };
const RUN = '20261020-101010-p';
const runDir = (run = RUN) => join('.cache', 'curate', run);
const snap = (/** @type {string} */ b, /** @type {string[]} */ ...a) => runT(b, 'audit', 'snapshot', ...a);
const rows = (/** @type {string} */ b, /** @type {string} */ kind) => readHistory(b).filter(r => r.kind === kind);

test('isoWeek: ISO 8601 weeks across a year boundary', () => {
  assert.equal(isoWeek(new Date('2026-11-15T12:00:00Z')), '2026-W46');
  assert.equal(isoWeek(new Date('2027-01-01T12:00:00Z')), '2026-W53');
  assert.equal(isoWeek(new Date('2024-12-30T12:00:00Z')), '2025-W01');
});

test('audit snapshot: a run dir with only apply.json, drafts.json and committed.txt still yields a row; a rerun adds nothing', () => {
  const b = mkBank();
  put(b, join(runDir(), 'drafts.json'), [{ target: 'rules/global/a.md' }, { target: 'skills/global/s/SKILL.md' }]);
  put(b, join(runDir(), 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }, { target: 'p/n.md', kind: 'note' }], declined: [{ target: 'skills/global/s/SKILL.md' }], vetoed: [] });
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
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
  put(b, join(runDir(), 'status.json'), { state: 'ready', project: 'p', counts: { drafts: 3, newNotes: 1, updates: 0 }, costUsd: 1.5, costUnknown: 0, roleCosts: { drafter: 1.5 }, at: Date.now() });
  appendFileSync(join(b, '.cache', 'curate', 'runs.jsonl'), JSON.stringify({ run: '20261001-000000-p', project: 'p', state: 'failed', step: 'verify', class: 'content', costUsd: 0.5, costUnknown: 0, durationMs: 9 }) + '\n');
  assert.equal(snap(b).status, 0);
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
  assert.equal(snap(b).status, 0);
  const keys = rows(b, 'curate-run').map(r => r.key);
  assert.deepEqual(keys, ['20261001-000000-p|failed', `${RUN}|ready`, `${RUN}|reviewed`]);
  const pruned = rows(b, 'curate-run')[0];
  assert.equal(pruned.costUsd, 0.5);
  assert.deepEqual(pruned.files, ['runs.jsonl']);
});

test('audit snapshot: guard counts cover ended weeks only', () => {
  const b = mkBank();
  const sig = /** @type {(ts: string, kind: string) => string} */ ((ts, kind) => JSON.stringify({ ts, guard: 'g1', version: '1', kind, cli: 'claude' }) + '\n');
  const old = new Date(Date.now() - 14 * 864e5).toISOString(), now = new Date().toISOString();
  put(b, '.cache/guards/p/2026-01-01-abc.jsonl', sig(old, 'run') + sig(old, 'fire') + sig(now, 'run'));
  assert.equal(snap(b).status, 0);
  const g = rows(b, 'guard');
  assert.equal(g.length, 1);
  assert.equal(g[0].week, isoWeek(new Date(old)));
  assert.equal(g[0].project, 'p');
  assert.deepEqual(g[0].kinds, { run: 1, fire: 1, error: 0, dispatcher: 0 });
  assert.ok(!('results' in g[0]), 'no guard writer records a result');
});

test('audit snapshot --due: skips when the last snapshot is fresh, runs when it is older than audit.snapshot_hours', () => {
  const b = mkBank();
  appendRows(b, [{ kind: 'snapshot', week: '2026-W01' }], new Date());
  const r = snap(b, '--due');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not due/);
  assert.equal(readHistory(b).length, 1);
  const fresh = mkBank();
  appendRows(fresh, [{ kind: 'snapshot', week: '2026-W01' }], new Date(Date.now() - 15 * 36e5));
  assert.match(snap(fresh, '--due').stdout, /not due/);
  assert.equal(readHistory(fresh).length, 1);
  const b2 = mkBank();
  appendRows(b2, [{ kind: 'snapshot', week: '2026-W01' }], new Date(Date.now() - 17 * 36e5));
  assert.equal(snap(b2, '--due').status, 0);
  assert.equal(rows(b2, 'snapshot').length, 2);
});

test('audit history: a torn last line is skipped by the reader and does not swallow the next row', () => {
  const b = mkBank();
  put(b, HISTORY_REL, '{"v":1,"kind":"snapshot","key":"2026-W01","week":"2026-W01","at":"2026-01-01T00:00:00.000Z"}\n{"v":1,"kind":"gu');
  appendRows(b, [{ kind: 'snapshot', week: '2026-W02' }], new Date('2026-01-08T00:00:00.000Z'));
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W01', '2026-W02|2026-01-08']);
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

const measure = (/** @type {string} */ b, /** @type {string} */ id) => rows(b, 'measure').find(r => r.id === id);
const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();

function measureBank() {
  const b = mkbank(), now = Date.now(), day = 864e5, mo = today().slice(0, 7);
  put(b, `work/p/log/${today()}-1000-a.md`, 'Done:\n- x\nFailures:\n- broke y\n- none\nLessons:\n- learn z\nOpen:\n- CORRECTS knowledge/p/old.md: was wrong\n');
  put(b, `work/p/log/archive/${today()}-0900-b.md`, 'Done:\n- x\n- CORRECTS knowledge/p/gone.md: stale\n');
  put(b, `work/p/log/${today()}-0800-stub-abcdef12.md`, '- CORRECTS knowledge/p/x.md: in a stub\n');
  put(b, 'knowledge/p/old.md', '---\nsummary: s\n---\nb\n');
  put(b, 'knowledge/p/inv.md', '---\nsummary: s\ninvalid_at: 2026-01-01\n---\nb\n');
  put(b, 'knowledge/p/ok.md', '---\nsummary: s\n---\nb\n');
  put(b, 'rules/global/r.md', 'r\n');
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'curate: p: 3 knowledge, 1 rules, 0 skills, 1 logs');
  const ledger = [{ run: '20261101-000000-p', state: 'failed', step: 'extract', class: 'timeout', at: now - 3 }, { run: '20261102-000000-p', state: 'failed', step: 'draft', class: 'content', at: now - 2 }, { run: '20261102-000000-p', state: 'ready', at: now - 1 }, { run: '20261103-000000-p', state: 'reviewed', at: now }];
  put(b, '.cache/curate/runs.jsonl', ledger.map(e => JSON.stringify(e)).join('\n') + '\n');
  put(b, join(runDir(), 'apply.json'), { applied: [{ target: 'rules/global/r.md', kind: 'rule' }], declined: [{ target: 'rules/global/d.md' }], vetoed: [{ target: 'skills/global/v/SKILL.md' }] });
  put(b, join(runDir(), 'drafts.json'), [{ target: 'rules/global/s.md', skip: 'covered' }, { target: 'rules/global/r.md' }]);
  const fl = (/** @type {Record<string, unknown>[]} */ ...o) => o.map(x => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...x })).join('\n') + '\n';
  put(b, join(runDir('20261101-000000-p'), 'findings.jsonl'), fl({ severity: 'dropped', class: 'item' }, { severity: 'dropped', class: 'item' }, { severity: 'error', class: 'omission' }));
  put(b, join(runDir('20261103-000000-p'), 'draft', 'drafts.json'), []);
  put(b, join(runDir('20261021-000000-p'), 'apply.json'), [{ target: 'rules/global/old.md', outcome: 'written' }]);
  const prs = [
    { number: 1, title: 'feat(a): x', createdAt: iso(now - 20 * day - 36e5), mergedAt: iso(now - 20 * day), files: [{ path: 'bin/a.mjs' }, { path: 'docs/d.md' }] },
    { number: 2, title: 'feat(b): y', createdAt: iso(now - 21 * day - 36e5), mergedAt: iso(now - 21 * day), files: [{ path: 'bin/b.mjs' }] },
    { number: 3, title: 'fix(a): z', createdAt: iso(now - 15 * day - 36e5), mergedAt: iso(now - 15 * day), files: [{ path: 'bin/a.mjs' }] },
    { number: 4, title: 'fix(curate): w', createdAt: iso(now - day - 2 * 36e5), mergedAt: iso(now - day), files: [{ path: 'bin/feature/curate/x.mjs' }] },
    { number: 5, title: 'docs: v', createdAt: iso(now - 2 * day - 4 * 36e5), mergedAt: iso(now - 2 * day), files: [{ path: 'docs/a.md' }] },
  ];
  const gh = join(tmp(), 'prs.json');
  writeFileSync(gh, JSON.stringify(prs));
  return { b, gh, mo, prs };
}

test('audit snapshot: writes one measure row per script measure from bank data and merged PRs; a rerun adds none', async () => {
  const { b, gh, mo } = measureBank();
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'fire', effect: 'block', cli: 'claude' }, { guard: 'gd', kind: 'fire', effect: 'inject', cli: 'claude' }, { guard: 'gd', kind: 'run', cli: 'claude' }], { sid: 'abcdef12' });
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'run', cli: 'claude' }], { sid: '12345678' });
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'fire', effect: 'inject', cli: 'opencode' }], { sid: 'ses_abcdef' });
  process.env.FAKE_GH_OUT = gh;
  try {
    const r1 = snap(b);
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r1.stderr, '', 'no measure skipped');
    const week = isoWeek(new Date());
    for (const r of rows(b, 'measure')) assert.equal(r.key, `${week}|${r.id}`);
    assert.equal(measure(b, `corrects-lines-per-month.${mo}`), undefined);
    assert.equal(measure(b, `recorded-mistakes.${mo}`), undefined);
    assert.equal(measure(b, 'guard-block-fires-per-session.gd.claude-code'), undefined, 'computed on read');
    assert.equal(measure(b, 'guard-inject-fires-per-session.gd.opencode'), undefined, 'computed on read');
    assert.equal(measure(b, `curate-written-invalidated-share.${mo}`), undefined, 'computed on read');
    assert.equal(measure(b, 'curate-failed-run-share'), undefined, 'computed on read');
    assert.equal(measure(b, 'curate-dropped-items-per-run'), undefined, 'computed on read');
    assert.equal(measure(b, 'curate-omissions-per-run'), undefined, 'computed on read');
    assert.equal(measure(b, 'curate-accept-share.rule'), undefined, 'computed on read');
    assert.equal(measure(b, 'hq-no-rework-share-proxy'), undefined, 'computed on read');
    assert.equal(measure(b, 'orchestrate-prompt-bytes'), undefined, 'computed on read, not stored in snapshot');
    assert.ok(!rows(b, 'measure').some(r => r.id.startsWith('session-start-chars.')));
    const before = readFileSync(join(b, HISTORY_REL), 'utf8');
    assert.equal(snap(b).status, 0);
    assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8'), before, 'rerun in the same week appended nothing');
  } finally { delete process.env.FAKE_GH_OUT; }
});

test('audit report: corrects-lines and recorded-mistakes split by log platform', async () => {
  const b = mkbank(), mo = today().slice(0, 7);
  const log = (/** @type {string} */ n, /** @type {string | null} */ session, /** @type {string} */ body) => put(b, `work/p/log/${today()}-${n}-x.md`, (session === null ? '' : `session: ${session}\n`) + body);
  const bad = 'Failures:\n- broke\nOpen:\n- CORRECTS knowledge/p/a.md: wrong\n';
  log('1000', '0a1b2c3d-1111-2222-3333-444455556666', bad);
  log('1001', 'abcdef12', bad + '- CORRECTS knowledge/p/b.md: wrong\n');
  log('1002', 'ses_abc123', bad);
  log('1003', 'opencode', bad);
  log('1004', 'opencode-bank-ui-resume', bad);
  log('1005', 'some-slug', bad);
  log('1006', null, bad);
  assert.equal(snap(b).status, 0);
  const { results } = await runMeasures({ bank: b, ids: ['corrects-lines-per-month', 'recorded-mistakes'] });
  const at = /** @type {(id: string, pf?: string) => typeof results[number]} */ ((id, pf) => /** @type {typeof results[number]} */ (results.find(r => r.id === `${id}.${mo}${pf ? `.${pf}` : ''}`)));
  assert.deepEqual([at('corrects-lines-per-month').value, at('corrects-lines-per-month').n], [8, 7], 'existing per-month result stays');
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(pf => [at('corrects-lines-per-month', pf).value, at('corrects-lines-per-month', pf).n]), [[3, 2], [3, 3], [2, 2]]);
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(pf => at('recorded-mistakes', pf).value), [2, 3, 2]);
  for (const id of ['corrects-lines-per-month', 'recorded-mistakes']) for (const pf of [undefined, 'claude-code', 'opencode', 'unknown']) {
    const m = /** @type {string[]} */ (at(id, pf).missing);
    assert.ok(!m.includes('platform-split'));
    assert.equal(m.includes('pi'), mo <= '2026-11');
  }
});

test('audit report: historical 2026-11 logs keep pi missing, 2026-12 logs omit it, and pi UUID stubs stay unknown', async () => {
  const b = mkbank();
  const body = 'Failures:\n- broke\nOpen:\n- CORRECTS knowledge/p/a.md: wrong\n';
  put(b, 'work/p/log/2026-11-10-1000-pre.md', body);
  put(b, 'work/p/log/2026-12-02-1000-post.md', `session: 0a1b2c3d-1111-2222-3333-444455556666\n${body}`);
  put(b, 'work/p/log/2026-11-10-1000-stub-bba305ed.md',
    '# Log stub (pi SessionEnd): session left no log\n\nsession: 01a2000a-e6d6-77c8-86b4-6a53bba305ed\ntranscript: /Users/than.an/.pi/agent/sessions/--repo--/s.jsonl\nbank writes:\n- work/p/log/2026-11-10-1000-pre.md\nfiles modified:\n');
  assert.equal(snap(b).status, 0);
  const { results } = await runMeasures({ bank: b, ids: ['corrects-lines-per-month', 'recorded-mistakes'] });
  const at = /** @type {(id: string, mo: string, pf?: string) => typeof results[number] | undefined} */ ((id, mo, pf) => results.find(r => r.id === `${id}.${mo}${pf ? `.${pf}` : ''}`));
  for (const id of ['corrects-lines-per-month', 'recorded-mistakes']) {
    const r11 = at(id, '2026-11');
    assert.ok(r11);
    assert.ok(/** @type {string[]} */ (r11.missing).includes('pi'), `${id} 2026-11 preserves missing pi`);
    const r12 = at(id, '2026-12');
    assert.ok(r12);
    assert.ok(!/** @type {string[]} */ (r12.missing).includes('pi'), `${id} 2026-12 omits pi`);
    assert.equal(at(id, '2026-11', 'unknown')?.n, 1, `${id}: log written by pi UUID stub stays unknown`);
    assert.equal(at(id, '2026-11', 'claude-code'), undefined, `${id}: pi UUID stub is not misattributed to claude-code`);
  }
});

test('audit report: a log with no session line takes the platform of the stub that lists it under bank writes', async () => {
  const b = mkbank(), mo = today().slice(0, 7), bad = 'Failures:\n- broke\nOpen:\n- CORRECTS knowledge/p/a.md: wrong\n';
  const stub = (/** @type {string} */ n, /** @type {string} */ session, /** @type {string[]} */ logs) => put(b, `work/p/log/${today()}-${n}-stub-${n}.md`, `session: ${session}\nbank writes:\n${logs.map((/** @type {string} */ l) => `- work/p/log/${l}`).join('\n')}\nfiles modified:\n`);
  const log = /** @type {(n: string, body: string, session?: string) => void} */ ((n, body, session) => put(b, `work/p/log/${today()}-${n}-x.md`, (session ? `session: ${session}\n` : '') + body));
  log('1100', bad); log('1101', bad); log('1102', bad); log('1103', bad); log('1104', bad, 'ses_own');
  stub('1100', 'ses_abc', [`${today()}-1100-x.md`]);
  stub('1101', '0a1b2c3d-1111-2222-3333-444455556666', [`${today()}-1101-x.md`, `archive/${today()}-1103-x.md`]);
  stub('1102', 'ses_def', [`${today()}-1101-x.md`]);
  stub('1103', 'not-an-id', [`${today()}-1102-x.md`]);
  assert.equal(snap(b).status, 0);
  const { results } = await runMeasures({ bank: b, ids: ['corrects-lines-per-month'] });
  const n = (/** @type {string} */ pf) => results.find(r => r.id === `corrects-lines-per-month.${mo}.${pf}`)?.n ?? 0;
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(n), [1, 2, 2], '1103 claude-code via an archive path, 1100 opencode via stub, 1104 own line; 1101 listed by stubs of two platforms and 1102 by a stub with an unknown id stay unknown');
});

test('audit snapshot --due --bg: a due bank starts a detached child that writes rows', async () => {
  const b = mkBank();
  put(b, `${runDir()}/apply.json`, { applied: [] });
  const r = snap(b, '--due', '--bg');
  assert.equal(r.status, 0, r.stderr);
  await waitUntil(() => rows(b, 'snapshot').length);
  assert.equal(rows(b, 'snapshot').length, 1);
  assert.ok(rows(b, 'curate-run').length >= 1);
});

test('audit snapshot: a new-layout run reads step-folder files and counts findings by severity and class; a flat run has findings null', () => {
  const b = mkBank();
  const NEW = '20261115-101010-p';
  put(b, join(runDir(NEW), 'draft', 'drafts.json'), [{ target: 'rules/global/a.md' }]);
  put(b, join(runDir(NEW), 'apply', 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [], vetoed: [] });
  put(b, join(runDir(NEW), 'committed.txt'), 'abc\n');
  const line = (/** @type {Record<string, unknown>} */ o) => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...o });
  put(b, join(runDir(NEW), 'findings.jsonl'), [line({ severity: 'error', class: 'omission' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'dropped', class: 'item' }), line({ severity: 'retry' }), 'not json'].join('\n') + '\n');
  put(b, join(runDir(), 'drafts.json'), [{ target: 'rules/global/b.md' }]);
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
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
  put(b, join(runDir(NEW), 'draft', 'drafts.json'), []);
  put(b, join(runDir(NEW), 'committed.txt'), 'abc\n');
  assert.equal(snap(b).status, 0);
  assert.deepEqual(rows(b, 'curate-run').find(x => x.run === NEW).findings, { bySeverity: {}, byClass: {} });
});

test('audit snapshot: moves the legacy audit folder first; the old rows lead the new file; a held lock leaves it alone', () => {
  const OLD = 'work/global/audit', oldRow = '{"v":1,"kind":"context-size","key":"2026-W01|global","week":"2026-W01","at":"2026-01-01T00:00:00.000Z","scope":"global","rules":1,"works":1,"index":1,"lines":1,"skills":0,"session":1,"warn":1}';
  const locked = mkBank();
  put(locked, `${OLD}/history.jsonl`, oldRow + '\n');
  mkdirSync(join(locked, '.cache', 'audit', 'bg.lock'), { recursive: true });
  assert.equal(snap(locked).status, 1);
  assert.equal(readFileSync(join(locked, OLD, 'history.jsonl'), 'utf8'), oldRow + '\n');
  const b = mkBank();
  put(b, `${OLD}/history.jsonl`, oldRow + '\n');
  put(b, `${OLD}/items-used-backfill.jsonl`, 'x\n');
  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /audit\/history\.jsonl/);
  assert.equal(readHistory(b)[0].key, '2026-W01|global');
  assert.equal(readFileSync(join(b, OLD, 'history.jsonl'), 'utf8'), '');
  assert.equal(existsSync(join(b, 'audit', 'items-used-backfill.jsonl')), true);
});

test('lastSnapshotAt: a bank with only the legacy file reads as no snapshot and does not throw', async () => {
  const b = mkBank();
  put(b, 'work/global/audit/history.jsonl', '{"v":1,"kind":"snapshot","key":"2026-W01","week":"2026-W01","at":"2026-01-01T00:00:00.000Z"}\n');
  const { lastSnapshotAt } = await import('../../entity/audit-history.mjs');
  assert.equal(lastSnapshotAt(b), null);
});

test('lastSnapshotAt: newest complete snapshot wins; partial rows, torn lines, other kinds and a snapshot word inside a field are ignored', async () => {
  const b = mkBank();
  const { lastSnapshotAt, readHistory } = await import('../../entity/audit-history.mjs');
  const row = (/** @type {Record<string, unknown>} */ o) => JSON.stringify({ v: 1, week: '2026-W01', ...o });
  put(b, 'audit/history.jsonl', [
    row({ kind: 'snapshot', key: '2026-W01', at: '2026-01-01T00:00:00.000Z' }),
    row({ kind: 'snapshot', key: '2026-W02', at: '2026-01-09T00:00:00.000Z' }),
    row({ kind: 'snapshot', key: '2026-W03|partial', at: '2026-01-20T00:00:00.000Z', partial: true }),
    row({ kind: 'guard', key: 'g', at: '2026-02-01T00:00:00.000Z', note: '"kind":"snapshot"' }),
    '{"kind": "snapshot", "key": "spaced", "at": "2026-01-05T00:00:00.000Z"}',
    '{"v":1,"kind":"snapshot","key":"torn","at":"2026-03-0',
    ''
  ].join('\n'));
  assert.equal(lastSnapshotAt(b), Date.parse('2026-01-09T00:00:00.000Z'));
  const viaRead = Math.max(...readHistory(b).filter(r => r.kind === 'snapshot' && !r.partial).map(r => Date.parse(r.at)).filter(Number.isFinite));
  assert.equal(lastSnapshotAt(b), viaRead);
  assert.equal(lastSnapshotAt(mkBank()), null);
});

test('audit snapshot: curate-end rows are the raw ledger lines; curate-run v4 carries source, by-kind counts, claims, drafts by kind and accepted items by scope; the curate measures are not written as measure rows', () => {
  const b = mkBank();
  put(b, join(runDir(), 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [{ target: 'rules/global/d.md', kind: 'rule' }, { target: 'p/n.md', kind: 'note' }], vetoed: [{ target: 'skills/global/v/SKILL.md', kind: 'skill' }] });
  put(b, join(runDir(), 'drafts.json'), [{ target: 'rules/global/s.md', kind: 'rule', skip: 'covered' }, { target: 'skills/global/t/SKILL.md', kind: 'skill', skip: 'not-rule' }, { target: 'rules/global/a.md', kind: 'rule' }]);
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
  const ends = [{ run: RUN, project: 'p', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0, at: 1794514852648 }, { run: RUN, state: 'ready', at: 1794514952648 }];
  put(b, '.cache/curate/runs.jsonl', ends.map(e => JSON.stringify(e)).join('\n') + '\n');
  assert.equal(snap(b).status, 0);
  const [run] = rows(b, 'curate-run');
  assert.equal(run.v, 4);
  assert.equal(run.source, 'dir');
  assert.deepEqual([run.draftedByKind, run.appliedByScope.rule], [{ note: 0, skill: 1, rule: 2 }, { project: 0, global: 1 }]);
  assert.deepEqual([run.declinedByKind, run.vetoedByKind, run.skippedByKind], [{ rule: 1, skill: 0 }, { rule: 0, skill: 1 }, { rule: 1, skill: 1 }]);
  const ended = rows(b, 'curate-end');
  assert.deepEqual(ended.map(r => r.key), [`${RUN}|1794514852648`, `${RUN}|1794514952648`]);
  assert.deepEqual(ended[0], { ...ended[0], run: RUN, endedAt: 1794514852648, project: 'p', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0 });
  assert.equal(ended[0].week, isoWeek(new Date(1794514852648)));
  assert.ok(!rows(b, 'measure').some(r => /^curate-(failed-run-share|dropped-items-per-run|omissions-per-run|accept-share)/.test(r.id)));
  const before = readFileSync(join(b, HISTORY_REL), 'utf8');
  assert.equal(snap(b).status, 0);
  assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8'), before, 'rerun appends nothing');
});

test('audit snapshot: snapshot removes legacy measure rows once, second run does nothing (idempotent)', () => {
  const b = mkBank();
  const legacyRow = '{"v":1,"kind":"measure","key":"2026-W40|knowledge-notes-unread-90d.claude-code","week":"2026-W40","id":"knowledge-notes-unread-90d.claude-code","value":3,"n":10,"unit":"notes","missing":[]}';
  const snapRow = '{"v":1,"kind":"snapshot","key":"2026-W40","week":"2026-W40","at":"2026-10-05T00:00:00.000Z"}';
  put(b, HISTORY_REL, `${legacyRow}\n${snapRow}\n`);
  const r1 = snap(b);
  assert.equal(r1.status, 0, r1.stderr);
  const raw1 = readFileSync(join(b, HISTORY_REL), 'utf8');
  assert.ok(!raw1.includes('"measure"'), 'measure rows removed');
  assert.ok(raw1.includes('"snapshot"'), 'snapshot row preserved');
  const r2 = snap(b);
  assert.equal(r2.status, 0, r2.stderr);
  const raw2 = readFileSync(join(b, HISTORY_REL), 'utf8');
  assert.equal(raw2, raw1, 'second snapshot run does nothing');
});

test('audit history: readHistory skips unknown kinds and torn lines', () => {
  const b = mkBank();
  const valid = '{"v":1,"kind":"snapshot","key":"2026-W01","week":"2026-W01","at":"2026-01-01T00:00:00.000Z"}';
  const unknownKind = '{"v":1,"kind":"unknown-future-kind","key":"2026-W01|foo","week":"2026-W01","data":123}';
  const legacyMeasure = '{"v":1,"kind":"measure","key":"2026-W01|bar","week":"2026-W01","id":"bar","value":1,"n":1,"unit":"count","missing":[]}';
  const torn = '{"v":1,"kind":"snap';
  put(b, HISTORY_REL, `${valid}\n${unknownKind}\n${legacyMeasure}\n${torn}\n`);
  const list = readHistory(b);
  assert.equal(list.length, 1);
  assert.equal(list[0].key, '2026-W01');
});

test('audit snapshot: missing bank errors and exits 1 in foreground, exits 0 silently under --bg', () => {
  const missing = join(tmp(), 'no-such-bank');
  for (const args of [['audit', 'snapshot'], ['audit', 'snapshot', '--due']]) {
    const r = runT(missing, ...args);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /no bank at/);
  }
  for (const args of [['audit', 'snapshot', '--bg'], ['audit', 'snapshot', '--due', '--bg']]) {
    const r = runT(missing, ...args);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
});

test('audit snapshot: one failing collector lets others continue, marks snapshot partial, reports failure on stderr and exits 0', () => {
  const b = mkBank();
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
  put(b, 'guards/global/g/GUARD.md', '---\nid: g\nbehaviour: b\neffect: block\nevent: before-tool\nsource: user order\ncreated: 2026-01-01\n---\nmsg\n');
  put(b, 'guards/global/g/fixtures', 'not-a-dir');
  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /context-size:/);
  assert.equal(rows(b, 'curate-run').length, 1);
  const [snapRow] = rows(b, 'snapshot');
  assert.equal(snapRow.partial, true);
  assert.match(snapRow.key, /\|partial$/);
});

test('audit snapshot: unexpected snapshot failure reports error and exits 1 in foreground, exits 0 silently under --bg', async () => {
  const b = mkBank();
  mkdirSync(join(b, HISTORY_REL), { recursive: true });
  const fg = snap(b);
  assert.equal(fg.status, 1);
  assert.match(fg.stderr, /^bank: audit snapshot:/);
  const bg = snap(b, '--bg');
  assert.equal(bg.status, 0);
  assert.equal(bg.stdout, '');
  assert.equal(bg.stderr, '');
  await waitUntil(() => existsSync(join(b, '.cache', 'audit')) && !existsSync(join(b, '.cache', 'audit', 'bg.lock')));
});

test('audit snapshot: BANK_BG=1 exits 0 without writing audit/history.jsonl; without BANK_BG writes it', () => {
  const b = mkBank();
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
  const prev = process.env.BANK_BG;
  process.env.BANK_BG = '1';
  try {
    for (const args of [[], ['--due', '--bg']]) {
      const r = snap(b, ...args);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(existsSync(join(b, HISTORY_REL)), false);
    }
  } finally {
    if (prev === undefined) delete process.env.BANK_BG;
    else process.env.BANK_BG = prev;
  }
  const rFg = snap(b);
  assert.equal(rFg.status, 0, rFg.stderr);
  assert.equal(existsSync(join(b, HISTORY_REL)), true);
});

test('audit snapshot --due --bg: a worker-role bot home starts no snapshot; a dispatcher bot home does', async () => {
  const { auditMain } = await import('./audit-snapshot.mjs');
  const b = mkBank();
  const home = tmp(), workerCwd = join(home, '.orca', 'bots', 'reviewer'), mainCwd = join(home, '.orca', 'bots', 'dispatcher');
  mkdirSync(workerCwd, { recursive: true });
  mkdirSync(mainCwd, { recursive: true });
  let spawns = 0;
  const stubSpawn = () => { spawns++; return { on() {}, unref() {} }; };
  const prevHome = process.env.HOME, prevHandle = process.env.ORCA_TERMINAL_HANDLE, prevCwd = process.cwd();
  process.env.HOME = home;
  delete process.env.ORCA_TERMINAL_HANDLE;
  try {
    process.chdir(workerCwd);
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 0);
    process.chdir(mainCwd);
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 1);
  } finally {
    process.chdir(prevCwd);
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
  }
});

test('audit snapshot --due --bg: audit.bg_snapshot defaults on (16h freshness); off starts no snapshot while foreground still runs', async () => {
  const { auditMain, snapshot } = await import('./audit-snapshot.mjs');
  const b = mkBank();
  put(b, join(runDir(), 'committed.txt'), 'abc\n');
  let spawns = 0;
  const stubSpawn = () => { spawns++; return { on() {}, unref() {} }; };
  delete process.env.BANK_AUDIT_BG_SNAPSHOT;
  try {
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 1);
    process.env.BANK_AUDIT_BG_SNAPSHOT = 'off';
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 1);
    assert.equal(existsSync(join(b, HISTORY_REL)), false);
    const fg = mkBank();
    put(fg, join(runDir(), 'committed.txt'), 'abc\n');
    assert.equal(await auditMain(['snapshot'], { bank: fg, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 1);
    assert.equal(rows(fg, 'snapshot').length, 1);
    process.env.BANK_AUDIT_BG_SNAPSHOT = 'on';
    for (const [hoursAgo, spawned] of [[15, 1], [17, 2]]) {
      const aged = mkBank();
      appendRows(aged, [{ kind: 'snapshot', week: '2026-W01' }], new Date(Date.now() - hoursAgo * 36e5));
      assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: aged, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
      assert.equal(spawns, spawned, `snapshot ${hoursAgo}h old`);
    }
  } finally {
    process.env.BANK_AUDIT_BG_SNAPSHOT = 'on';
  }
  const day1 = Date.parse('2026-12-07T10:00:00.000Z');
  const day2 = Date.parse('2026-12-08T10:00:00.000Z');
  await snapshot(b, day1);
  await snapshot(b, day2);
  assert.equal(rows(b, 'snapshot').length, 2);
});

test('audit snapshot: runs on consecutive days of one week each record fresh snapshot, context-size and rule-skill-stock rows', async () => {
  const { snapshot } = await import('./audit-snapshot.mjs');
  const b = mkBank();
  put(b, 'rules/global/r.md', 'a rule\n');
  put(b, 'skills/global/s/SKILL.md', '---\nname: s\ndescription: d\n---\nbody\n');
  const day1 = Date.parse('2026-12-07T10:00:00.000Z'), day2 = Date.parse('2026-12-08T10:00:00.000Z');
  await snapshot(b, day1);
  const once = { snapshot: rows(b, 'snapshot').length, 'context-size': rows(b, 'context-size').length, 'rule-skill-stock': rows(b, 'rule-skill-stock').length };
  assert.ok(once.snapshot === 1 && once['context-size'] > 0 && once['rule-skill-stock'] > 0, JSON.stringify(once));
  await snapshot(b, day2);
  for (const [kind, n] of Object.entries(once)) {
    const all = rows(b, kind);
    assert.equal(all.length, 2 * n, kind);
    assert.deepEqual([...new Set(all.map(r => String(r.at).slice(0, 10)))].sort(), ['2026-12-07', '2026-12-08'], kind);
  }
});

test('audit snapshot --bg: reviewer bot home skips without handle; dispatcher bot home spawns', async () => {
  const { auditMain } = await import('./audit-snapshot.mjs');
  const b = mkBank();
  const home = tmp(), revCwd = join(home, '.orca', 'bots', 'reviewer'), dispCwd = join(home, '.orca', 'bots', 'dispatcher');
  mkdirSync(revCwd, { recursive: true });
  mkdirSync(dispCwd, { recursive: true });
  let spawns = 0;
  const stubSpawn = () => { spawns++; return { on() {}, unref() {} }; };
  const prevHome = process.env.HOME, prevHandle = process.env.ORCA_TERMINAL_HANDLE, prevBank = process.env.MEMORY_BANK, prevCwd = process.cwd();
  process.env.HOME = home;
  process.env.MEMORY_BANK = b;
  delete process.env.ORCA_TERMINAL_HANDLE;
  try {
    process.chdir(revCwd);
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 0);

    process.chdir(dispCwd);
    assert.equal(await auditMain(['snapshot', '--due', '--bg'], { bank: b, spawnFn: /** @type {any} */ (stubSpawn) }), 0);
    assert.equal(spawns, 1);
  } finally {
    process.chdir(prevCwd);
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
    if (prevBank === undefined) delete process.env.MEMORY_BANK; else process.env.MEMORY_BANK = prevBank;
  }
});

test('audit snapshot: writes tool-events day rows for ended weeks consumed by tool-errors-per-session', async () => {
  const b = mkBank();
  const ended = new Date(Date.now() - 14 * 86400_000);
  const week = isoWeek(ended), day = dayOf(ended.getTime());
  appendToolEvent({ cli: 'claude', sid: 's1', tool: 'Read', ok: true, exit: 0 }, { bank: b, project: 'p', now: ended });
  appendToolEvent({ cli: 'claude', sid: 's1', tool: 'Bash', ok: false, exit: 1, error: 'EISDIR: illegal operation' }, { bank: b, project: 'p', now: ended });
  appendToolEvent({ cli: 'claude', sid: 's2', tool: 'Read', ok: true, exit: 0 }, { bank: b, project: 'p', now: ended });

  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  const teRows = rows(b, 'tool-events');
  assert.equal(teRows.length, 3);
  assert.ok(teRows.every(row => row.week === week && row.day === day && row.v === 2));

  const { results } = await runMeasures({ bank: b, ids: ['tool-errors-per-session'] });
  const find = (/** @type {string} */ id) => results.find(m => m.id === id && m.period === day);
  assert.deepEqual(find('tool-errors-per-session'), { id: 'tool-errors-per-session', period: day, value: 0.5, n: 2, unit: 'errors/session', combine: 'recompute', missing: [] });
  assert.deepEqual(find('tool-errors-per-session.sessions-with-errors'), { id: 'tool-errors-per-session.sessions-with-errors', period: day, value: 0.5, n: 2, unit: 'share', combine: 'recompute', missing: [] });
  assert.deepEqual(find('tool-errors-per-session.top.eisdir'), { id: 'tool-errors-per-session.top.eisdir', period: day, value: 1, n: 1, unit: 'errors', combine: 'sum', missing: [] });
});

test('audit snapshot: a week row of a gated kind becomes day rows from raw, once; the run says so and a rerun adds nothing', () => {
  const b = mkBank();
  const ended = new Date(Date.now() - 14 * 864e5), week = isoWeek(ended), day = dayOf(ended.getTime());
  const sig = /** @type {(ts: string, kind: string) => string} */ ((ts, kind) => JSON.stringify({ ts, guard: 'g1', version: '1', kind, cli: 'claude' }) + '\n');
  put(b, '.cache/guards/p/2026-01-01-abc.jsonl', sig(ended.toISOString(), 'run') + sig(ended.toISOString(), 'fire'));
  const legacy = { v: 2, kind: 'guard', key: `${week}|claude-code|p|g1`, week, at: '2026-12-01T00:00:00.000Z', platform: 'claude-code', project: 'p', guard: 'g1', kinds: { run: 1, fire: 1, error: 0, dispatcher: 0 }, results: { changed: 1, unchanged: 0, failed: 0 }, effects: { block: 0, inject: 0 } };
  mkdirSync(join(b, 'audit'), { recursive: true });
  writeFileSync(join(b, HISTORY_REL), JSON.stringify(legacy) + '\n');
  const first = snap(b);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /regrained guard: 1 weeks, 1 week rows -> 1 day rows/);
  const g = rows(b, 'guard');
  assert.deepEqual(g.map(r => [r.week, r.day, r.kinds, r.v]), [[week, day, { run: 1, fire: 1, error: 0, dispatcher: 0 }, 4]]);
  const guardLines = () => readFileSync(join(b, HISTORY_REL), 'utf8').split('\n').filter(l => l.includes('"kind":"guard"'));
  const before = guardLines();
  const second = snap(b);
  assert.equal(second.status, 0, second.stderr);
  assert.doesNotMatch(second.stdout, /regrained/);
  assert.deepEqual(guardLines(), before);
});

test('audit snapshot: stored curate-run rows of a backfill get their run-end day first, so a run collected after them in the same week is still written as a day row', () => {
  const b = mkBank(), old = '20261110-100000-p', fresh = '20261111-120000-p';
  const stored = { v: 1, kind: 'curate-run', key: `${old}|ready`, week: '2026-W48', at: '2026-11-27T10:00:00.000Z', run: old, project: 'p', state: 'ready', step: null, class: null, costUsd: null, costUnknown: null, roleCosts: null, durationMs: 5, manual: null, drafts: null, newNotes: null, updates: null, applied: null, declined: null, vetoed: null, appliedByKind: null, committed: false, files: [] };
  put(b, HISTORY_REL, JSON.stringify(stored) + '\n');
  put(b, '.cache/curate/runs.jsonl', [{ run: old, state: 'ready', durationMs: 5, at: Date.UTC(2026, 10, 10, 11) }, { run: fresh, state: 'ready', durationMs: 7, at: Date.UTC(2026, 10, 12, 12) }].map(e => JSON.stringify(e)).join('\n') + '\n');
  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  const byRun = Object.fromEntries(rows(b, 'curate-run').map(x => [x.run, x]));
  assert.deepEqual([byRun[old].day, byRun[old].week, byRun[fresh].day, byRun[fresh].week], ['2026-11-10', '2026-W46', '2026-11-12', '2026-W46']);
});
