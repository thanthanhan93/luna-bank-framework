import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DROPPED_MEASURES, KEPT_MEASURE_IDS } from '../../audit/measures.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, PENDING_TOPICS, renderCatalogTopic } from './audit-catalog.mjs';
import { createShellState } from './dashboard-shell.mjs';

const UI_DIR = join(fileURLToPath(new URL('..', import.meta.url)));

/** @param {string} dir @returns {string[]} */
function walkMjs(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walkMjs(p));
    else if (e.name.endsWith('.mjs') && !e.name.endsWith('.test.mjs')) out.push(p);
  }
  return out;
}

test('contract: every kept measure id is in AUDIT_PANELS, audit-rules, or PENDING_TOPICS; no dropped id in ui/', () => {
  const covered = new Set([
    ...AUDIT_PANELS.map((p) => p.measureId),
    ...Object.values(AUDIT_KPIS).flat().map((k) => k.measureId),
    'reviewer-findings-by-kind',
    ...PENDING_TOPICS,
  ]);
  for (const id of KEPT_MEASURE_IDS) {
    assert.ok(covered.has(id), `kept measure missing from catalog/PENDING_TOPICS: ${id}`);
  }
  assert.equal(new Set(PENDING_TOPICS).size, PENDING_TOPICS.length, 'duplicate id in PENDING_TOPICS');
  for (const id of PENDING_TOPICS) {
    assert.ok(!AUDIT_PANELS.some((p) => p.measureId === id), `pending id already in AUDIT_PANELS: ${id}`);
  }

  for (const file of walkMjs(UI_DIR)) {
    const src = readFileSync(file, 'utf8');
    for (const dropped of DROPPED_MEASURES) {
      assert.ok(!src.includes(dropped), `dropped measure ${dropped} found in ${file}`);
    }
  }
});

test('renderCatalogTopic renders tasks KPI strip, panels, dashed missing panels, and stored weekly tag', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'tasks';
  state.per = 'week';

  const results = [
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W47', value: 4, n: 4, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 6, n: 6, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W47', value: 5, n: 5, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W48', value: 7, n: 7, unit: 'items' },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: null, n: 0, missing: ['transcript'] },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W48', value: null, n: 0, missing: ['transcript'] },
    { id: 'hq-no-rework-share-proxy', period: 'days-14-44', value: 0.75, n: 4, unit: 'share' },
  ];

  /** @type {import('./charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const out = renderCatalogTopic('tasks', results, state, drawQueue);
  assert.ok(out.html.includes('p-a-merges'));
  assert.ok(out.html.includes('p-a-turns'));
  assert.ok(out.html.includes('ghosted'));
  assert.ok(out.html.includes('needs collector'));
  assert.ok(out.html.includes('75%'));
  assert.ok(drawQueue.some((d) => d.id === 'a-merges'));

  state.per = 'day';
  const dayOut = renderCatalogTopic('tasks', results, state, []);
  assert.ok(dayOut.html.includes('stored weekly'));
});
