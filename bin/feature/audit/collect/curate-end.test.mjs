import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';
import collector from './curate-end.mjs';

test('curate-end collect(): reads raw .cache/curate/runs.jsonl lines, skips malformed entries, and emits schema-valid rows', () => {
  const bank = tmp();
  const dir = curateDir(bank);
  mkdirSync(dir, { recursive: true });

  const t1 = Date.parse('2026-11-10T10:05:00Z');
  const t2 = Date.parse('2026-11-11T09:00:00Z');
  const t3 = Date.parse('2026-11-12T08:01:00Z');

  writeFileSync(join(dir, 'runs.jsonl'), [
    JSON.stringify({ run: '20261110-100000-p', project: 'p', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0.42, costUnknown: 1, durationMs: 12000, manual: false, at: t1 }),
    JSON.stringify({ run: '20261110-100000-p', project: 'p', state: 'ready', costUsd: 0.65, durationMs: 18000, manual: true, at: t2 }),
    JSON.stringify({ run: '20261112-080000-q', state: 'failed', at: t3 }),
    '',
    '{torn json line',
    JSON.stringify({ state: 'failed', at: t1 }),
    JSON.stringify({ run: '20261112-090000-q', at: t1 }),
    JSON.stringify({ run: '20261112-090000-q', state: 'failed', at: 'not-a-number' }),
  ].join('\n') + '\n');

  const rows = collector.collect({ bank });
  assert.deepEqual(rows, [
    { kind: 'curate-end', week: '2026-W46', day: '2026-11-11', run: '20261110-100000-p', endedAt: t1, project: 'p', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0.42, costUnknown: 1, durationMs: 12000, manual: false },
    { kind: 'curate-end', week: '2026-W46', day: '2026-11-11', run: '20261110-100000-p', endedAt: t2, project: 'p', state: 'ready', costUsd: 0.65, durationMs: 18000, manual: true },
    { kind: 'curate-end', week: '2026-W46', day: '2026-11-12', run: '20261112-080000-q', endedAt: t3, state: 'failed' },
  ]);

  for (const row of rows) {
    /** @type {Record<string, unknown>} */
    const fields = { ...row };
    delete fields.kind; delete fields.week;
    assert.deepEqual(checkRow('curate-end', fields), []);
  }

  appendRows(bank, rows, new Date(t3));
  assert.deepEqual(readHistory(bank).map(r => r.key), [
    `20261110-100000-p|${t1}`,
    `20261110-100000-p|${t2}`,
    `20261112-080000-q|${t3}`,
  ]);
  assert.deepEqual(collector.collect({ bank: tmp() }), []);
});
