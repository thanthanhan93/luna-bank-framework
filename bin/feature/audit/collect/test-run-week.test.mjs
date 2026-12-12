import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../../testkit.mjs';
import { readHistory } from '../../../entity/audit-history.mjs';
import { writeTestResult } from '../../../entity/test-result.mjs';
import { snapshot } from '../audit-snapshot.mjs';
import { report } from '../report.mjs';
import { renderCatalogTopic } from '../../ui/core/audit-catalog.mjs';
import { createShellState } from '../../ui/core/dashboard-shell.mjs';
import collector from './test-run-week.mjs';

test('test-run-week: one row per day of an ended week, skips the current week, and detects flakyHeads only on the same clean head within the day', () => {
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

  const repoRoot = tmp('col-trw-repo-');
  writeFileSync(join(repoRoot, 'a.test.mjs'), "spawn(process.execPath, ['x']);\n");
  writeFileSync(join(repoRoot, 'c.test.mjs'), "import { mkbank } from './testkit.mjs';\nconst b = mkbank();\n");
  writeFileSync(join(repoRoot, 'd.test.mjs'), "assert.equal(1, 1);\n");

  const rows = collector.collect({ bank, now, repoRoot }).sort((a, b) => (a.day < b.day ? -1 : 1));
  assert.deepEqual(rows.map(r => [r.kind, r.week, r.day, r.project, r.runs, r.failedRuns]), [
    ['test-run-week', '2026-W46', '2026-11-10', 'p1', 2, 1],
    ['test-run-week', '2026-W46', '2026-11-11', 'p1', 2, 1],
    ['test-run-week', '2026-W46', '2026-11-12', 'p1', 2, 1],
  ], 'one row per day of the ended week; 2026-11-17 is in the current week and is left out');
  assert.deepEqual(rows.map(r => r.tests), [
    [{ file: 'a.test.mjs', name: 'testA', kind: 'process', fails: 1, passes: 1, flakyHeads: 1 }],
    [{ file: 'c.test.mjs', name: 'testC', kind: 'folder', fails: 1, passes: 1, flakyHeads: 0 }],
    [{ file: 'd.test.mjs', name: 'testD', kind: 'unit', fails: 1, passes: 1, flakyHeads: 0 }],
  ]);
});

test('test-run-week: a failing test whose file no longer exists has kind removed, the others take the kind of their file', () => {
  const bank = tmp('col-trw-kind-');
  const repoRoot = tmp('col-trw-kind-repo-');
  mkdirSync(join(repoRoot, 'bin'));
  writeFileSync(join(repoRoot, 'bin', 'live.test.mjs'), 'assert.ok(true);\n');
  writeTestResult({
    ts: '2026-11-10T10:00:00.000Z', project: 'p1', branch: 'main', head: 'h', dirty: false, mode: 'full', exit: 1,
    files: { 'bin/live.test.mjs': { pass: 0, fail: 2 }, 'bin/gone.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'bin/live.test.mjs', name: 'one' }, { file: 'bin/live.test.mjs', name: 'two' }, { file: 'bin/gone.test.mjs', name: 'x' }],
  }, { bank, now: new Date('2026-11-10T10:00:00.000Z'), pid: 1 });
  const [row] = collector.collect({ bank, now: Date.parse('2026-11-18T12:00:00.000Z'), repoRoot });
  assert.deepEqual(row.tests.map(/** @param {{ file: string, name: string, kind: string }} t */ t => [t.file, t.name, t.kind]), [
    ['bin/gone.test.mjs', 'x', 'removed'],
    ['bin/live.test.mjs', 'one', 'unit'],
    ['bin/live.test.mjs', 'two', 'unit'],
  ]);
});

test('test-run-week: a head that fails on one day and passes on the next is flaky on neither day (a day row holds only what its own runs show)', () => {
  const bank = tmp('col-trw-heads-');
  const now = Date.parse('2026-11-18T12:00:00.000Z');
  const result = (/** @type {string} */ ts, /** @type {boolean} */ fail, /** @type {number} */ pid) => writeTestResult({
    ts, project: 'p1', branch: 'main', head: 'headX', dirty: false, mode: 'full', exit: fail ? 1 : 0,
    files: { 'a.test.mjs': { pass: fail ? 0 : 1, fail: fail ? 1 : 0 } }, failed: fail ? [{ file: 'a.test.mjs', name: 'testA' }] : [],
  }, { bank, now: new Date(ts), pid });
  result('2026-11-10T10:00:00.000Z', true, 1);
  result('2026-11-11T10:00:00.000Z', false, 2);
  const rows = collector.collect({ bank, now }).sort((a, b) => (a.day < b.day ? -1 : 1));
  assert.deepEqual(rows.map(r => [r.day, r.tests.map(/** @param {{ flakyHeads: number }} t */ t => t.flakyHeads)]), [['2026-11-10', [0]], ['2026-11-11', []]]);
});

test('test-run-week: orphansMax is the max of the day records that carry orphans, and absent when none does', () => {
  const bank = tmp('col-trw-orph-');
  const now = Date.parse('2026-11-18T12:00:00.000Z');
  const result = (/** @type {string} */ ts, /** @type {number} */ pid, /** @type {Record<string, unknown>} */ extra) => writeTestResult({
    ts, project: 'p1', branch: 'main', head: 'h', dirty: false, mode: 'full', exit: 0, files: {}, failed: [], ...extra,
  }, { bank, now: new Date(ts), pid });
  result('2026-11-10T10:00:00.000Z', 1, { orphans: 2 });
  result('2026-11-10T11:00:00.000Z', 2, { orphans: 5 });
  result('2026-11-10T12:00:00.000Z', 3, { orphans: 0 });
  result('2026-11-10T13:00:00.000Z', 4, {});
  result('2026-11-11T10:00:00.000Z', 5, {});
  const rows = collector.collect({ bank, now }).sort((a, b) => (a.day < b.day ? -1 : 1));
  assert.equal(rows[0].orphansMax, 5, 'max, not sum (7)');
  assert.equal(rows[0].runs, 4);
  assert.equal(Object.hasOwn(rows[1], 'orphansMax'), false, 'an unmeasured day stays a gap');
});

test('test-run-week e2e: orphans flow from snapshot to orphan-processes-per-run measure and panel', async () => {
  const bank = tmp('col-trw-orph-e2e-');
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
    for (const [pid, orphans] of [[1, 1], [2, 3]]) {
      const ts = `2026-12-03T1${pid}:00:00.000Z`;
      assert.equal(writeTestResult({
        ts, project: 'luna-bank-framework', branch: 'main', head: 'abc', dirty: false, mode: 'full', exit: 0, files: {}, failed: [], orphans,
      }, { bank, now: new Date(ts), pid }), true);
    }
    const now = Date.parse('2026-12-11T12:00:00.000Z');
    await snapshot(bank, now);
    const histRows = readHistory(bank).filter((r) => r.kind === 'test-run-week');
    assert.equal(histRows[0].orphansMax, 3);

    const rep = await report({ bank, now, id: 'orphan-processes-per-run', all: true });
    assert.deepEqual(
      rep.results?.map((r) => ({ id: r.id, period: r.period, value: r.value, n: r.n, unit: r.unit })),
      [{ id: 'orphan-processes-per-run', period: '2026-12-03', value: 3, n: 2, unit: 'processes' }],
    );

    const state = createShellState();
    state.lens = 'audit';
    state.topic = 'reliability';
    state.per = 'week';
    /** @type {import('../../ui/core/charts.mjs').PanelSpec[]} */
    const drawQueue = [];
    const rendered = renderCatalogTopic('reliability', /** @type {any[]} */ (rep.results), state, drawQueue);
    const body = rendered.html.split('id="p-a-orphans"')[1]?.split('</section>')[0] ?? '';
    assert.ok(body.length > 0, 'panel rendered');
    assert.doesNotMatch(body, /needs collector/);
    assert.match(drawQueue.find((d) => d.id === 'a-orphans')?.draw?.(640) ?? '', /<svg /);
    assert.match(rendered.html, /Orphan processes/);
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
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
    assert.equal(histRows[0].day, '2026-12-03');

    const rep = await report({ bank, now, id: 'failing-tests-per-week', all: true });
    assert.deepEqual(
      rep.results?.map((r) => ({ id: r.id, period: r.period, value: r.value, n: r.n, unit: r.unit })),
      [
        { id: 'failing-tests-per-week', period: '2026-12-03', value: 1, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.kind.process', period: '2026-12-03', value: 0, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.kind.folder', period: '2026-12-03', value: 0, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.kind.unit', period: '2026-12-03', value: 0, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.kind.removed', period: '2026-12-03', value: 1, n: 1, unit: 'tests' },
        { id: 'failing-tests-per-week.top.bin/foo.test.mjs::failing test 1', period: '2026-12-03', value: 1, n: 1, unit: 'fails' },
      ],
    );

    const state = createShellState();
    state.lens = 'audit';
    state.topic = 'reliability';
    state.per = 'week';
    /** @type {import('../../ui/core/charts.mjs').PanelSpec[]} */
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

test('test-run-week: a test file that cannot be read for a reason other than absence surfaces the error instead of kind removed', () => {
  const bank = tmp('col-trw-kind-err-');
  const repoRoot = tmp('col-trw-kind-err-repo-');
  mkdirSync(join(repoRoot, 'bin', 'dir.test.mjs'), { recursive: true });
  writeTestResult({
    ts: '2026-11-10T10:00:00.000Z', project: 'p1', branch: 'main', head: 'h', dirty: false, mode: 'full', exit: 1,
    files: { 'bin/dir.test.mjs': { pass: 0, fail: 1 } },
    failed: [{ file: 'bin/dir.test.mjs', name: 'x' }],
  }, { bank, now: new Date('2026-11-10T10:00:00.000Z'), pid: 1 });
  assert.throws(() => collector.collect({ bank, now: Date.parse('2026-11-18T12:00:00.000Z'), repoRoot }), { code: 'EISDIR' });
});
