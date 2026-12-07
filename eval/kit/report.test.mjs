import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatReportTable, summarizeCases, writeReport } from './report.mjs';

test('summarizeCases computes old k/N, new k/N, cost sum, and flaky flag', () => {
  const summary = summarizeCases([
    { id: 'c1', variant: 'old', pass: true, cost: 0.01 },
    { id: 'c1', variant: 'old', pass: false, cost: 0.01 },
    { id: 'c1', variant: 'new', pass: true, cost: 0.02 },
    { id: 'c1', variant: 'new', pass: true, cost: 0.02 },
    { id: 'c2', variant: 'new', pass: true, cost: 0.03 },
    { id: 'c2', variant: 'new', pass: true, cost: 0.03 },
  ]);

  assert.equal(summary.cases.length, 2);
  assert.deepEqual(summary.cases[0], {
    id: 'c1', oldPass: 1, oldTotal: 2, newPass: 2, newTotal: 2, noControl: false, cost: 0.06, skipped: 0, flaky: true,
  });
  assert.deepEqual(summary.cases[1], {
    id: 'c2', oldPass: 0, oldTotal: 0, newPass: 2, newTotal: 2, noControl: false, cost: 0.06, skipped: 0, flaky: false,
  });
  assert.equal(Math.round(summary.totalCost * 100) / 100, 0.12);

  const table = formatReportTable(summary);
  assert.match(table, /c1 \| 1\/2 \| 2\/2 \| \$0\.0600 \| yes/);
  assert.match(table, /c2 \| - \| 2\/2 \| \$0\.0600 \| no/);
});

test('summarizeCases does not increment oldTotal on noControl and formatReportTable renders no control', () => {
  const summary = summarizeCases([
    { id: 'q1', variant: 'old', pass: false, noControl: true, cost: 0 },
    { id: 'q1', variant: 'new', pass: true, cost: 0.01 },
  ]);
  assert.equal(summary.cases[0].oldTotal, 0);
  assert.equal(summary.cases[0].oldPass, 0);
  assert.equal(summary.cases[0].noControl, true);
  const table = formatReportTable(summary);
  assert.match(table, /q1 \| no control \| 1\/1 \| \$0\.0100 \| no/);
});

test('summarizeCases and formatReportTable handle unknown cost without summing zeros', () => {
  const summary = summarizeCases([
    { id: 'c1', variant: 'new', pass: true, cost: null, costUnknown: true },
  ]);
  assert.equal(summary.cases[0].cost, null);
  assert.equal(summary.totalCost, null);
  const table = formatReportTable(summary);
  assert.match(table, /c1 \| - \| 1\/1 \| unknown \| no/);
  assert.match(table, /total_cost: unknown/);
});

test('writeReport writes report.json under <base>/<method>/<run>/', () => {
  const base = mkdtempSync(join(tmpdir(), 'eval-report-test-'));
  try {
    const outPath = writeReport('probe', 'run-1', { ok: true }, base);
    assert.equal(existsSync(outPath), true);
    assert.deepEqual(JSON.parse(readFileSync(outPath, 'utf8')), { ok: true });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
