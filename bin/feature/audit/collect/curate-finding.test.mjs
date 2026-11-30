import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import collector from './curate-finding.mjs';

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

test('one row per findings.jsonl line by severity, step and class; seq follows raw line order', () => {
  const b = tmp(), run = '20261020-101010-p';
  /** @param {Record<string, unknown>} o */
  const line = o => JSON.stringify({ at: 1, step: 'verify', message: 'm', ...o });
  put(b, run, 'findings.jsonl', [line({ severity: 'error', class: 'omission' }), line({ severity: 'dropped' }), 'not json', line({ severity: 'retry', role: 'writer', attempt: 2 })].join('\n') + '\n');
  const rows = collector.collect({ bank: b, now: NOW });
  assert.deepEqual(rows.map(r => [r.seq, r.severity, r.step, r.class]), [[0, 'error', 'verify', 'omission'], [1, 'dropped', 'verify', null], [3, 'retry', 'verify', null]]);
  assert.deepEqual([rows[2].role, rows[2].attempt], ['writer', 2]);
});

test('runs without findings.jsonl write nothing', () => {
  const b = tmp();
  put(b, '20261020-101010-p', 'status.json', { project: 'p' });
  assert.deepEqual(collector.collect({ bank: b, now: NOW }), []);
});
