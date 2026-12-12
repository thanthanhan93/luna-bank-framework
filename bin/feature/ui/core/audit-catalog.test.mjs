import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DROPPED_MEASURES, KEPT_MEASURE_IDS, MEASURES } from '../../audit/measures.mjs';
import { runMeasure } from '../../audit/measure-run.mjs';
import acceptedPerRun from '../../audit/measure/curate-accepted-items-per-run.mjs';
import { combineKindOf } from '../../../entity/audit-combine.mjs';
import { AUDIT_KPIS, AUDIT_PANELS, REPORT_CARD_MEASURES, buildKpiItem, extractMeasureSeries, renderCatalogTopic } from './audit-catalog.mjs';
import { groupSeriesBySuffix } from './audit-shaping.mjs';
import { setAuditMeasuresData, resetAuditMeasuresData } from './audit-cache.mjs';
import { createShellState, getScreen } from './dashboard-shell.mjs';
import { CHANGE_ROWS } from '../views/audit-overview.mjs';
import { withKinds } from './testkit.mjs';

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
    'curate-retry-cost-by-role',
    'curate-funnel',
    'curate-accepted-by-scope',
  ]);
  assert.equal(KEPT_MEASURE_IDS.length, 68);
  for (const id of KEPT_MEASURE_IDS) {
    assert.ok(covered.has(id), `kept measure missing from catalog: ${id}`);
  }

  for (const file of walkMjs(UI_DIR)) {
    const src = readFileSync(file, 'utf8');
    for (const dropped of DROPPED_MEASURES.keys()) {
      assert.ok(!src.includes(dropped), `dropped measure ${dropped} found in ${file}`);
    }
  }
});

test('renderCatalogTopic renders tasks KPI strip, panels, dashed missing panels, and stored weekly tag', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'tasks';
  state.per = 'week';

  const results = withKinds([
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W47', value: 4, n: 4, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-W48', value: 6, n: 6, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W47', value: 5, n: 5, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.dispatch', period: '2026-W48', value: 7, n: 7, unit: 'items' },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: null, n: 0, missing: ['transcript'] },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W48', value: null, n: 0, missing: ['transcript'] },
    { id: 'hq-no-rework-share-proxy', period: 'days-14-44', value: 0.75, n: 4, unit: 'share' },
  ]);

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

  const dailyResults = withKinds([
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-12-08', value: 2, n: 2, unit: 'items' },
    { id: 'backlog-throughput-and-merge-time.merge', period: '2026-12-09', value: 3, n: 3, unit: 'items' },
  ]);
  const nativeDayOut = renderCatalogTopic('tasks', dailyResults, state, []);
  assert.ok(!nativeDayOut.html.includes('stored weekly'), 'daily rows suppress stored weekly badge');
});

test('report card: measures that emit only suffixed rows extract a series', () => {
  const suffixed = {
    'reviewer-findings-by-kind': ['bug', 'cli.claude.bug'],
    'session-start-chars': ['claude'],
    'knowledge-read-count': ['knowledge'],
    'bank-search-zero-hit-share': ['claude'],
    'curate-accept-share': ['rule'],
    'knowledge-notes-created-per-week': ['global'],
  };
  for (const [measureId, suffixes] of Object.entries(suffixed)) {
    const def = REPORT_CARD_MEASURES.find((m) => m.measureId === measureId);
    assert.ok(def, measureId);
    const results = withKinds(suffixes.map((s) => ({ id: `${measureId}.${s}`, period: '2026-W48', value: 2, n: 1, unit: 'n', missing: [] })));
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
  const results = withKinds([
    { id: 'cost-by-project.proj-a', period: '2026-W47', value: 10, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-b', period: '2026-W47', value: 5, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-c', period: '2026-W47', value: 3, n: 1, unit: 'usd' },
    { id: 'cost-by-project.proj-d', period: '2026-W47', value: 1, n: 1, unit: 'usd' },
  ]);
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

test('role-invariants precision.* rows do not double-count violations KPIs, report card, or violations panel', () => {
  const results = withKinds([
    { id: 'role-invariants.checked.lead.claude', period: '2026-W48', value: 23, n: 23, unit: 'sessions', missing: [] },
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations', missing: [] },
    { id: 'role-invariants.dispatcher.D6', period: '2026-W48', value: 2, n: 2, unit: 'violations', missing: [] },
    { id: 'role-invariants.precision.L1', period: '2026-W48', value: 1, n: 20, unit: 'share', missing: [] },
    { id: 'role-invariants.precision.D6', period: '2026-W48', value: 16 / 21, n: 21, unit: 'share', missing: [] },
  ]);

  const kpiDef = AUDIT_KPIS.rules.find((k) => k.measureId === 'role-invariants');
  assert.ok(kpiDef);
  const kpiSeries = extractMeasureSeries(results, kpiDef, 'week');
  assert.equal(kpiSeries.values.at(-1), 5);

  const rcDef = REPORT_CARD_MEASURES.find((m) => m.measureId === 'role-invariants');
  assert.ok(rcDef);
  const rcSeries = extractMeasureSeries(results, rcDef, 'week');
  assert.equal(rcSeries.values.at(-1), undefined, 'rows without covers.reportCard stay out of the report card');

  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'rules';
  state.per = 'week';
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const out = renderCatalogTopic('rules', results, state, drawQueue);
  assert.ok(!out.html.includes('needs sample'));
  const precSpec = drawQueue.find((d) => d.id === 'a-prec');
  assert.ok(precSpec && typeof precSpec.draw === 'function');
  const precSvg = precSpec.draw(400);
  assert.ok(precSvg.includes('<path') || precSvg.includes('<circle'));
  const violSpec = drawQueue.find((d) => d.id === 'a-viol');
  assert.ok(violSpec && typeof violSpec.draw === 'function');
  const violSvg = violSpec.draw(400);
  assert.ok(!violSvg.includes('precision'));
});

test('workers panels and KPIs carry no stale gap markers and filter idle-time-and-cache-rewrite-by-role by metric suffix', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'workers';
  state.per = 'week';

  const emptyOut = renderCatalogTopic('workers', [], state, []);
  assert.ok(!emptyOut.html.includes('needs G7'));
  assert.ok(!emptyOut.html.includes('needs collector'));

  const results = withKinds([
    { id: 'compactions-by-role.lead', period: '2026-W48', value: 0.25, n: 8, unit: 'compactions/session', missing: ['agy'] },
    { id: 'idle-time-and-cache-rewrite-by-role.lead.idle-minutes', period: '2026-W48', value: 15, n: 4, unit: 'minutes', missing: ['opencode', 'agy'] },
    { id: 'idle-time-and-cache-rewrite-by-role.lead.rewrite-tokens', period: '2026-W48', value: 25_000_000, n: 4, unit: 'tokens', missing: ['opencode', 'agy'] },
    { id: 'idle-time-and-cache-rewrite-by-role.lead.rewrite-usd', period: '2026-W48', value: 42.5, n: 4, unit: 'usd', missing: ['opencode', 'agy'] },
  ]);
  /** @type {import('./charts.mjs').PanelSpec[]} */
  const drawQueue = [];
  const out = renderCatalogTopic('workers', results, state, drawQueue);
  assert.ok(!out.html.includes('needs G7'));
  assert.ok(!out.html.includes('needs collector'));
  assert.ok(out.html.includes('$43'), 'Cache re-write cost KPI uses rewrite-usd rows only');
  assert.ok(!out.html.includes('25000.0k'));

  const idleTrend = drawQueue.find((d) => d.id === 'a-idletrend');
  assert.ok(idleTrend && typeof idleTrend.draw === 'function');
  const idleSvg = idleTrend.draw(420);
  assert.ok(idleSvg.includes('15m'));
  assert.ok(!idleSvg.includes('25000000'));
  assert.ok(!idleSvg.includes('kh'));

  const idleUsd = drawQueue.find((d) => d.id === 'a-idleusd');
  assert.ok(idleUsd && typeof idleUsd.draw === 'function');
  const usdSvg = idleUsd.draw(420);
  assert.ok(usdSvg.includes('$43'));
  assert.ok(!usdSvg.includes('25000.0k'));
  assert.ok(!usdSvg.includes('$25M'));
});

test('zero-row kept measures draw dashed panels and KPI tiles tagged with their owning collector item; measures with rows do not', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'reliability';
  state.per = 'week';
  const collectors = { 'p-a-failtest': 'LBF-199', 'p-a-flaky': 'LBF-199', 'p-a-procshare': 'LBF-239' };

  const empty = renderCatalogTopic('reliability', [], state, []);
  for (const [panelId, item] of Object.entries(collectors)) {
    const section = empty.html.split(`id="${panelId}"`)[0].split('<section').at(-1) ?? '';
    assert.match(section, /ghosted/, `${panelId} dashed`);
    const body = empty.html.split(`id="${panelId}"`)[1].split('</section>')[0];
    assert.match(body, new RegExp(`needs collector ${item}`), `${panelId} tagged ${item}`);
  }
  assert.equal((empty.html.match(/class="kpi gk"/g) || []).length >= 2, true);
  for (const item of Object.values(collectors)) assert.match(empty.html.split('class="pn kpis')[1].split('</section>')[0], new RegExp(`needs collector ${item}`));

  const toolSection = empty.html.split('id="p-a-tool"')[0].split('<section').at(-1) ?? '';
  assert.doesNotMatch(toolSection, /ghosted/, 'p-a-tool is not dashed');
  const toolBody = empty.html.split('id="p-a-tool"')[1].split('</section>')[0];
  assert.doesNotMatch(toolBody, /needs collector|LBF-197|Collector needed/);
  assert.match(toolBody, /No recorded periods yet\./);
  const kpiStripHtml = empty.html.split('class="pn kpis')[1].split('</section>')[0];
  assert.doesNotMatch(kpiStripHtml, /LBF-197/);

  try {
    setAuditMeasuresData({ results: [], prs: [] });
    const overviewState = { ...createShellState(), lens: /** @type {const} */ ('audit'), topic: 'overview', per: /** @type {const} */ ('week') };
    const overviewOut = getScreen('audit', 'overview')?.({ state: overviewState, drawQueue: [] });
    assert.ok(overviewOut);
    assert.match(overviewOut.html, /Tool errors per session: not enough ended periods/);
    assert.doesNotMatch(overviewOut.html, /LBF-197/);
  } finally {
    resetAuditMeasuresData();
  }

  const withRows = renderCatalogTopic('reliability', withKinds([
    { id: 'tool-errors-per-session', period: '2026-W48', value: 0.4, n: 10 },
    { id: 'failing-tests-per-week', period: '2026-W48', value: 2, n: 6, unit: 'tests' },
    { id: 'failing-tests-per-week.kind.process', period: '2026-W48', value: 1, n: 6, unit: 'tests' },
    { id: 'failing-tests-per-week.kind.folder', period: '2026-W48', value: 0, n: 6, unit: 'tests' },
    { id: 'failing-tests-per-week.kind.unit', period: '2026-W48', value: 1, n: 6, unit: 'tests' },
    { id: 'failing-tests-per-week.kind.removed', period: '2026-W48', value: 0, n: 6, unit: 'tests' },
    { id: 'flaky-tests-per-week', period: '2026-W48', value: 1, n: 6, unit: 'tests' },
    { id: 'flaky-tests-per-week.kind.process', period: '2026-W48', value: 1, n: 6, unit: 'tests' },
    { id: 'flaky-tests-per-week.kind.folder', period: '2026-W48', value: 0, n: 6, unit: 'tests' },
    { id: 'flaky-tests-per-week.kind.unit', period: '2026-W48', value: 0, n: 6, unit: 'tests' },
    { id: 'flaky-tests-per-week.kind.removed', period: '2026-W48', value: 0, n: 6, unit: 'tests' },
    { id: 'real-process-share-of-failing-tests', period: '2026-W48', value: 50, n: 6, unit: 'pct' },
  ]), state, []);
  assert.doesNotMatch(withRows.html, /needs collector LBF-(199|239)/);
  assert.doesNotMatch(withRows.html.split('id="p-a-tool"')[0].split('<section').at(-1) ?? '', /ghosted/);
});

/** @param {string} id @param {string} period @param {Record<string, unknown>} f */
const wk = (id, period, f) => ({ id, period, unit: 'x', missing: [], ...f });
const kpi = (/** @type {string} */ topic, /** @type {string} */ id) => /** @type {any[]} */ (/** @type {any} */ (AUDIT_KPIS)[topic]).find((k) => k.measureId === id);
const OPTS = { nowWeek: '2026-W50', nowMonth: '2026-12' };

/** @param {import('../../../entity/audit-combine.mjs').CombineKind} combine @param {Array<Record<string, any>>} rows */
const asKind = (combine, rows) => rows.map((r) => ({ ...r, combine }));

test('rows that declare median give a month KPI that is the median of all raw durations, not the n-weighted mean of weekly medians', () => {
  const id = 'orchestrate-handoff-to-merge-hours-median';
  const results = asKind('median', [
    wk(id, '2026-W45', { value: 2, n: 3, samples: [1, 2, 3] }),
    wk(id, '2026-W46', { value: 10, n: 1, samples: [10] }),
  ]);
  const s = extractMeasureSeries(results, kpi('tasks', id), 'month');
  assert.deepEqual(s.periods, ['2026-11']);
  assert.equal(s.values[0], 2.5);
});

test('rows that declare ratio give a month KPI that is sum(cost) / sum(kept), including cost of weeks with no kept item', () => {
  const id = 'curate-usd-per-kept-item';
  const results = asKind('ratio', [
    wk(id, '2026-W45', { value: 1, n: 5, num: 1, den: 1 }),
    wk(id, '2026-W46', { value: 3, n: 1, num: 9, den: 3 }),
    wk(id, '2026-W47', { value: null, n: 2, num: 2, den: 0 }),
  ]);
  const s = extractMeasureSeries(results, kpi('curate', id), 'month');
  assert.equal(s.values[0], 12 / 4);
});

test('KPI month of session-start-chars is the latest weekly value, not the largest', () => {
  const id = 'session-start-chars';
  const results = withKinds([
    wk(`${id}.repo`, '2026-W45', { value: 300, n: 1 }),
    wk(`${id}.repo`, '2026-W46', { value: 200, n: 1 }),
    wk(`${id}.global`, '2026-W46', { value: 50, n: 1 }),
  ]);
  const s = extractMeasureSeries(results, kpi('bank', id), 'month');
  assert.equal(s.values[0], 200);
});

test('KPI cache-hit share weights platforms and weeks by tokens, not by session count', () => {
  const id = 'session-cache-hit-share';
  const results = withKinds([
    wk(`${id}.claude-code`, '2026-W45', { value: 0.9, n: 1, num: 900, den: 1000 }),
    wk(`${id}.opencode`, '2026-W45', { value: 0.5, n: 9, num: 5, den: 10 }),
    wk(`${id}.claude-code`, '2026-W46', { value: 0.8, n: 1, num: 800, den: 1000 }),
  ]);
  const week = extractMeasureSeries(results, kpi('cost', id), 'week');
  assert.ok(Math.abs(/** @type {number} */ (week.values[0]) - 905 / 1010) < 1e-12);
  const month = extractMeasureSeries(results, kpi('cost', id), 'month');
  assert.ok(Math.abs(/** @type {number} */ (month.values[0]) - 1705 / 2010) < 1e-12);
});

test('cache-hit panel per CLI weights weeks by tokens within the month', () => {
  const id = 'session-cache-hit-share';
  const results = withKinds([
    wk(`${id}.claude-code`, '2026-W45', { value: 0.5, n: 9, num: 5, den: 10 }),
    wk(`${id}.claude-code`, '2026-W46', { value: 0.9, n: 1, num: 900, den: 1000 }),
  ]);
  const grouped = groupSeriesBySuffix(results, id, (s) => (s === 'claude-code' ? 'claude' : null), { per: 'month', ...OPTS });
  assert.ok(Math.abs(/** @type {number} */ (grouped.groups.get('claude')?.[0]) - 905 / 1010) < 1e-12);
});

test('workers panels that fold several suffix rows of a recompute measure into one group render without throwing', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'workers';
  const results = withKinds([
    { id: 'compactions-by-role.dumb-agent', period: '2026-W48', value: 0.5, n: 4, unit: 'compactions/session', missing: [] },
    { id: 'compactions-by-role.generic', period: '2026-W48', value: 1, n: 2, unit: 'compactions/session', missing: [] },
    { id: 'sessions-per-cli-role-week.opencode.main', period: '2026-W48', value: 3, n: 3, unit: 'sessions', missing: [] },
    { id: 'sessions-per-cli-role-week.opencode.sub', period: '2026-W48', value: 2, n: 2, unit: 'sessions', missing: [] },
    { id: 'idle-time-and-cache-rewrite-by-role.critic.idle-minutes', period: '2026-W48', value: 5, n: 1, unit: 'minutes', missing: [] },
    { id: 'idle-time-and-cache-rewrite-by-role.generic.idle-minutes', period: '2026-W48', value: 7, n: 1, unit: 'minutes', missing: [] },
    { id: 'idle-time-and-cache-rewrite-by-role.critic.rewrite-usd', period: '2026-W48', value: 1, n: 1, unit: 'usd', missing: [] },
    { id: 'idle-time-and-cache-rewrite-by-role.generic.rewrite-usd', period: '2026-W48', value: 2, n: 1, unit: 'usd', missing: [] },
  ]);
  for (const per of /** @type {const} */ (['day', 'week', 'month'])) {
    state.per = per;
    assert.doesNotThrow(() => renderCatalogTopic('workers', results, state, []), `per=${per}`);
  }
});

test('reliability test panels stack failing and flaky tests by kind, one table column per kind adding up to the total, and a real-process share KPI and line panel', () => {
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'reliability';
  state.per = 'week';
  const kinds = (/** @type {string} */ id, /** @type {number[]} */ [process, folder, unit, removed]) =>
    Object.entries({ process, folder, unit, removed }).map(([k, value]) => ({ id: `${id}.kind.${k}`, period: '2026-W48', value, n: 6, unit: 'tests' }));
  const out = renderCatalogTopic('reliability', withKinds([
    { id: 'failing-tests-per-week', period: '2026-W48', value: 7, n: 6, unit: 'tests' },
    ...kinds('failing-tests-per-week', [3, 2, 1, 1]),
    { id: 'flaky-tests-per-week', period: '2026-W48', value: 2, n: 6, unit: 'tests' },
    ...kinds('flaky-tests-per-week', [2, 0, 0, 0]),
    { id: 'real-process-share-of-failing-tests', period: '2026-W48', value: 0.429, n: 6, unit: 'pct' },
  ]), state, []);
  const table = (/** @type {string} */ id) => out.html.split(`id="p-${id}"`)[1].split('</section>')[0].split('<div class="tbl">')[1];
  const failing = table('a-failtest');
  for (const label of ['Real process', 'Fake folder', 'Unit', 'File removed']) assert.match(failing, new RegExp(`<th>${label}</th>`));
  const cells = [...failing.split('<tbody>')[1].matchAll(/<td>([^<]*)<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(cells.slice(1).map(Number), [3, 2, 1, 1], 'one column per kind');
  assert.equal(cells.slice(1).reduce((a, c) => a + Number(c), 0), 7, 'kinds add up to the total');
  assert.match(table('a-flaky'), /<th>Real process<\/th>/);
  assert.match(table('a-procshare'), /43%/);
  assert.match(out.html, /<span class="kl">Real-process share<\/span><span class="kv">43%<\/span>/);
});

test('rows that declare max give a month Orphan processes KPI that is the largest weekly value, not the sum', () => {
  const id = 'orphan-processes-per-run';
  const results = asKind('max', [
    wk(id, '2026-W45', { value: 2, n: 3 }),
    wk(id, '2026-W46', { value: 5, n: 4 }),
  ]);
  const s = extractMeasureSeries(results, kpi('reliability', id), 'month');
  assert.equal(s.values[0], 5);
});

test('report card counts only role-invariants rows whose precision gate passed', () => {
  const results = withKinds([
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations', missing: [], covers: { reportCard: true } },
    { id: 'role-invariants.dispatcher.D6', period: '2026-W48', value: 2, n: 2, unit: 'violations', missing: [], covers: { reportCard: false } },
    { id: 'role-invariants.precision.L1', period: '2026-W48', value: 1, n: 20, unit: 'share', missing: [] },
  ]);
  const rcDef = REPORT_CARD_MEASURES.find((m) => m.measureId === 'role-invariants');
  assert.ok(rcDef);
  assert.equal(extractMeasureSeries(results, rcDef, 'week').values.at(-1), 3);
  const kpiDef = AUDIT_KPIS.rules.find((k) => k.measureId === 'role-invariants');
  assert.ok(kpiDef);
  assert.equal(extractMeasureSeries(results, kpiDef, 'week').values.at(-1), 5, 'the audit Rules KPI keeps every violation');
});

test('overview "Did my last changes help?" violations row counts only reliable invariants, like the report card', () => {
  const results = withKinds([
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations', missing: [], covers: { reportCard: true } },
    { id: 'role-invariants.dispatcher.D6', period: '2026-W48', value: 2, n: 2, unit: 'violations', missing: [], covers: { reportCard: false } },
  ]);
  const row = CHANGE_ROWS.find(([, measureId]) => measureId === 'role-invariants');
  assert.ok(row);
  const [, measureId, aggMode] = row;
  assert.equal(extractMeasureSeries(results, { measureId, aggMode }, 'week').values.at(-1), 3);
});

test('overview Violations tile and the changes-row show the same reliable-only value', () => {
  const results = withKinds([
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations', missing: [], covers: { reportCard: true } },
    { id: 'role-invariants.dispatcher.D6', period: '2026-W48', value: 2, n: 2, unit: 'violations', missing: [], covers: { reportCard: false } },
  ]);
  const tile = AUDIT_KPIS.overview.find((k) => k.measureId === 'role-invariants');
  const row = CHANGE_ROWS.find(([, measureId]) => measureId === 'role-invariants');
  assert.ok(tile && row);
  const tileVal = extractMeasureSeries(results, tile, 'week').values.at(-1);
  const rowVal = extractMeasureSeries(results, { measureId: row[1], aggMode: row[2] }, 'week').values.at(-1);
  assert.equal(tileVal, 3);
  assert.equal(tileVal, rowVal);
});

/** @param {string} id */
const loadMeasure = async (id) => {
  const entry = MEASURES.find((m) => m.name === id);
  assert.ok(entry, `no measure ${id}`);
  return (await entry.load()).default;
};

test('catalog entries declare merge only on a measure whose combine kind is recompute', async () => {
  const entries = [...Object.values(AUDIT_KPIS).flat(), ...REPORT_CARD_MEASURES, ...AUDIT_PANELS];
  const withMerge = entries.filter((d) => d.merge);
  assert.ok(withMerge.length > 0);
  for (const d of withMerge) {
    const m = await loadMeasure(d.measureId);
    assert.equal(combineKindOf(m.combine, 'suffix' in d ? d.suffix ?? '' : ''), 'recompute', `${'id' in d ? d.id : d.label} declares merge ${d.merge} on ${d.measureId}`);
  }
});

test('Accepted per run KPI is the median of items accepted per run over all kinds, not a sum of medians and p90s', () => {
  const measure = /** @type {import('../../audit/measure-run.mjs').Measure} */ (/** @type {unknown} */ (acceptedPerRun));
  const results = runMeasure(measure, acceptedPerRun.cases[0].rows, { now: 0 });
  const def = AUDIT_KPIS.curate.find((k) => k.measureId === 'curate-accepted-items-per-run');
  assert.ok(def);
  assert.equal(buildKpiItem(results, def, 'week').v, '3');
});
