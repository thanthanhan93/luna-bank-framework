import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chmodSync } from 'node:fs';
import { tmp, runT, mkbank, g, putSignals } from '../testkit.mjs';
import { today } from '../infra/time.mjs';
import { HISTORY_REL, isoWeek, readHistory, appendRows } from '../entity/audit-history.mjs';

// A fake `gh` first on PATH: prints $FAKE_GH_OUT, or fails when it is unset, so no test reaches GitHub.
const fakeBin = tmp();
writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\n[ -n "$FAKE_GH_OUT" ] || exit 1\ncat "$FAKE_GH_OUT"\n');
chmodSync(join(fakeBin, 'gh'), 0o755);
process.env.PATH = `${fakeBin}:${process.env.PATH}`;
delete process.env.FAKE_GH_OUT;
// Snapshot scans transcripts and the router and opencode stores: point all three at empty temp stores so no test reads the real home.
process.env.CLAUDE_CONFIG_DIR = tmp();
process.env.SA_ROUTER_DB = join(tmp(), 'absent.sqlite');
process.env.BANK_OPENCODE_DB = join(tmp(), 'absent.db');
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

const measure = (b, id) => rows(b, 'measure').find(r => r.id === id);
const iso = ms => new Date(ms).toISOString();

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
  put(b, join(runDir(b), 'apply.json'), { applied: [{ target: 'rules/global/r.md', kind: 'rule' }], declined: [{ target: 'rules/global/d.md' }], vetoed: [{ target: 'skills/global/v/SKILL.md' }] });
  put(b, join(runDir(b), 'drafts.json'), [{ target: 'rules/global/s.md', skip: 'covered' }, { target: 'rules/global/r.md' }]);
  const fl = (...o) => o.map(x => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...x })).join('\n') + '\n';
  put(b, join(runDir(b, '20261101-000000-p'), 'findings.jsonl'), fl({ severity: 'dropped', class: 'item' }, { severity: 'dropped', class: 'item' }, { severity: 'error', class: 'omission' }));
  put(b, join(runDir(b, '20261103-000000-p'), 'draft', 'drafts.json'), []); // new layout, no bad event: no findings.jsonl, counts zero
  put(b, join(runDir(b, '20261021-000000-p'), 'apply.json'), [{ target: 'rules/global/old.md', outcome: 'written' }]);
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
  const { b, gh, mo, prs } = measureBank();
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'fire', effect: 'block' }, { guard: 'gd', kind: 'fire', effect: 'inject' }, { guard: 'gd', kind: 'run' }], { sid: 'abcdef12' });
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'run' }], { sid: '12345678' });
  await putSignals(b, 'p', [{ guard: 'gd', kind: 'fire', effect: 'inject' }], { sid: 'ses_abcdef' });
  process.env.FAKE_GH_OUT = gh;
  try {
    const r1 = snap(b);
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r1.stderr, '', 'no measure skipped');
    const week = isoWeek(new Date());
    for (const r of rows(b, 'measure')) assert.equal(r.key, `${week}|${r.id}`);
    assert.deepEqual(['value', 'n', 'unit', 'missing'].map(k => measure(b, `corrects-lines-per-month.${mo}`)[k]), [2, 2, 'lines', ['harm', 'pi']], 'two CORRECTS lines in two logs; the stub does not count');
    assert.equal(measure(b, `recorded-mistakes.${mo}`).value, 2, 'Failures and Lessons bullets, `- none` excluded');
    assert.equal(measure(b, 'guard-block-fires-per-session.gd.claude-code').value, 0.5, 'one block over two Claude Code session files');
    assert.equal(measure(b, 'guard-inject-fires-per-session.gd.opencode').value, 1);
    assert.equal(measure(b, `curate-written-invalidated-share.${mo}`).value, 0.5, 'of four curate-written paths, inv.md carries invalid_at and old.md is named by a CORRECTS line');
    assert.equal(measure(b, `curate-written-invalidated-share.${mo}`).n, 4);
    assert.deepEqual([measure(b, 'hq-no-rework-share-proxy').value, measure(b, 'hq-no-rework-share-proxy').n], [2 / 3, 3], 'PRs 1 to 3 merged 14 to 44 days ago; only PR 1 has a later fix on a shared code file');
    const months = new Map();
    for (const p of prs) { const m = p.mergedAt.slice(0, 7); const c = months.get(m) || [0, 0]; c[0] += p.title.startsWith('fix') ? 1 : 0; c[1]++; months.set(m, c); }
    for (const [m, [k, n]] of months) assert.deepEqual([measure(b, `fix-prs-per-merged-pr.${m}`).value, measure(b, `fix-prs-per-merged-pr.${m}`).n], [k / n, n]);
    assert.equal(rows(b, 'measure').filter(r => r.id.startsWith('curate-fix-prs-per-month.')).reduce((a, r) => a + r.value, 0), 1);
    assert.equal(measure(b, 'pr-open-to-merge-hours-median-proxy').value, 3, 'median of 2h and 4h over the last 7 days');
    assert.ok(measure(b, 'orchestrate-skill-bytes').value > 0);
    assert.ok(rows(b, 'measure').some(r => r.id.startsWith('session-start-chars.')));
    const before = readFileSync(join(b, HISTORY_REL), 'utf8');
    assert.equal(snap(b).status, 0);
    assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8'), before, 'rerun in the same week appended nothing');
  } finally { delete process.env.FAKE_GH_OUT; }
});

test('audit snapshot: gh failing skips only the PR measures; the others and the snapshot marker are written', () => {
  const { b } = measureBank();
  const r = snap(b);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /measure skipped: hq-no-rework-share-proxy: gh pr list failed/);
  assert.ok(!rows(b, 'measure').some(x => /^(hq-|fix-prs|curate-fix-prs|pr-open)/.test(x.id) && !x.error), 'no PR measure value row');
  assert.ok(rows(b, 'measure').some(x => !x.error && !/^(hq-|fix-prs|curate-fix-prs|pr-open)/.test(x.id)), 'non-PR measures still written');
  assert.equal(rows(b, 'snapshot').length, 1);
});

test('audit snapshot: a skipped measure leaves an error row and a partial marker; --due retries, and a later real value lands', async () => {
  const { b, gh } = measureBank();
  assert.equal(snap(b).status, 0);
  const err = measure(b, 'hq-no-rework-share-proxy');
  assert.equal(err.value, null);
  assert.match(err.error, /gh pr list failed/);
  assert.match(err.key, /\|error$/);
  assert.equal(rows(b, 'snapshot')[0].partial, true);
  assert.match(snap(b, '--due').stdout, /audit snapshot: /, 'partial marker: due again');
  assert.doesNotMatch(snap(b, '--due').stdout, /not due/);
  process.env.FAKE_GH_OUT = gh;
  try {
    assert.equal(snap(b, '--due').status, 0);
    assert.ok(readHistory(b).some(r => r.kind === 'measure' && r.id === 'hq-no-rework-share-proxy' && r.value !== null), 'real value written after the error row');
    assert.ok(rows(b, 'snapshot').some(r => !r.partial));
    assert.match(snap(b, '--due').stdout, /not due/);
  } finally { delete process.env.FAKE_GH_OUT; }
});

test('audit snapshot: a guard with sessions but no fires gets a 0 row, not a missing one', async () => {
  const b = mkbank();
  put(b, 'guards/global/quiet/GUARD.md', '---\nevent: UserPromptSubmit\n---\nb\n');
  await putSignals(b, 'p', [{ guard: 'other', kind: 'run' }], { sid: 'abcdef12' });
  assert.equal(snap(b).status, 0);
  assert.equal(measure(b, 'guard-block-fires-per-session.quiet.claude-code').value, 0);
});

test('audit snapshot: corrects-lines and recorded-mistakes split by the log session platform; no platform-split in missing', () => {
  const b = mkbank(), mo = today().slice(0, 7);
  const log = (n, session, body) => put(b, `work/p/log/${today()}-${n}-x.md`, (session === null ? '' : `session: ${session}\n`) + body);
  const bad = 'Failures:\n- broke\nOpen:\n- CORRECTS knowledge/p/a.md: wrong\n';
  log('1000', '0a1b2c3d-1111-2222-3333-444455556666', bad);
  log('1001', 'abcdef12', bad + '- CORRECTS knowledge/p/b.md: wrong\n');
  log('1002', 'ses_abc123', bad);
  log('1003', 'opencode', bad);
  log('1004', 'opencode-bank-ui-resume', bad);
  log('1005', 'some-slug', bad);
  log('1006', null, bad);
  assert.equal(snap(b).status, 0);
  const at = (id, pf) => measure(b, `${id}.${mo}${pf ? `.${pf}` : ''}`);
  assert.deepEqual([at('corrects-lines-per-month')?.value, at('corrects-lines-per-month')?.n], [8, 7], 'existing per-month result stays');
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(pf => [at('corrects-lines-per-month', pf).value, at('corrects-lines-per-month', pf).n]), [[3, 2], [3, 3], [2, 2]]);
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(pf => at('recorded-mistakes', pf).value), [2, 3, 2]);
  for (const id of ['corrects-lines-per-month', 'recorded-mistakes']) for (const pf of [undefined, 'claude-code', 'opencode', 'unknown']) assert.ok(!at(id, pf).missing.includes('platform-split') && at(id, pf).missing.includes('pi'));
});

test('audit snapshot: a log with no session line takes the platform of the stub that lists it under bank writes', () => {
  const b = mkbank(), mo = today().slice(0, 7), bad = 'Failures:\n- broke\nOpen:\n- CORRECTS knowledge/p/a.md: wrong\n';
  const stub = (n, session, logs) => put(b, `work/p/log/${today()}-${n}-stub-${n}.md`, `session: ${session}\nbank writes:\n${logs.map(l => `- work/p/log/${l}`).join('\n')}\nfiles modified:\n`);
  const log = (n, body, session) => put(b, `work/p/log/${today()}-${n}-x.md`, (session ? `session: ${session}\n` : '') + body);
  log('1100', bad); log('1101', bad); log('1102', bad); log('1103', bad); log('1104', bad, 'ses_own');
  stub('1100', 'ses_abc', [`${today()}-1100-x.md`]);
  stub('1101', '0a1b2c3d-1111-2222-3333-444455556666', [`${today()}-1101-x.md`, `archive/${today()}-1103-x.md`]);
  stub('1102', 'ses_def', [`${today()}-1101-x.md`]);
  stub('1103', 'not-an-id', [`${today()}-1102-x.md`]);
  assert.equal(snap(b).status, 0);
  const n = pf => measure(b, `corrects-lines-per-month.${mo}.${pf}`)?.n ?? 0;
  assert.deepEqual(['claude-code', 'opencode', 'unknown'].map(n), [1, 2, 2], '1103 claude-code via an archive path, 1100 opencode via stub, 1104 own line; 1101 listed by stubs of two platforms and 1102 by a stub with an unknown id stay unknown');
});

test('audit snapshot --due --bg: a due bank starts a detached child that writes rows', async () => {
  const b = mkBank();
  put(b, `${runDir(b)}/apply.json`, { applied: [] });
  const r = snap(b, '--due', '--bg');
  assert.equal(r.status, 0, r.stderr);
  for (let i = 0; i < 100 && !rows(b, 'snapshot').length; i++) await new Promise(res => setTimeout(res, 100));
  assert.equal(rows(b, 'snapshot').length, 1);
  assert.ok(rows(b, 'curate-run').length >= 1);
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
  const { lastSnapshotAt } = await import('../entity/audit-history.mjs');
  assert.equal(lastSnapshotAt(b), null);
});

test('audit snapshot: curate-end rows are the raw ledger lines; curate-run v3 carries source and by-kind counts; the curate measures are not written as measure rows', () => {
  const b = mkBank();
  put(b, join(runDir(b), 'apply.json'), { applied: [{ target: 'rules/global/a.md', kind: 'rule' }], declined: [{ target: 'rules/global/d.md', kind: 'rule' }, { target: 'p/n.md', kind: 'note' }], vetoed: [{ target: 'skills/global/v/SKILL.md', kind: 'skill' }] });
  put(b, join(runDir(b), 'drafts.json'), [{ target: 'rules/global/s.md', kind: 'rule', skip: 'covered' }, { target: 'skills/global/t/SKILL.md', kind: 'skill', skip: 'not-rule' }, { target: 'rules/global/a.md', kind: 'rule' }]);
  put(b, join(runDir(b), 'committed.txt'), 'abc\n');
  const ends = [{ run: RUN, project: 'p', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0, at: 1794514852648 }, { run: RUN, state: 'ready', at: 1794514952648 }];
  put(b, '.cache/curate/runs.jsonl', ends.map(e => JSON.stringify(e)).join('\n') + '\n');
  assert.equal(snap(b).status, 0);
  const [run] = rows(b, 'curate-run');
  assert.equal(run.v, 3);
  assert.equal(run.source, 'dir');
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
