import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { tmp } from '../testkit.mjs';
import { runFiles } from './run.mjs';
import { appendFinding, readFindings, countFindings, CLASSES } from './findings.mjs';

test('readFindings and countFindings handle missing run dir and missing findings file', () => {
  const dir = tmp();
  try {
    assert.deepEqual(readFindings(dir), []);
    assert.equal(countFindings(dir), null);

    mkdirSync(dirname(runFiles(dir).manifest), { recursive: true });
    assert.deepEqual(countFindings(dir), { bySeverity: {}, byClass: {} });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('appendFinding writes jsonl entries read and counted by readFindings and countFindings', () => {
  const dir = tmp();
  try {
    appendFinding(dir, {
      step: 'draft',
      role: 'writer',
      attempt: 1,
      severity: 'warn',
      class: 'format',
      message: 'bad header',
      target: 'rules/g/a.md',
      src: 's1',
    });
    appendFinding(dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'apply', severity: 'error', message: 'failed write' })));

    const rows = readFindings(dir);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].step, 'draft');
    assert.equal(rows[0].role, 'writer');
    assert.equal(rows[0].attempt, 1);
    assert.equal(rows[0].class, 'format');
    assert.equal(rows[0].target, 'rules/g/a.md');
    assert.equal(rows[0].src, 's1');
    assert.equal('role' in rows[1], false);
    assert.equal('class' in rows[1], false);

    assert.deepEqual(countFindings(dir), {
      bySeverity: { warn: 1, error: 1 },
      byClass: { format: 1 },
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('readFindings is silent on ENOENT and logs non-ENOENT read errors', t => {
  const dir = tmp();
  /** @type {string[]} */
  const errs = [];
  t.mock.method(console, 'error', (/** @type {string} */ m) => errs.push(m));
  try {
    assert.deepEqual(readFindings(dir), []);
    assert.equal(errs.length, 0);

    mkdirSync(runFiles(dir).findings, { recursive: true });
    assert.deepEqual(readFindings(dir), []);
    assert.equal(errs.length, 1);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('CLASSES: format, omission, item', () => {
  assert.deepEqual(CLASSES, { format: 'format', omission: 'omission', item: 'item' });
});
