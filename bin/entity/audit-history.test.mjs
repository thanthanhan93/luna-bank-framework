import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { HISTORY_REL, appendRows, replaceRows, readHistory, migrateAudit, migrateRoleInvariantKeys, judgeDir, lastSnapshotAt } from './audit-history.mjs';
import { KINDS, AUDIT_DIR, layerDirs } from './layers.mjs';

const GUARD = { kind: 'guard', week: '2026-W40', day: '2026-09-30', platform: 'claude-code', effects: { block: 0, inject: 0 }, project: 'p', guard: 'g', kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 }, results: { changed: 0, unchanged: 0, failed: 0 } };
const NOW = new Date('2026-11-16T10:00:00Z');

test('a bad row throws and nothing is written, even beside a good row', () => {
  const b = tmp(), bad = /** @type {Record<string, unknown>} */ ({ ...GUARD });
  delete bad.guard;
  assert.throws(() => appendRows(b, [bad], NOW), /audit history: guard: .*guard/);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
  assert.throws(() => appendRows(b, [GUARD, { ...bad, week: '2026-W41' }], NOW), /audit history: guard: /);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
});

test('a good row is stamped with the kind v; a rerun appends nothing', () => {
  const b = tmp();
  const [r] = appendRows(b, [GUARD], NOW);
  assert.equal(r.v, 3);
  assert.deepEqual(appendRows(b, [GUARD], NOW), []);
  assert.equal(readHistory(b).length, 1);
});

test('day rows of one guard on two days are two rows; the key carries the day', () => {
  const b = tmp();
  const rows = appendRows(b, [GUARD, { ...GUARD, day: '2026-10-01' }], NOW);
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(r => r.key)).size, 2);
  assert.match(rows[0].key, /^2026-W40\|2026-09-30\|claude-code\|p\|g$/);
});

test('a day row is stamped with the week of its day; a day outside the given week throws and writes nothing', () => {
  const b = tmp(), noWeek = /** @type {Record<string, unknown>} */ ({ ...GUARD });
  delete noWeek.week;
  assert.equal(appendRows(b, [/** @type {any} */ (noWeek)], NOW)[0].week, '2026-W40');
  const c = tmp();
  assert.throws(() => appendRows(c, [{ ...GUARD, week: '2026-W41' }], NOW), /day 2026-09-30 is not in week 2026-W41/);
  assert.equal(existsSync(join(c, HISTORY_REL)), false);
});

test('a week holds one shape per kind: a day row is not written into a week that holds a week-shaped row of its kind', () => {
  const b = tmp(), v2 = /** @type {Record<string, unknown>} */ ({ ...GUARD });
  delete v2.day;
  mkdirSync(join(b, AUDIT_DIR), { recursive: true });
  writeFileSync(join(b, HISTORY_REL), JSON.stringify({ v: 2, kind: 'guard', key: '2026-W40|claude-code|p|g', at: '2026-10-05T00:00:00Z', ...v2 }) + '\n');
  assert.deepEqual(appendRows(b, [GUARD], NOW), [], 'W40 already holds a week row');
  assert.equal(appendRows(b, [{ ...GUARD, week: '2026-W41', day: '2026-10-06' }], NOW).length, 1, 'W41 holds none');
  assert.equal(readHistory(b).length, 2);
});

test('unknown kind throws on append', () => {
  assert.throws(() => appendRows(tmp(), [{ kind: 'nope' }], NOW), /audit history: unknown kind nope/);
});

test('read skips torn lines and unknown kinds; check mode throws on a bad row', t => {
  const b = tmp(), f = join(b, HISTORY_REL);
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  assert.deepEqual(readHistory(b), []);
  assert.equal(errs.length, 0);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, '{"v":1,"kind":"guard","key":"k","week":"2026-W40","at":"x"}\n{"v":1,"kind":"nope","key":"k"}\n{torn');
  assert.equal(readHistory(b).length, 1);
  assert.throws(() => readHistory(b, { check: true }), /audit history: guard k: project: missing/);
});

test('a line whose kind is an array is not read', () => {
  const b = tmp(), f = join(b, HISTORY_REL);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, '{"v":1,"kind":["snapshot"],"key":"k","week":"2026-W40","at":"x"}\n');
  assert.equal(readHistory(b).length, 0);
});

const OLD = 'work/global/audit';
/** @param {unknown} kind @param {string} key */
const row = (kind, key) => JSON.stringify({ v: 1, kind, key, week: '2026-W40', at: 'x' });
/** @param {string} b @param {string} rel @param {string} s */
const put = (b, rel, s) => { const f = join(b, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); };

test('migrate: the whole folder moves; the old history is emptied, not deleted', () => {
  const b = tmp();
  put(b, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W40')}\n${row('snapshot', '2026-W41')}\n`);
  put(b, `${OLD}/items-used-backfill.jsonl`, 'x\n');
  put(b, `${OLD}/judge/w/j.jsonl`, 'y\n');
  const r = migrateAudit(b);
  assert.deepEqual(r.moved.sort(), ['items-used-backfill.jsonl', 'judge']);
  assert.equal(r.merged, 2);
  assert.equal(readFileSync(join(b, 'audit/judge/w/j.jsonl'), 'utf8'), 'y\n');
  assert.equal(existsSync(join(b, OLD, 'items-used-backfill.jsonl')), false);
  assert.equal(readFileSync(join(b, OLD, 'history.jsonl'), 'utf8'), '');
  assert.equal(readHistory(b).length, 2);
});

test('migrate: a line whose kind is an array is not merged', () => {
  const b = tmp();
  put(b, `${OLD}/history.jsonl`, `${row(['snapshot'], 'k')}\n`);
  assert.equal(migrateAudit(b).merged, 0);
  assert.equal(readHistory(b).length, 0);
});

test('migrate: only rows the new file lacks are appended; a reappearing old file merges again without duplicates', t => {
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  const b = tmp(), shared = row('snapshot', '2026-W40');
  put(b, `audit/history.jsonl`, `${shared}\n`);
  put(b, `${OLD}/history.jsonl`, `${shared}\nnull\n123\n${row('snapshot', '2026-W41')}\n{torn\n${row('nope', 'k')}\n`);
  assert.equal(migrateAudit(b).merged, 1);
  assert.equal(errs.length, 0);
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W40', '2026-W41']);
  put(b, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W41')}\n${row('snapshot', '2026-W42')}\n`);
  assert.equal(migrateAudit(b).merged, 1);
  assert.deepEqual(readHistory(b).map(r => r.key), ['2026-W40', '2026-W41', '2026-W42']);
  assert.equal(migrateAudit(b).merged, 0);
});

test('migrate: nothing to do, a name clash and an old-only bank', () => {
  assert.deepEqual(migrateAudit(tmp()), { moved: [], merged: 0 });
  const b = tmp();
  put(b, `${OLD}/a.jsonl`, 'old\n');
  put(b, 'audit/a.jsonl', 'new\n');
  assert.deepEqual(migrateAudit(b), { moved: [], merged: 0 });
  assert.equal(readFileSync(join(b, OLD, 'a.jsonl'), 'utf8'), 'old\n');
  const c = tmp();
  put(c, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W40')}\n`);
  assert.deepEqual(readHistory(c), []);
});

test('audit/ is not a serve tab or a layer', () => {
  assert.equal(KINDS.includes(AUDIT_DIR), false);
  assert.equal(layerDirs().includes(AUDIT_DIR), false);
});

test('judgeDir joins the bank, audit and week', () => {
  assert.equal(judgeDir('/b', '2026-W40'), '/b/audit/judge/2026-W40');
});

test('lastSnapshotAt: returns latest non-partial finite snapshot timestamp, skips malformed/partial, logs bad lines', t => {
  const b = tmp();
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  assert.equal(lastSnapshotAt(b), null);
  assert.equal(errs.length, 0);
  put(b, HISTORY_REL, [
    JSON.stringify({ v: 1, kind: 'guard', key: 'k', week: '2026-W40', at: '2026-10-05T00:00:00Z' }),
    JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W40', week: '2026-W40', at: '2026-10-01T00:00:00Z' }),
    JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W41|partial', week: '2026-W41', partial: true, at: '2026-10-10T00:00:00Z' }),
    JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W42', week: '2026-W42', at: '2026-10-03T00:00:00Z' }),
    JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W44', week: '2026-W44', at: '2026-10-02T00:00:00Z' }),
    JSON.stringify({ v: 1, kind: 'snapshot', key: '2026-W43', week: '2026-W43', at: 'not-a-date' }),
    '{"kind":"snapshot",torn',
  ].join('\n') + '\n');

  assert.equal(lastSnapshotAt(b), Date.parse('2026-10-03T00:00:00Z'));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /1 malformed snapshot line/);

  const bDir = tmp();
  mkdirSync(join(bDir, HISTORY_REL), { recursive: true });
  assert.deepEqual(readHistory(bDir), []);
  assert.equal(lastSnapshotAt(bDir), null);
  assert.equal(errs.length, 3);
});

test('appendRows and migrateAudit handle missing trailing newline and empty history', t => {
  const b = tmp();
  put(b, HISTORY_REL, '');
  appendRows(b, [{ kind: 'snapshot', week: '2026-W40' }, { kind: 'snapshot', week: '2026-W41' }], NOW);
  assert.equal(readHistory(b).length, 2);
  assert.equal(readFileSync(join(b, HISTORY_REL), 'utf8').startsWith('\n'), false);

  const b2 = tmp();
  put(b2, HISTORY_REL, row('snapshot', '2026-W40'));
  appendRows(b2, [{ kind: 'snapshot', week: '2026-W41' }], NOW);
  assert.equal(readHistory(b2).length, 2);
  appendRows(b2, [{ kind: 'snapshot', week: '2026-W42' }], NOW);
  assert.equal(readFileSync(join(b2, HISTORY_REL), 'utf8').includes('\n\n'), false);

  const b3 = tmp();
  put(b3, HISTORY_REL, row('snapshot', '2026-W40'));
  put(b3, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W41')}\n`);
  assert.equal(migrateAudit(b3).merged, 1);
  assert.equal(readHistory(b3).length, 2);
  put(b3, `${OLD}/history.jsonl`, `${row('snapshot', '2026-W42')}\n`);
  assert.equal(migrateAudit(b3).merged, 1);
  assert.equal(readFileSync(join(b3, HISTORY_REL), 'utf8').includes('\n\n'), false);

  const b4 = tmp();
  put(b4, `${OLD}/history.jsonl`, '');
  assert.equal(migrateAudit(b4).merged, 0);

  const b5 = tmp();
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  put(b5, `${OLD}/other.jsonl`, 'x\n');
  assert.deepEqual(migrateAudit(b5), { moved: ['other.jsonl'], merged: 0 });
  assert.equal(errs.length, 0);

  const b6 = tmp();
  put(b6, `${OLD}/history.jsonl`, '\n');
  assert.equal(migrateAudit(b6).merged, 0);
  assert.equal(readFileSync(join(b6, OLD, 'history.jsonl'), 'utf8'), '');
});

test('migrateRoleInvariantKeys rewrites legacy unprefixed keys, dedupes duplicates, preserves other rows, and is idempotent', () => {
  const b = tmp();
  const legacyChecked = { v: 1, kind: 'role-invariants', key: 'lead|claude|s1|checked', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', role: 'lead', cli: 'claude', session: 's1', checked: true };
  const legacyHit = { v: 1, kind: 'role-invariants', key: 'lead|claude|s1|L1|0', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', role: 'lead', cli: 'claude', session: 's1', invariant: 'L1', evidence: 0 };
  const dupPrefixedHit = { ...legacyHit, key: '2026-W48|lead|claude|s1|L1|0' };
  const snap = { v: 1, kind: 'snapshot', key: '2026-W48', week: '2026-W48', at: '2026-11-26T00:00:00.000Z' };
  put(b, HISTORY_REL, `${JSON.stringify(legacyChecked)}\n${JSON.stringify(legacyHit)}\n${JSON.stringify(dupPrefixedHit)}\n${JSON.stringify(snap)}\n{torn\n`);

  assert.equal(migrateRoleInvariantKeys(b), 3);
  assert.equal(migrateRoleInvariantKeys(b), 0);

  const rows = readHistory(b);
  assert.deepEqual(rows.filter(r => r.kind === 'role-invariants').map(r => r.key), [
    '2026-W48|lead|claude|s1|checked',
    '2026-W48|lead|claude|s1|L1|0',
  ]);
  assert.equal(rows.filter(r => r.kind === 'snapshot').length, 1);
  assert.ok(readFileSync(join(b, HISTORY_REL), 'utf8').includes('{torn\n'));

  const appended = appendRows(b, [
    { kind: 'role-invariants', week: '2026-W48', role: 'lead', cli: 'claude', session: 's1', checked: true },
    { kind: 'role-invariants', week: '2026-W48', role: 'lead', cli: 'claude', session: 's1', invariant: 'L1', evidence: 0 },
  ], NOW);
  assert.deepEqual(appended, []);
  assert.deepEqual(readdirSync(join(b, AUDIT_DIR)).filter(f => f.startsWith('.tmp-')), []);
});

test('migrateRoleInvariantKeys replaces history atomically and cleans up temp file on write or rename failure', () => {
  const legacy = JSON.stringify({ v: 1, kind: 'role-invariants', key: 'lead|claude|s1|checked', week: '2026-W48', at: '2026-11-26T00:00:00.000Z', role: 'lead', cli: 'claude', session: 's1', checked: true }) + '\n';

  const bWrite = tmp();
  put(bWrite, HISTORY_REL, legacy);
  assert.throws(() => migrateRoleInvariantKeys(bWrite, {
    writeFn: (p, data) => { writeFileSync(p, String(data).slice(0, 10)); throw new Error('disk full'); },
  }), /disk full/);
  assert.equal(readFileSync(join(bWrite, HISTORY_REL), 'utf8'), legacy);
  assert.deepEqual(readdirSync(join(bWrite, AUDIT_DIR)).filter(f => f.startsWith('.tmp-')), []);

  const bRename = tmp();
  put(bRename, HISTORY_REL, legacy);
  assert.throws(() => migrateRoleInvariantKeys(bRename, {
    renameFn: () => { throw new Error('rename failed'); },
  }), /rename failed/);
  assert.equal(readFileSync(join(bRename, HISTORY_REL), 'utf8'), legacy);
  assert.deepEqual(readdirSync(join(bRename, AUDIT_DIR)).filter(f => f.startsWith('.tmp-')), []);
});

const SC = { kind: 'session-cost', platform: 'opencode', session: 's1', agent: null, model: 'm', project: 'p', directory: '/p', cost: 1, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0 };

test('replaceRows drops the named rows, stamps and appends the new rows, and keeps every other line as it was', () => {
  const b = tmp(), file = join(b, HISTORY_REL);
  appendRows(b, [GUARD, { ...SC, day: '2026-11-10' }], NOW);
  writeFileSync(file, readFileSync(file, 'utf8') + 'not json\n');
  const before = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const [old] = readHistory(b).filter(r => r.kind === 'session-cost');
  const out = replaceRows(b, new Set([`session-cost\n${old.key}`]), [{ ...SC, session: 's2', day: '2026-11-12' }], new Date('2026-12-01T00:00:00Z'));
  assert.deepEqual(out.map(r => [r.kind, r.key, r.week, r.v]), [['session-cost', 'opencode|s2', '2026-W46', 2]]);
  const after = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  assert.deepEqual(after.slice(0, 2), [before[0], before[2]], 'the guard row and the malformed line stay in place');
  assert.equal(after.length, 3);
  assert.equal(JSON.parse(after[2]).session, 's2');
});

test('replaceRows with a bad new row throws and leaves the file as it was', () => {
  const b = tmp(), file = join(b, HISTORY_REL);
  appendRows(b, [{ ...SC, day: '2026-11-10' }], NOW);
  const before = readFileSync(file, 'utf8');
  const [old] = readHistory(b);
  assert.throws(() => replaceRows(b, new Set([`session-cost\n${old.key}`]), [{ ...SC, session: 's2' }], NOW), /audit history: session-cost: .*day/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readdirSync(join(b, AUDIT_DIR)).filter(f => f.startsWith('.tmp-')), []);
});

test('replaceRows with nothing to drop or add does not touch the file', () => {
  const b = tmp();
  assert.deepEqual(replaceRows(b, new Set(), [], NOW), []);
  assert.equal(existsSync(join(b, HISTORY_REL)), false);
});

test('readHistory with check rejects a week row of a gated kind outside the weeks before its cutover', () => {
  const b = tmp(), file = join(b, HISTORY_REL);
  mkdirSync(join(b, AUDIT_DIR), { recursive: true });
  writeFileSync(file, JSON.stringify({ v: 1, key: 'opencode|s1', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', ...SC }) + '\n');
  assert.equal(readHistory(b).length, 1);
  assert.throws(() => readHistory(b, { check: true }), /session-cost: week row in 2026-W45/);
});

test('replaceRows that drops every row leaves an empty file, not a lone newline', () => {
  const b = tmp(), file = join(b, HISTORY_REL);
  appendRows(b, [{ ...SC, day: '2026-11-10' }], NOW);
  const [old] = readHistory(b);
  assert.deepEqual(replaceRows(b, new Set([`session-cost\n${old.key}`]), [], NOW), []);
  assert.equal(readFileSync(file, 'utf8'), '');
});
