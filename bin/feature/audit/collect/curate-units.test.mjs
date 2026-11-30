import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { curateDir } from '../../../entity/cache.mjs';
import collector from './curate-units.mjs';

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

test('one row per run dir with units.json: budget, unit count and batch count', () => {
  const b = tmp(), run = '20261020-101010-p';
  put(b, run, 'units.json', { project: 'p', run, budget: 40000, batches: [[0, 1], [2]], units: [{ log: 'a.md' }, { log: 'b.md' }], noise: ['n.md'] });
  const rows = collector.collect({ bank: b, now: NOW });
  assert.deepEqual(rows, [{ kind: 'curate-units', week: '2026-W43', run, project: 'p', budget: 40000, units: 2, batches: 2 }]);
});

test('a dir without units.json and a units.json without counts give the row with nulls', () => {
  const b = tmp();
  put(b, '20261020-101010-p', 'status.json', { project: 'p' });
  put(b, '20261021-000000-p', 'units.json', { project: 'q' });
  assert.deepEqual(collector.collect({ bank: b, now: NOW }).map(r => [r.run, r.budget, r.units, r.batches]), [['20261021-000000-p', null, null, null]]);
});
