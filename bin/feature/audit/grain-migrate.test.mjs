import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { HISTORY_REL, readHistory } from '../../entity/audit-history.mjs';
import { KIND_TABLE } from '../../entity/audit-kinds.mjs';
import { migrateGrain } from './grain-migrate.mjs';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const TOK = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
const COUNTS = { run: 0, fire: 0, error: 0, dispatcher: 0 };
const RESULTS = { changed: 0, unchanged: 0, failed: 0 };

/** @param {string} kind @param {Record<string, any>} f @param {number} v */
const line = (kind, f, v) => JSON.stringify({ v, kind, key: KIND_TABLE[/** @type {keyof typeof KIND_TABLE} */ (kind)].key(f), at: '2026-11-23T00:00:00.000Z', ...f });

/** @param {string} session @param {Record<string, any>} f */
const sessionCost = (session, f) => ({ kind: 'session-cost', platform: 'opencode', session, agent: null, model: 'm', project: 'p', directory: '/p', cost: 1, tokens: TOK, unmatched: 0, ...f });

/** @param {string} week @param {string} platform @param {number} fire @param {string} [day] */
const guard = (week, platform, fire, day) => ({ kind: 'guard', week, ...(day && { day }), platform, project: 'p', guard: 'g', kinds: { ...COUNTS, fire }, results: RESULTS, effects: { block: fire, inject: 0 } });

/** @param {Array<Record<string, any>>} stored */
function bankWith(stored) {
  const bank = tmp(), file = join(bank, HISTORY_REL);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, stored.map(r => line(r.kind, r, r.kind === 'guard' ? 2 : 1)).join('\n') + '\n');
  return bank;
}

/** @param {Record<string, Array<Record<string, any>> | Error>} byKind @param {string[]} [called] */
const collectorsOf = (byKind, called = []) => Object.entries(byKind).map(([name, rows]) => ({
  name,
  load: async () => ({ default: { kind: name, collect: async () => { called.push(name); if (rows instanceof Error) throw rows; return rows; } } }),
}));

const STORED = [
  sessionCost('same', { week: '2026-W46', cost: 5, project: 'kept-project' }),
  sessionCost('resumed', { week: '2026-W46', cost: 2 }),
  guard('2026-W46', 'claude-code', 9),
  guard('2026-W47', 'claude-code', 3),
  guard('2026-W48', 'opencode', 4),
  { kind: 'context-size', week: '2026-W46', scope: 'global', rules: 1, works: 1, index: 1, lines: 1, skills: 1, session: 1, warn: 0 },
];

const FRESH = {
  'session-cost': [
    sessionCost('same', { week: '2026-W46', day: '2026-11-10', cost: 7, project: '' }),
    sessionCost('resumed', { week: '2026-W47', day: '2026-11-18', cost: 3 }),
  ],
  guard: [guard('2026-W47', 'claude-code', 1, '2026-11-16'), guard('2026-W47', 'claude-code', 2, '2026-11-17')],
};

test('a week row becomes day rows: one row raw holds in the same week keeps its stored values and takes the raw day, a resumed one takes the raw row, a count splits into its days', async () => {
  const bank = bankWith(STORED);
  const res = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf(FRESH) });
  assert.deepEqual(res.replaced, { 'session-cost': { weeks: 1, removed: 2, added: 2 }, guard: { weeks: 1, removed: 1, added: 2 } });
  const rows = readHistory(bank);
  const sc = rows.filter(r => r.kind === 'session-cost');
  assert.deepEqual(sc.map(r => [r.session, r.week, r.day, r.cost, r.project, r.v]).sort(), [['resumed', '2026-W47', '2026-11-18', 3, 'p', 2], ['same', '2026-W46', '2026-11-10', 5, 'kept-project', 2]]);
  const g = rows.filter(r => r.kind === 'guard' && r.week === '2026-W47');
  assert.deepEqual(g.map(r => [r.day, r.effects.block]).sort(), [['2026-11-16', 1], ['2026-11-17', 2]]);
});

test('a week raw no longer holds in full stays as week rows and is reported; a week before the cutover is not touched', async () => {
  const bank = bankWith(STORED);
  const res = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf(FRESH) });
  assert.deepEqual(res.kept, [{ kind: 'guard', week: '2026-W48', rows: 1, why: 'raw lacks 1 of its rows' }]);
  const weekRows = readHistory(bank).filter(r => r.kind === 'guard' && r.day === undefined).map(r => r.week).sort();
  assert.deepEqual(weekRows, ['2026-W46', '2026-W48']);
});

test('rows of other kinds stay byte for byte, and a second run changes nothing and reads no raw', async () => {
  const bank = bankWith(STORED), file = join(bank, HISTORY_REL);
  const other = readFileSync(file, 'utf8').split('\n').filter(l => l.includes('"context-size"'));
  await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf(FRESH) });
  assert.deepEqual(readFileSync(file, 'utf8').split('\n').filter(l => l.includes('"context-size"')), other);
  const after = readFileSync(file, 'utf8'), called = /** @type {string[]} */ ([]);
  const again = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf(FRESH, called) });
  assert.deepEqual(again.replaced, {});
  assert.deepEqual(called, ['guard'], 'session-cost has no week row left; guard W48 was kept, so guard is read again');
  assert.equal(readFileSync(file, 'utf8'), after);
});

test('a collector that throws is reported and leaves its rows alone while the other kinds migrate', async () => {
  const bank = bankWith(STORED), file = join(bank, HISTORY_REL);
  const res = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf({ ...FRESH, 'session-cost': new Error('raw gone') }) });
  assert.deepEqual(res.failed, ['grain session-cost: raw gone']);
  assert.deepEqual(Object.keys(res.replaced), ['guard']);
  assert.equal(readFileSync(file, 'utf8').split('\n').filter(l => l.includes('"session-cost"') && !l.includes('"day"')).length, 2);
});

test('history with no week row to migrate reads no raw', async () => {
  const bank = bankWith([guard('2026-W46', 'claude-code', 9)]), called = /** @type {string[]} */ ([]);
  const res = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf(FRESH, called) });
  assert.deepEqual([res.replaced, res.kept, called], [{}, [], []]);
});

test('a resumed session whose raw row lands in a week that stays as week rows keeps its own week too, so no week holds two shapes', async () => {
  const stored = [
    sessionCost('stay', { week: '2026-W47', cost: 1 }),
    sessionCost('lost', { week: '2026-W47', cost: 1 }),
    sessionCost('resumed', { week: '2026-W46', cost: 2 }),
  ];
  const bank = bankWith(stored);
  const raw = [
    sessionCost('stay', { week: '2026-W47', day: '2026-11-18', cost: 1 }),
    sessionCost('resumed', { week: '2026-W47', day: '2026-11-19', cost: 3 }),
  ];
  const res = await migrateGrain({ bank, now: NOW, history: readHistory(bank), collectors: collectorsOf({ 'session-cost': raw }) });
  assert.deepEqual(res.replaced, {});
  assert.deepEqual(res.kept.map(k => [k.week, k.why]).sort(), [['2026-W46', 'a resumed session would land in 2026-W47, which stays as week rows'], ['2026-W47', 'raw lacks 1 of its rows']]);
  assert.ok(readHistory(bank).every(r => r.day === undefined));
});
