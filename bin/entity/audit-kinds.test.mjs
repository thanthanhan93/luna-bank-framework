import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KIND_TABLE, DAY_GRAIN_FROM, checkRow, sampleRow, missingPaths, weekRowAllowed, grainProblems } from './audit-kinds.mjs';
import { periodKind, periodBounds } from './period.mjs';

test('guard row without common fields passes; missing guard is named', () => {
  const row = { platform: 'claude-code', day: '2026-11-10', effects: { block: 0, inject: 0 }, project: 'p', guard: 'g', kinds: { run: 0, fire: 0, error: 0, dispatcher: 0 } };
  assert.deepEqual(checkRow('guard', row), []);
  const v1 = /** @type {Record<string, unknown>} */ ({ ...row, results: { changed: 0, unchanged: 0, failed: 0 } });
  delete v1.platform; delete v1.effects; delete v1.day;
  assert.deepEqual(checkRow('guard', v1, 1), [], 'a v1 row passes its own version');
  const v2 = /** @type {Record<string, unknown>} */ ({ ...row, results: { changed: 0, unchanged: 0, failed: 0 } });
  delete v2.day;
  assert.deepEqual(checkRow('guard', v2, 2), [], 'a v2 (week-shaped) row passes its own version');
  assert.deepEqual(checkRow('guard', v2), ['day: missing', 'results: unexpected field'], 'the current version needs the day and has no results');
  const rest = /** @type {Record<string, unknown>} */ ({ ...row });
  delete rest.guard;
  const p = checkRow('guard', rest);
  assert.equal(p.length, 1);
  assert.match(p[0], /guard/);
});

test('wrong type names the field', () => {
  const row = { ...sampleRow('curate-run'), drafts: 'x' };
  assert.match(checkRow('curate-run', row).join(), /drafts/);
});

test('unknown kind', () => assert.deepEqual(checkRow('nope', {}), ['unknown kind nope']));

test('every kind accepts its sample row', () => {
  for (const k of /** @type {Array<keyof typeof KIND_TABLE>} */ (Object.keys(KIND_TABLE))) {
    assert.equal(KIND_TABLE[k].name, k);
    assert.deepEqual(checkRow(k, sampleRow(k)), [], k);
  }
});

const V4_PATHS = ['claimsFact', 'claimsLesson', 'draftedByKind', 'draftedByKind.note', 'draftedByKind.skill', 'draftedByKind.rule', 'appliedByScope', ...['note', 'skill', 'rule'].flatMap(k => [`appliedByScope.${k}`, `appliedByScope.${k}.project`, `appliedByScope.${k}.global`])];

test('curate-run v1 rows (no findings) pass at v 1 and report findings missing', () => {
  const old = { ...sampleRow('curate-run') };
  for (const k of ['findings', 'source', 'declinedByKind', 'vetoedByKind', 'skippedByKind', 'claimsFact', 'claimsLesson', 'draftedByKind', 'appliedByScope']) delete old[k];
  assert.deepEqual(checkRow('curate-run', old, 1), []);
  assert.match(checkRow('curate-run', old).join(), /findings/);
  assert.ok(missingPaths('curate-run', { v: 1 }).includes('findings'));
  assert.deepEqual(missingPaths('curate-run', { v: 2 }), ['source', 'declinedByKind', 'declinedByKind.rule', 'declinedByKind.skill', 'vetoedByKind', 'vetoedByKind.rule', 'vetoedByKind.skill', 'skippedByKind', 'skippedByKind.rule', 'skippedByKind.skill', ...V4_PATHS]);
  assert.deepEqual(missingPaths('curate-run', { v: 3 }), V4_PATHS);
  assert.deepEqual(missingPaths('curate-run', { v: 4 }), []);
});

test('snapshot key', () => {
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46', partial: true }), '2026-W46|partial');
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46' }), '2026-W46');
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46', at: '2026-11-12T10:00:00.000Z' }), '2026-W46|2026-11-12');
  assert.equal(KIND_TABLE.snapshot.key({ week: '2026-W46', at: '2026-11-12T10:00:00.000Z', partial: true }), '2026-W46|2026-11-12|partial');
  assert.equal(KIND_TABLE['context-size'].key({ week: '2026-W46', at: '2026-11-12T10:00:00.000Z', scope: 'global' }), '2026-W46|2026-11-12|global');
  assert.equal(KIND_TABLE['rule-skill-stock'].key({ week: '2026-W46', at: '2026-11-12T10:00:00.000Z', scope: 'global' }), '2026-W46|2026-11-12|global');
});

test('missingPaths lists current-schema paths the row version lacks', () => {
  const table = /** @type {typeof KIND_TABLE} */ (/** @type {unknown} */ ({ k: { name: 'k', v: 2, key: () => 'k', fields: { 1: { a: 'string' }, 2: { a: 'string', platform: 'string' } } } }));
  assert.deepEqual(missingPaths('k', { v: 1 }, table), ['platform']);
  assert.deepEqual(missingPaths('k', { v: 2 }, table), []);
  assert.deepEqual(checkRow('k', { a: 'x' }, 1, table), []);
  assert.match(checkRow('k', { a: 'x' }, 2, table).join(), /platform/);
});

test('orca-run v1 accepts optional dispatcherSession (string or null) and rejects non-string', () => {
  const base = sampleRow('orca-run');
  assert.deepEqual(checkRow('orca-run', { ...base, dispatcherSession: 'disp-1' }), []);
  assert.deepEqual(checkRow('orca-run', { ...base, dispatcherSession: null }), []);
  assert.match(checkRow('orca-run', { ...base, dispatcherSession: 123 }).join(), /dispatcherSession/);
});

test('key functions handle platform/source variants', () => {
  assert.equal(KIND_TABLE.guard.key({ week: '2026-W40', project: 'p', guard: 'g' }), '2026-W40|p|g');
  assert.equal(KIND_TABLE.guard.key({ week: '2026-W40', platform: 'claude-code', project: 'p', guard: 'g' }), '2026-W40|claude-code|p|g');
  assert.equal(KIND_TABLE['session-cost'].key({ platform: 'opencode', session: 's1', agent: 'a1' }), 'opencode|s1');
  assert.equal(KIND_TABLE['session-cost'].key({ platform: 'agy', session: 's1', agent: 'a1' }), 'agy|s1');
  assert.equal(KIND_TABLE['session-cost'].key({ platform: 'claude-code', session: 's1', agent: 'a1' }), 'claude-code|s1|a1');
  assert.equal(KIND_TABLE['role-map-misses'].key({ ts: 't1', handle: 'h1' }), 't1|h1|');
  assert.equal(KIND_TABLE['role-map-misses'].key({ ts: 't1', handle: 'h1', source: 'hook' }), 't1|h1|hook');
  assert.equal(KIND_TABLE['orca-dispatch-error'].key({ dispatch: 'ctx_abc' }), 'ctx_abc');
});

test('optional fields accept valid types and reject wrong types across kinds', () => {
  const cases = {
    'curate-end': { project: ['p', 1], step: ['s', 1], class: ['c', 1], costUsd: [1, 'x'], costUnknown: [1, 'x'], durationMs: [1, 'x'], manual: [true, 'x'] },
    'curate-role': { step: ['s', 1], model: ['m', 1], effort: ['e', 1], costUsd: [1, 'x'], durationMs: [1, 'x'] },
    'curate-units': { project: ['p', 1], budget: [1, 'x'], units: [1, 'x'], batches: [1, 'x'] },
    'curate-finding': { step: ['s', 1], role: ['r', 1], attempt: [1, 'x'], class: ['c', 1] },
    'context-size': { total: [1, 'x'] },
    'session-cost': { parent: ['p', 1], costEstimated: [true, 'x'] },
    snapshot: { partial: [true, 'x'] },
    'orca-run': { pr: [1, 'x'], commits: [1, 'x'], ownerTurns: [1, 'x'] },
    'role-map-misses': { source: ['hook', 1] },
  };
  for (const [kind, fields] of Object.entries(cases)) {
    const base = sampleRow(kind);
    for (const [f, [good, bad]] of Object.entries(fields)) {
      assert.deepEqual(checkRow(kind, { ...base, [f]: good }), [], `${kind}.${f} good`);
      assert.match(checkRow(kind, { ...base, [f]: bad }).join(), new RegExp(f), `${kind}.${f} bad`);
    }
  }
});

test('the six collector-gated kinds: the current version carries day, the version before stays readable without it, and a week row keeps its week-only key', () => {
  const table = /** @type {Record<string, { v: number, key: (r: Record<string, unknown>) => string, fields: Record<number, Record<string, unknown>> }>} */ (/** @type {unknown} */ (KIND_TABLE));
  for (const kind of ['session-cost', 'bank-use', 'guard', 'guard-sessions', 'tool-events', 'test-run-week']) {
    const { v, fields } = table[kind];
    assert.ok('day' in fields[v], `${kind} v${v} has day`);
    const dayless = kind === 'test-run-week' ? 1 : kind === 'guard' ? 2 : v - 1;
    assert.ok(!('day' in fields[dayless]), `${kind} v${dayless} has no day`);
  }
  const base = { week: '2026-W49', platform: 'claude-code', project: 'p', guard: 'g' };
  assert.equal(table.guard.key(base), '2026-W49|claude-code|p|g');
  assert.equal(table.guard.key({ ...base, day: '2026-12-01' }), '2026-W49|2026-12-01|claude-code|p|g');
  assert.equal(table['guard-sessions'].key({ week: '2026-W49', day: '2026-12-01', platform: 'opencode' }), '2026-W49|2026-12-01|opencode');
  assert.deepEqual(Object.keys(table['test-run-week'].fields[3]).filter((f) => !(f in table['test-run-week'].fields[2])), ['?orphansMax']);
  assert.equal(table['test-run-week'].key({ week: '2026-W49', day: '2026-12-01', project: 'p' }), '2026-W49|2026-12-01|p');
  assert.equal(table['session-cost'].key({ platform: 'opencode', session: 's', day: '2026-12-01' }), 'opencode|s', 'a session keeps one key whatever its day');
});

test('the day grain of each gated kind starts on a Monday, and a week row is valid only in a week before it', () => {
  assert.deepEqual(Object.keys(DAY_GRAIN_FROM).sort(), ['bank-use', 'guard', 'guard-sessions', 'session-cost', 'test-run-week', 'tool-events']);
  for (const [kind, from] of Object.entries(DAY_GRAIN_FROM)) {
    assert.ok(Object.hasOwn(KIND_TABLE, kind), `${kind} is a kind`);
    if (from === null) continue;
    assert.equal(periodKind(from), 'day');
    assert.equal(new Date(/** @type {{ startMs: number }} */ (periodBounds(from)).startMs).getUTCDay(), 1, `${kind} cutover ${from} is a Monday`);
  }
  assert.equal(weekRowAllowed('guard', '2026-W46'), true);
  assert.equal(weekRowAllowed('guard', '2026-W47'), false, 'the week holding the cutover day is a day-row week');
  assert.equal(weekRowAllowed('session-cost', '2026-W01'), false, 'a kind with no cutover takes no week row');
  assert.equal(weekRowAllowed('curate-run', '2026-W01'), false);
});

test('grainProblems names a week row outside the weeks before the cutover and passes day rows and other kinds', () => {
  assert.deepEqual(grainProblems('guard', { week: '2026-W46' }), []);
  assert.match(grainProblems('guard', { week: '2026-W47' }).join(), /guard: week row in 2026-W47.*2026-11-16/);
  assert.match(grainProblems('session-cost', { week: '2026-W45' }).join(), /session-cost: week row in 2026-W45/);
  assert.deepEqual(grainProblems('session-cost', { week: '2026-W45', day: '2026-11-10' }), []);
  assert.deepEqual(grainProblems('context-size', { week: '2026-W45' }), []);
});
