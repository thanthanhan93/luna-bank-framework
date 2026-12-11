import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { readHistory } from '../../../entity/audit-history.mjs';
import { writeTestResult } from '../../../entity/test-result.mjs';
import { snapshot } from '../audit-snapshot.mjs';
import { report } from '../report.mjs';
import { renderCatalogTopic } from '../../ui/core/audit-catalog.mjs';
import { createShellState } from '../../ui/core/dashboard-shell.mjs';
import collector from './test-run-week.mjs';

test('test-run-week: aggregates ended weeks, skips current week, and detects flakyHeads only on same clean head', () => {
  const bank = tmp('col-trw-');
  const now = Date.parse('2026-11-18T12:00:00.000Z');

  writeTestResult({
    ts: '2026-11-10T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head1',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'a.test.mjs': { pass: 0, fail: 1 }, 'b.test.mjs': { pass: 1, fail: 0 } },
    failed: [{ file: 'a.test.mjs', name: 'testA' }],
  }, { bank, now: new Date('2026-11-10T10:00:00.000Z'), pid: 1 });

  writeTestResult({
    ts: '2026-11-10T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head1',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: { 'a.test.mjs': { pass: 1, fail: 0 }, 'b.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-10T11:00:00.000Z'), pid: 2 });

  writeTestResult({
    ts: '2026-11-11T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head2',
    dirty: true,
    mode: 'changed',
    exit: 1,
    files: { 'c.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'c.test.mjs', name: 'testC' }],
  }, { bank, now: new Date('2026-11-11T10:00:00.000Z'), pid: 3 });

  writeTestResult({
    ts: '2026-11-11T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head2',
    dirty: false,
    mode: 'changed',
    exit: 0,
    files: { 'c.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-11T11:00:00.000Z'), pid: 4 });

  writeTestResult({
    ts: '2026-11-12T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head3',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'd.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'd.test.mjs', name: 'testD' }],
  }, { bank, now: new Date('2026-11-12T10:00:00.000Z'), pid: 5 });

  writeTestResult({
    ts: '2026-11-12T11:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head4',
    dirty: false,
    mode: 'full',
    exit: 0,
    files: { 'd.test.mjs': { pass: 1, fail: 0 } },
    failed: [],
  }, { bank, now: new Date('2026-11-12T11:00:00.000Z'), pid: 6 });

  writeTestResult({
    ts: '2026-11-17T10:00:00.000Z',
    project: 'p1',
    branch: 'main',
    head: 'head5',
    dirty: false,
    mode: 'full',
    exit: 1,
    files: { 'e.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'e.test.mjs', name: 'testE' }],
  }, { bank, now: new Date('2026-11-17T10:00:00.000Z'), pid: 7 });

  const rows = collector.collect({ bank, now });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'test-run-week');
  assert.equal(rows[0].week, '2026-W46');
  assert.equal(rows[0].project, 'p1');
  assert.equal(rows[0].runs, 6);
  assert.equal(rows[0].failedRuns, 3);
  assert.deepEqual(rows[0].tests, [
    { file: 'a.test.mjs', name: 'testA', fails: 1, passes: 1, flakyHeads: 1 },
    { file: 'c.test.mjs', name: 'testC', fails: 1, passes: 1, flakyHeads: 0 },
    { file: 'd.test.mjs', name: 'testD', fails: 1, passes: 1, flakyHeads: 0 },
  ]);
});

test('test-run-week e2e: ended-week test results flow from snapshot to failing-tests-per-week measure and panel without needs-collector', async () => {
  const bank = tmp('col-trw-e2e-');
  const fakeBin = tmp('fakebin-');
  writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\nexit 1\n');
  chmodSync(join(fakeBin, 'gh'), 0o755);

  const prevEnv = {
    PATH: process.env.PATH,
    CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
    SA_ROUTER_DB: process.env.SA_ROUTER_DB,
    BANK_OPENCODE_DB: process.env.BANK_OPENCODE_DB,
    BANK_AGY_DIR: process.env.BANK_AGY_DIR,
  };
  process.env.PATH = `${fakeBin}:${prevEnv.PATH ?? ''}`;
  process.env.CLAUDE_CONFIG_DIR = tmp('claude-');
  process.env.SA_ROUTER_DB = join(tmp('sa-'), 'absent.sqlite');
  process.env.BANK_OPENCODE_DB = join(tmp('oc-'), 'absent.db');
  process.env.BANK_AGY_DIR = tmp('agy-');

  try {
    const written = writeTestResult({
      ts: '2026-12-03T10:00:00.000Z',
      project: 'luna-bank-framework',
      branch: 'main',
      head: 'abc123',
      dirty: false,
      mode: 'full',
      exit: 1,
      files: { 'bin/foo.test.mjs': { pass: 0, fail: 1 } },
      failed: [{ file: 'bin/foo.test.mjs', name: 'failing test 1' }],
    }, { bank, now: new Date('2026-12-03T10:00:00.000Z'), pid: 1 });
    assert.equal(written, true);

    const now = Date.parse('2026-12-11T12:00:00.000Z');
    const snap = await snapshot(bank, now);
    assert.equal(snap.counts?.['test-run-week'], 1);

    const histRows = readHistory(bank).filter((r) => r.kind === 'test-run-week');
    assert.equal(histRows.length, 1);
    assert.equal(histRows[0].week, '2026-W49');

    const rep = await report({ bank, now, id: 'failing-tests-per-week', all: true });
    assert.deepEqual(
      rep.results?.map((r) => ({ id: r.id, period: r.period, value: r.value, n: r.n, unit: r.unit })),
      [
        { id: 'failing-tests-per-week', period: '2026-W49', value: 1, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.top.bin/foo.test.mjs::failing test 1', period: '2026-W49', value: 1, n: 1, unit: 'fails' },
      ],
    );

    const state = createShellState();
    state.lens = 'audit';
    state.topic = 'reliability';
    state.per = 'week';
    /** @type {Array<{ id: string, draw?: (w: number) => string }>} */
    const drawQueue = [];
    const rendered = renderCatalogTopic('reliability', /** @type {any[]} */ (rep.results), state, drawQueue);
    const panelSection = rendered.html.split('id="p-a-failtest"')[0].split('<section').at(-1) ?? '';
    const panelBody = rendered.html.split('id="p-a-failtest"')[1]?.split('</section>')[0] ?? '';
    assert.doesNotMatch(panelSection, /ghosted/);
    assert.doesNotMatch(panelBody, /needs collector/);
    const panelSpec = drawQueue.find((d) => d.id === 'a-failtest');
    assert.equal(typeof panelSpec?.draw, 'function');
    assert.match(panelSpec?.draw?.(640) ?? '', /<svg /);
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
