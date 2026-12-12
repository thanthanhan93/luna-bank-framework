import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  F, fmtU, ROLES, cliC, roleC, curateRoleC, layerC, modelC,
  EKINDS, GAPS, ekBadge, ekLegend,
  badge, kpiStrip, lineChart, barChart, segBars, hbars, xLabels, spark,
  panel, scrollBox, tableHTML, seriesTable,
} from './charts.mjs';

test('formatters and entity colour tokens return expected values', () => {
  assert.equal(F.usd(1250), '$1.3k');
  assert.equal(F.pct(0.656), '66%');
  assert.equal(F.n(1540), '1.5k');
  assert.equal(fmtU('m', 5.5), '6m');
  assert.equal(cliC('claude'), 'var(--c1)');
  assert.equal(roleC('lead'), 'var(--c4)');
  assert.equal(roleC('brainstormer'), 'var(--c-other)');
  assert.deepEqual(ROLES, ['lead', 'dispatcher', 'implementer', 'reviewer', 'curate', 'researcher']);
  assert.equal(roleC('curate'), 'var(--c8)');
  assert.equal(roleC('researcher'), 'var(--c9)');
  assert.equal(roleC('user'), 'var(--c10)');
  assert.deepEqual(ROLES.map(roleC), ['var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)', 'var(--c9)']);
  assert.equal(curateRoleC('extractor'), 'var(--cr1)');
  assert.equal(layerC('knowledge'), 'var(--ly1)');
  assert.equal(modelC('opus'), 'var(--m1)');
});

test('badge and kpiStrip include direction arrows, percent, good/bad mark, and gap tags', () => {
  const better = badge(10, 20, 'down', 'previous week');
  assert.match(better, /▼ 50% ✓/);
  assert.match(better, /bdg good/);

  const worse = badge(30, 20, 'down', 'previous week');
  assert.match(worse, /▲ 50% ✗/);
  assert.match(worse, /bdg bad/);

  const zero = badge(0, 0, 'up', 'previous week');
  assert.match(zero, /= 0%/);

  const flat = badge(20, 20, 'up', 'previous week');
  assert.match(flat, /→ flat/);

  assert.equal(badge(10, null, 'up', 'previous week'), '');

  const strip = kpiStrip([
    { l: 'PRs merged', cur: 122, prev: 138, good: 'down', f: F.n },
    { l: 'Spend', v: '–', gap: 'G1' },
  ], 'previous week');
  assert.match(strip, /kpi gk/);
  assert.match(strip, /needs G1/);
});

test('lineChart renders dots, hover hits, last-point label, p50-p95 band, and running dashed segment', () => {
  const svg = lineChart(420, {
    x: ['W47', 'W48', 'W49', 'W50'],
    run: [false, false, false, true],
    f: (v) => v.toFixed(1) + 's',
    series: [{ name: 'claude', c: 'var(--c1)', v: [3.9, 3.9, 5.1, 5.2], hi: [4.3, 4.6, 5.4, 5.6] }],
  });
  assert.match(svg, /<svg /);
  assert.match(svg, /class="dot"/);
  assert.match(svg, /class="hit"/);
  assert.match(svg, /<circle class="hit" cx="([^"]+)" cy="([^"]+)"[^>]*\/><circle class="dot" cx="\1" cy="\2"/);
  assert.match(svg, /p95/);
  assert.match(svg, /stroke-dasharray="3 3"/);
  assert.match(svg, /5\.1s/);
});

test('lineChart draws a diamond with a tip at each mark and keeps a shared yMax across charts', () => {
  const opts = { x: ['c1', 'c2', 'c3', 'c4'], f: F.tok, series: [{ name: 'Context', c: 'var(--c1)', v: [10000, 90000, 20000, 30000] }] };
  const marked = lineChart(420, { ...opts, marks: [{ i: 2, tip: 'Compaction before call 3' }, { i: 9, tip: 'out of range' }] });
  assert.equal(marked.match(/class="cmark"/g)?.length, 1, 'a mark past the last point is skipped');
  assert.match(marked, /data-tip="Compaction before call 3"/);
  assert.doesNotMatch(lineChart(420, opts), /cmark/);
  const small = { ...opts, series: [{ name: 'Context', c: 'var(--c1)', v: [1000, 2000, 3000, 4000] }] };
  const axis = (/** @type {string} */ svg) => [...svg.matchAll(/<text class="tick" x="[^"]+" y="[^"]+" text-anchor="end">([^<]+)</g)].map((m) => m[1]);
  assert.notDeepEqual(axis(lineChart(420, small)), axis(lineChart(420, opts)));
  assert.deepEqual(axis(lineChart(420, { ...small, yMax: 90000 })), axis(lineChart(420, opts)));
});

test('lineChart shrinks and un-outlines dots on a dense series so they do not hide the line', () => {
  const x = Array.from({ length: 100 }, (_, i) => `c${i}`);
  const svg = lineChart(420, { x, f: F.tok, series: [{ name: 'Context', c: 'var(--c1)', v: x.map((_, i) => 1000 + i) }] });
  assert.equal(svg.match(/class="dot"[^>]*r="1\.6"[^>]*stroke-width="0"/g)?.length, 99);
  assert.match(svg, /class="dot"[^>]*r="4\.5"[^>]*stroke-width="2"/);
});

test('barChart and segBars render columns, stacked segments, running hollow style, and hover tips', () => {
  const stacked = barChart(420, {
    x: ['W48', 'W49', 'W50'],
    run: [false, false, true],
    stacked: true,
    f: F.n,
    series: [
      { name: 'claude', c: 'var(--c1)', v: [10, 12, 3] },
      { name: 'opencode', c: 'var(--c2)', v: [5, 6, 1] },
    ],
  });
  assert.match(stacked, /<rect class="mk"/);
  assert.match(stacked, /stroke-dasharray="2 2"/);
  assert.match(stacked, /running, not final/);

  const seg = segBars(420, {
    x: ['W48', 'W49'],
    f: F.n,
    series: [{ name: 'block', c: 'var(--blk)', v: [2, 4] }],
  });
  assert.match(seg, /data-tip="block, W48: 2"/);
});

test('hbars, panel, scrollBox, tableHTML, and seriesTable render expected structure', () => {
  const hb = hbars([{ l: 'claude', v: 62, c: 'var(--c1)' }], { f: F.n });
  assert.match(hb, /claude/);

  /** @type {import('./charts.mjs').PanelSpec[]} */
  const queue = [];
  const p = panel({
    id: 'test-p',
    t: 'Test panel',
    help: 'verify panel rendering.',
    gap: 'G1',
    now: 'tasks',
    draw: () => '<svg></svg>',
    table: [['a', 'b'], ['1', '2']],
  }, queue, { lens: 'audit' });
  assert.equal(queue.length, 1);
  assert.match(p, /Helps you: verify panel rendering\./);
  assert.match(p, /data-tbl="test-p"/);
  assert.match(p, /href="#live\/tasks"/);
  assert.match(p, /needs G1/);

  const sb = scrollBox([['col', 'flex:1']], '<div class="row">r1</div>', 240);
  assert.match(sb, /class="scrollbox"/);
  assert.match(sb, /class="lh"/);
  assert.match(sb, /max-height:240px/);

  const tbl = tableHTML([['h1'], ['v1']]);
  assert.match(tbl, /<thead><tr><th>h1<\/th><\/tr><\/thead>/);

  const st = seriesTable(['W48'], [{ name: 's1', v: [42] }], F.n);
  assert.deepEqual(st, [['period', 's1'], ['W48', '42']]);
});

test('EKINDS marks orca, tool, and adapter gaps as null, assigns unique glyphs to every kind, and renders glyphs in ekBadge and ekLegend', () => {
  for (const [k, label] of [['orca', 'Orca error'], ['tool', 'Tool error'], ['adapter', 'Adapter error']]) {
    const entry = EKINDS.find(([ek]) => ek === k);
    assert.deepEqual(entry?.slice(0, 3), [k, label, null]);
  }
  assert.equal(Object.hasOwn(GAPS, 'G12'), false);
  const glyphs = EKINDS.map(([, , , g]) => g);
  assert.equal(glyphs.every((g) => typeof g === 'string' && g.length > 0), true);
  assert.equal(new Set(glyphs).size, EKINDS.length);
  const leg = ekLegend();
  for (const [k, label, , g] of EKINDS) {
    const b = ekBadge(k);
    assert.ok(b.includes(g), `ekBadge(${k}) includes glyph ${g}`);
    assert.ok(b.includes(label), `ekBadge(${k}) includes label ${label}`);
    assert.ok(leg.includes(g), `ekLegend includes glyph ${g}`);
  }
});

test('xLabels anchors an edge label inside the chart width instead of centring it past the edge', () => {
  const xs = ['2026-W39', '2026-W49'];
  const html = xLabels(xs, (i) => (i ? 300 : 0), 100, 300, 300);
  assert.match(html, /x="1"[^>]*text-anchor="start">2026-W39/);
  assert.match(html, /x="299"[^>]*text-anchor="end">2026-W49/);
});

test('spark scales with its container through a viewBox', () => {
  assert.match(spark([1, 2, 3], 'red', 150, 26), /viewBox="0 0 150 26"/);
});

test('formatters and charts scale large minutes and USD values cleanly', () => {
  assert.equal(F.m(0), '0m');
  assert.equal(F.m(90), '1.5h');
  assert.equal(F.m(34_180), '570h');
  assert.equal(F.m(25_000_000), '417kh');
  assert.equal(F.usd(1_500_000), '$1.5M');
  assert.equal(F.usd(25_000_000), '$25M');
  assert.equal(F.n(25_000_000), '25M');

  const minSvg = lineChart(420, {
    x: ['2026-W48'],
    f: F.m,
    series: [{ name: 'lead', c: 'var(--c4)', v: [34_180] }],
  });
  assert.doesNotMatch(minSvg, /50000m/);
  assert.match(minSvg, />833h</);

  const usdSvg = barChart(420, {
    x: ['2026-W48'],
    f: F.usd,
    series: [{ name: 'lead', c: 'var(--c4)', v: [25_000_000] }],
  });
  assert.doesNotMatch(usdSvg, /25000\.0k/);
  assert.match(usdSvg, />\$25M</);
});

test('every theme block with a series palette defines the four --tk test kind tokens', () => {
  const css = readFileSync(new URL('../styles/themes.css', import.meta.url), 'utf8');
  const blocks = css.split(/\n(?=\S[^\n]*\{\s*\n)/).filter((b) => b.includes('--c1:'));
  assert.ok(blocks.length >= 4, 'theme blocks with a palette');
  for (const b of blocks) for (const k of ['process', 'folder', 'unit', 'removed']) assert.match(b, new RegExp(`--tk-${k}: #[0-9a-f]{6}`), b.split('\n')[0]);
});
