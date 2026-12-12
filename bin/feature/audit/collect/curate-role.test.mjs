import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import collector from './curate-role.mjs';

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

test('one row per roles.jsonl line with role, attempt, model, effort, cost and duration', () => {
  const b = tmp(), run = '20261020-101010-p';
  put(b, run, 'roles.jsonl', [
    { role: 'extractor', attempt: 1, step: 'extract', model: 'haiku', effort: 'low', ok: true, costUsd: 0.05, durationMs: 16236, at: 1 },
    { role: 'writer', attempt: 2, model: 'sonnet', ok: false, costUsd: 0.5, durationMs: 1000, at: 2 },
    'not json',
  ].map(l => JSON.stringify(l)).join('\n') + '\n');
  const rows = collector.collect({ bank: b, now: NOW });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { kind: 'curate-role', week: '2026-W43', day: '2026-10-20', run, role: 'extractor', attempt: 1, step: 'extract', model: 'haiku', effort: 'low', ok: true, costUsd: 0.05, durationMs: 16236 });
  assert.deepEqual([rows[1].role, rows[1].attempt, rows[1].step, rows[1].ok], ['writer', 2, null, false]);
});

test('runs without roles.jsonl write nothing; a malformed attempt line is skipped', () => {
  const b = tmp();
  put(b, '20261020-101010-p', 'units.json', { project: 'p' });
  put(b, '20261021-000000-p', 'roles.jsonl', JSON.stringify({ attempt: null }));
  assert.deepEqual(collector.collect({ bank: b, now: NOW }), []);
});

test('each row is filed under the day its run ended, from the ledger, else the day the run id says it started', () => {
  const b = tmp(), ended = '20261020-230000-p', open = '20261021-000000-p';
  put(b, ended, 'roles.jsonl', JSON.stringify({ role: 'writer', attempt: 1, ok: true }) + '\n');
  put(b, open, 'roles.jsonl', JSON.stringify({ role: 'writer', attempt: 1, ok: true }) + '\n');
  writeFileSync(join(curateDir(b), 'runs.jsonl'), JSON.stringify({ run: ended, state: 'ready', durationMs: 1, at: Date.UTC(2026, 9, 22, 1) }) + '\n');
  const rows = Object.fromEntries(collector.collect({ bank: b, now: NOW }).map(r => [r.run, r]));
  assert.deepEqual([rows[ended].day, rows[ended].week], ['2026-10-22', '2026-W43']);
  assert.deepEqual([rows[open].day, rows[open].week], ['2026-10-21', '2026-W43']);
});
