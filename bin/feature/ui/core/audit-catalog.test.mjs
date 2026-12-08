import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DROPPED_MEASURES, KEPT_MEASURE_IDS } from '../../audit/measures.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, REPORT_CARD_MEASURES, extractMeasureSeries, renderCatalogTopic } from './audit-catalog.mjs';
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

test('contract: every kept measure id is in AUDIT_PANELS, AUDIT_KPIS, or audit-rules; no dropped id in ui/', () => {
  const covered = new Set([
    ...AUDIT_PANELS.map((p) => p.measureId),
    ...Object.values(AUDIT_KPIS).flat().map((k) => k.measureId),
    'reviewer-findings-by-kind',
    'hook-latency-by-event',
  ]);
  assert.equal(KEPT_MEASURE_IDS.length, 58);
  for (const id of KEPT_MEASURE_IDS) {
    assert.ok(covered.has(id), `kept measure missing from catalog: ${id}`);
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

test('report card: measures that emit only suffixed rows extract a series', () => {
  const suffixed = {
    'reviewer-findings-by-kind': ['bug', 'cli.claude.bug'],
    'session-start-chars': ['claude'],
    'knowledge-read-count': ['knowledge'],
    'bank-search-zero-hit-share': ['claude'],
    'curate-accept-share': ['rule'],
  };
  for (const [measureId, suffixes] of Object.entries(suffixed)) {
    const def = REPORT_CARD_MEASURES.find((m) => m.measureId === measureId);
    assert.ok(def, measureId);
    const results = suffixes.map((s) => ({ id: `${measureId}.${s}`, period: '2026-W48', value: 2, n: 1, unit: 'n', missing: [] }));
    const series = extractMeasureSeries(results, def, 'week');
    assert.ok(series.values.some((v) => v != null), `${measureId} has a value`);
    if (measureId === 'reviewer-findings-by-kind') assert.equal(series.values.find((v) => v != null), 2, 'cli.* rows are not double counted');
  }
});

test('Cost by project swatches and bars use defined non-black CSS tokens from themes.css', () => {
  const themesCss = readFileSync(join(UI_DIR, 'styles', 'themes.css'), 'utf8');
  const definedTokens = new Map();
  for (const m of themesCss.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g)) {
    definedTokens.set(m[1], m[2].trim());
  }

  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'cost';
  state.per = 'week';
  const results = [
    { id: 'cost-by-project.proj-a', period: '2026-W47', value: 10, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-b', period: '2026-W47', value: 5, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-c', period: '2026-W47', value: 3, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-d', period: '2026-W47', value: 1, n: 1, unit: 'usd' },
  ];
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const out = renderCatalogTopic('cost', results, state, drawQueue);
  const spec = drawQueue.find((d) => d.id === 'a-proj');
  assert.ok(spec && typeof spec.draw === 'function', 'Cost by project draw spec exists');
  const svg = spec.draw(600);

  const swatchTokens = [...out.html.matchAll(/background:\s*var\((--[a-zA-Z0-9_-]+)\)/g)].map((m) => m[1]);
  const barTokens = [...svg.matchAll(/fill="var\((--[a-zA-Z0-9_-]+)\)"/g)].map((m) => m[1]);
  assert.ok(swatchTokens.length >= 4, 'legend has 4 project swatches');
  assert.ok(barTokens.length >= 4, 'chart has 4 bar fills');

  for (const tok of new Set([...swatchTokens, ...barTokens])) {
    const val = definedTokens.get(tok);
    assert.ok(val, `CSS token ${tok} must be defined in themes.css`);
    assert.ok(!/^(transparent|none|#000|#000000)$/i.test(val), `CSS token ${tok} must not be black/transparent (${val})`);
  }
});
