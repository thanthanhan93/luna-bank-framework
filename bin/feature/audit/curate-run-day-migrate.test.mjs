import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { HISTORY_REL, readHistory } from '../../entity/audit-history.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { migrateCurateRunDays } from './curate-run-day-migrate.mjs';

const SNAPSHOT_AT = '2026-11-27T10:00:00.000Z';
const ENDED = ['20261110-100000-p', Date.UTC(2026, 10, 10, 11)], LATER = ['20261111-100000-p', Date.UTC(2026, 10, 18, 11)], NO_END = '20261112-100000-p';

/** @param {string} run @param {string} state */
const stored = (run, state) => ({ v: 1, kind: 'curate-run', key: `${run}|${state}`, week: '2026-W48', at: SNAPSHOT_AT, run, project: 'p', state, step: null, class: null, costUsd: null, costUnknown: null, roleCosts: null, durationMs: 5, manual: null, drafts: null, newNotes: null, updates: null, applied: null, declined: null, vetoed: null, appliedByKind: null, committed: false, files: [] });

function backfilledBank() {
  const bank = tmp();
  mkdirSync(join(bank, 'audit'), { recursive: true });
  mkdirSync(curateDir(bank), { recursive: true });
  const other = { v: 1, kind: 'curate-units', key: ENDED[0], week: '2026-W48', at: SNAPSHOT_AT, run: ENDED[0] };
  writeFileSync(join(bank, HISTORY_REL), [stored(ENDED[0].toString(), 'ready'), stored(LATER[0].toString(), 'ready'), stored(NO_END, 'unknown'), other, 'not json'].map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(curateDir(bank), 'runs.jsonl'), [ENDED, LATER].map(([run, at]) => JSON.stringify({ run, state: 'ready', durationMs: 5, at })).join('\n') + '\n');
  return bank;
}

test('a backfill filed under one snapshot day gets each run its own end day and the week of that day; a run the ledger lacks keeps its start day', () => {
  const bank = backfilledBank();
  assert.equal(migrateCurateRunDays(bank), 3);
  const byRun = Object.fromEntries(readHistory(bank, { check: true }).filter(r => r.kind === 'curate-run').map(r => [r.run, r]));
  assert.deepEqual([byRun[ENDED[0]].day, byRun[ENDED[0]].week], ['2026-11-10', '2026-W46']);
  assert.deepEqual([byRun[LATER[0]].day, byRun[LATER[0]].week], ['2026-11-18', '2026-W47']);
  assert.deepEqual([byRun[NO_END].day, byRun[NO_END].week], ['2026-11-12', '2026-W46']);
  assert.equal(byRun[ENDED[0]].at, SNAPSHOT_AT);
  assert.equal(byRun[ENDED[0]].v, 1);
});

test('the migration leaves other kinds alone, keeps torn lines, and a rerun changes nothing', () => {
  const bank = backfilledBank();
  migrateCurateRunDays(bank);
  const after = readFileSync(join(bank, HISTORY_REL), 'utf8');
  assert.ok(after.includes('\nnot json\n'));
  assert.equal(readHistory(bank).find(r => r.kind === 'curate-units')?.week, '2026-W48');
  assert.equal(migrateCurateRunDays(bank), 0);
  assert.equal(readFileSync(join(bank, HISTORY_REL), 'utf8'), after);
});

test('a run resumed on a later day takes its earlier curate-run and curate-end rows to the day of its newest end', () => {
  const bank = tmp(), run = '20261110-100000-p';
  mkdirSync(join(bank, 'audit'), { recursive: true });
  mkdirSync(curateDir(bank), { recursive: true });
  const first = Date.UTC(2026, 10, 10, 11), resumed = Date.UTC(2026, 10, 12, 11);
  const end = { v: 1, kind: 'curate-end', key: `${run}|${first}`, week: '2026-W46', day: '2026-11-10', at: SNAPSHOT_AT, run, state: 'failed', endedAt: first };
  writeFileSync(join(bank, HISTORY_REL), [{ ...stored(run, 'failed'), day: '2026-11-10', week: '2026-W46' }, end].map(r => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(curateDir(bank), 'runs.jsonl'), [first, resumed].map(at => JSON.stringify({ run, state: 'ready', durationMs: 5, at })).join('\n') + '\n');
  assert.equal(migrateCurateRunDays(bank), 2);
  assert.deepEqual(readHistory(bank).map(r => r.day), ['2026-11-12', '2026-11-12']);
  assert.equal(migrateCurateRunDays(bank), 0);
});

test('a stored row whose run left the ledger keeps its day', () => {
  const bank = tmp(), run = '20261110-100000-p';
  mkdirSync(join(bank, 'audit'), { recursive: true });
  writeFileSync(join(bank, HISTORY_REL), JSON.stringify({ ...stored(run, 'ready'), day: '2026-11-14', week: '2026-W46' }) + '\n');
  assert.equal(migrateCurateRunDays(bank), 0);
  assert.equal(readHistory(bank)[0].day, '2026-11-14');
});

test('a stored curate-role row filed under its write day moves to the day its run ended and stays a valid v1 row', () => {
  const bank = tmp(), run = '20261110-100000-p';
  mkdirSync(join(bank, 'audit'), { recursive: true });
  mkdirSync(curateDir(bank), { recursive: true });
  const role = { v: 1, kind: 'curate-role', key: `${run}|writer|1`, week: '2026-W48', at: SNAPSHOT_AT, run, role: 'writer', attempt: 1, ok: true };
  writeFileSync(join(bank, HISTORY_REL), JSON.stringify(role) + '\n');
  writeFileSync(join(curateDir(bank), 'runs.jsonl'), JSON.stringify({ run, state: 'ready', durationMs: 5, at: Date.UTC(2026, 10, 11, 1) }) + '\n');
  assert.equal(migrateCurateRunDays(bank), 1);
  const [r] = readHistory(bank, { check: true }).filter(x => x.kind === 'curate-role');
  assert.deepEqual([r.day, r.week, r.v], ['2026-11-11', '2026-W46', 1]);
  assert.equal(migrateCurateRunDays(bank), 0);
});
