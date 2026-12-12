import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { today } from '../../../infra/time.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { isoWeek, dayOf } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import collector from './guard-sessions.mjs';

const DAY = 864e5;
const NOW = new Date(`${today()}T12:00:00`).getTime();
const PAST_DATE = new Date(NOW - 10 * DAY);
const OLDER_DATE = new Date(NOW - 17 * DAY);
const PAST_WEEK = isoWeek(PAST_DATE), PAST_UTC_DAY = dayOf(PAST_DATE.getTime()), OLDER_UTC_DAY = dayOf(OLDER_DATE.getTime());
const OLDER_WEEK = isoWeek(OLDER_DATE);
const PAST_ISO = PAST_DATE.toISOString();
const OLDER_ISO = OLDER_DATE.toISOString();
const NOW_ISO = new Date(NOW).toISOString();

/**
 * @param {string} bank
 * @param {string} project
 * @param {string} stem
 * @param {Array<string | Record<string, unknown>>} lines
 */
function putSignalFile(bank, project, stem, lines) {
  const dir = join(bank, '.cache', 'guards', project);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${stem}.jsonl`), lines.map(l => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
}

test('guard-sessions collect(): counts distinct raw signal files per day of an ended week and platform, skipping current week and invalid records', () => {
  const bank = tmp();
  const pastDay = today(PAST_DATE);
  const olderDay = today(OLDER_DATE);
  const curDay = today(new Date(NOW));

  putSignalFile(bank, 'alpha', `${pastDay}-abcdef12`, [
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'run', cli: 'claude' },
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'fire', effect: 'block', cli: 'claude' },
    { ts: PAST_ISO, guard: 'gd2', version: '1', kind: 'dispatcher', detail: 'ok' },
  ]);
  putSignalFile(bank, 'beta', `${pastDay}-99887766`, [
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'run', cli: 'claude' },
  ]);
  putSignalFile(bank, 'alpha', `${pastDay}-nosid`, [
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'run', cli: 'claude' },
  ]);
  putSignalFile(bank, 'beta', `${pastDay}-nosid`, [
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'run', cli: 'claude' },
  ]);
  putSignalFile(bank, 'alpha', `${pastDay}-ses_1234`, [
    { ts: PAST_ISO, guard: 'gd1', version: '1', kind: 'fire', effect: 'inject', cli: 'opencode' },
  ]);
  putSignalFile(bank, 'alpha', `${olderDay}-deadbeef`, [
    { ts: 'not-a-timestamp', guard: 'gd1', version: '1', kind: 'run' },
    { ts: OLDER_ISO, guard: 'gd1', version: '1', kind: 'run', cli: 'claude' },
  ]);
  putSignalFile(bank, 'alpha', `${curDay}-cur12345`, [
    { ts: NOW_ISO, guard: 'gd1', version: '1', kind: 'fire', effect: 'block' },
  ]);

  const rows = collector.collect({ bank, now: NOW }).sort((a, b) => `${a.week}|${a.platform}`.localeCompare(`${b.week}|${b.platform}`));
  assert.deepEqual(rows, [
    { kind: 'guard-sessions', week: OLDER_WEEK, day: OLDER_UTC_DAY, platform: 'claude-code', sessions: 1 },
    { kind: 'guard-sessions', week: PAST_WEEK, day: PAST_UTC_DAY, platform: 'claude-code', sessions: 4 },
    { kind: 'guard-sessions', week: PAST_WEEK, day: PAST_UTC_DAY, platform: 'opencode', sessions: 1 },
  ]);

  for (const row of rows) {
    /** @type {Record<string, unknown>} */
    const fields = { ...row };
    delete fields.kind; delete fields.week;
    assert.deepEqual(checkRow('guard-sessions', fields), []);
  }

  appendRows(bank, rows, new Date(NOW));
  assert.deepEqual(readHistory(bank).map(r => r.key).sort(), [
    `${OLDER_WEEK}|${OLDER_UTC_DAY}|claude-code`,
    `${PAST_WEEK}|${PAST_UTC_DAY}|claude-code`,
    `${PAST_WEEK}|${PAST_UTC_DAY}|opencode`,
  ]);
  assert.deepEqual(collector.collect({ bank: tmp(), now: NOW }), []);
});
