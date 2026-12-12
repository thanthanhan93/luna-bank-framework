import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShellState, getScreen } from '../core/dashboard-shell.mjs';
import { setAuditMeasuresData, resetAuditMeasuresData } from '../core/audit-cache.mjs';
import { setAuditRulesData, resetAuditRulesData } from './audit-rules.mjs';
import './audit-workers.mjs';
import './audit-cost.mjs';
import './audit-reliability.mjs';
import './audit-bank.mjs';
import { setAuditCurateFunnelLayer } from './audit-curate.mjs';
import { withKinds } from '../core/testkit.mjs';
import { isoWeek, dayOf } from '../../../entity/period.mjs';

test('audit/workers, audit/cost, audit/rules, and audit/reliability screens render KPIs, charts, and gap tags', () => {
  const results = withKinds([
    { id: 'sessions-per-week.claude-code', period: '2026-W47', value: 10, n: 10 },
    { id: 'sessions-per-week.claude-code', period: '2026-W48', value: 14, n: 14 },
    { id: 'sessions-per-cli-role-week.claude-code.lead', period: '2026-W48', value: 6, n: 6 },
    { id: 'silent-exits-by-role.claude.lead', period: '2026-W48', value: 2, n: 6 },
    { id: 'unit-minutes-by-role.claude.lead.p50', period: '2026-W48', value: 12, n: 5 },
    { id: 'unit-minutes-by-role.claude.lead.p95', period: '2026-W48', value: 25, n: 5 },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W47', value: 20, n: 10, unit: 'usd' },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'cost-per-merged-pr', period: '2026-W48', value: 4.5, n: 4, unit: 'usd' },
    { id: 'useful-vs-waste-per-week.merged', period: '2026-W48', value: 12, n: 5, unit: 'usd' },
    { id: 'useful-vs-waste-per-week.abandoned', period: '2026-W48', value: 4, n: 2, unit: 'usd' },
    { id: 'useful-vs-waste-per-week.waste-share', period: '2026-W47', value: 0.25, n: 4, num: 1, den: 4, unit: 'share' },
    { id: 'useful-vs-waste-per-week.waste-share', period: '2026-W48', value: 0.25, n: 4, num: 4, den: 16, unit: 'share' },
    { id: 'cost-per-item.item.feat.demo-item', period: '2026-W48', value: 8, n: 2, unit: 'usd' },
    { id: 'cost-per-item.merged.demo-item', period: '2026-W48', value: 1, n: 1, unit: 'prs' },
    { id: 'cost-per-item.kind.feat.p50', period: '2026-W48', value: 3, n: 2, unit: 'usd' },
    { id: 'cost-per-item.kind.feat.p95', period: '2026-W48', value: 8, n: 2, unit: 'usd' },
    { id: 'cost-by-cli.claude-code', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'cost-by-model.claude/claude-opus-5-5', period: '2026-W48', value: 12, n: 8, unit: 'usd' },
    { id: 'cost-by-model.custom/my-model', period: '2026-W48', value: 6, n: 6, unit: 'usd' },
    { id: 'role-model-cost-week.claude-code.lead.opus', period: '2026-W48', value: 9, n: 4, unit: 'usd' },
    { id: 'cost-by-project.luna-bank-framework', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'session-cache-hit-share.claude-code', period: '2026-W48', value: 0.85, n: 14, unit: 'share' },
    { id: 'subagent-cost-share', period: '2026-W48', value: 0.4, n: 14, unit: 'share' },
    { id: 'orchestrate-usd-per-run.2026-W49', period: 'all', value: 1.85, n: 74, unit: 'usd' },
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations' },
    { id: 'role-invariants.precision.L1', period: '2026-W48', value: 1, n: 20, unit: 'share' },
    { id: 'guard-block-fires-per-session.tool-cap-block.claude-code', period: '2026-W48', value: 0.2, n: 10 },
    { id: 'guard-inject-fires-per-session.skill-nudge.claude-code', period: '2026-W48', value: 0.5, n: 10 },
    { id: 'tool-errors-per-session', period: '2026-W48', value: 0.4, n: 10 },
    { id: 'role-map-misses-per-week', period: '2026-W48', value: 5, n: 5 },
    { id: 'adapter-fix-commit-rate', period: '2026-W48', value: 0.1, n: 10 },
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
    { id: 'real-process-share-of-failing-tests', period: '2026-W48', value: 0.5, n: 6, unit: 'pct' },
  ]);

  try {
    setAuditMeasuresData({ results, prs: [] });
    const state = createShellState();
    state.lens = 'audit';
    state.per = 'week';

    state.topic = 'workers';
    const wOut = getScreen('audit', 'workers')?.({ state, drawQueue: [] });
    assert.ok(wOut);
    assert.match(wOut.html, /p-a-sess/);
    assert.match(wOut.html, /p-a-unit/);
    assert.doesNotMatch(wOut.html, /needs G7/);
    assert.doesNotMatch(wOut.html, /needs collector/);

    state.topic = 'cost';
    const cOut = getScreen('audit', 'cost')?.({ state, drawQueue: [] });
    assert.ok(cOut);
    assert.match(cOut.html, /p-a-cost/);
    assert.match(cOut.html, /p-a-bymodel/);
    assert.match(cOut.html, /First-run cost/);
    assert.match(cOut.html, /Waste share/);
    for (const id of ['a-waste', 'a-items', 'a-kind']) assert.match(cOut.html, new RegExp(`p-${id}`));
    assert.match(cOut.html, /\$1\.85/);
    assert.doesNotMatch(cOut.html, /data-cu="tok"/);

    setAuditRulesData({
      results: withKinds([{ id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 1, n: 2, unit: 'findings/item' }]),
    });
    state.topic = 'rules';
    const ruQueue = /** @type {any[]} */ ([]);
    const ruOut = getScreen('audit', 'rules')?.({ state, drawQueue: ruQueue });
    assert.ok(ruOut);
    assert.match(ruOut.html, /p-a-find/);
    assert.match(ruOut.html, /p-a-viol/);
    assert.match(ruOut.html, /p-a-prec/);
    assert.doesNotMatch(ruOut.html, /needs sample/);
    assert.ok(ruQueue.some((d) => d.id === 'a-prec' && typeof d.draw === 'function'));
    assert.match(ruOut.html, /p-a-guards/);

    state.topic = 'reliability';
    const reQueue = /** @type {any[]} */ ([]);
    const reOut = getScreen('audit', 'reliability')?.({ state, drawQueue: reQueue });
    assert.ok(reOut);
    assert.match(reOut.html, /p-a-tool/);
    assert.match(reOut.html, /p-a-lat/);
    assert.doesNotMatch(reOut.html, /needs G9/);
    assert.doesNotMatch(reOut.html, /needs G10/);
    assert.match(reOut.html, /p-a-failtest/);
    assert.match(reOut.html, /p-a-flaky/);
    assert.doesNotMatch(reOut.html, /Collector needed/);
    assert.ok(reQueue.some((d) => d.id === 'a-failtest' && typeof d.draw === 'function'));
    assert.ok(reQueue.some((d) => d.id === 'a-flaky' && typeof d.draw === 'function'));
  } finally {
    resetAuditMeasuresData();
    resetAuditRulesData();
  }
});

test('audit/rules Invariant precision shows needs sample tag when no precision rows exist', () => {
  try {
    setAuditMeasuresData({
      results: withKinds([{ id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations' }]),
      prs: [],
    });
    setAuditRulesData({
      results: withKinds([{ id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 1, n: 2, unit: 'findings/item' }]),
    });
    const state = createShellState();
    state.lens = 'audit';
    state.per = 'week';
    state.topic = 'rules';
    const ruOut = getScreen('audit', 'rules')?.({ state, drawQueue: [] });
    assert.ok(ruOut);
    assert.match(ruOut.html, /p-a-prec/);
    assert.match(ruOut.html, /needs sample/);
  } finally {
    resetAuditMeasuresData();
    resetAuditRulesData();
  }
});

test('audit/bank and audit/curate render all topic panels, restored curate-cache breakdowns, and empty dashed states', () => {
  const results = withKinds([
    { id: 'session-start-chars.repo', period: '2026-W48', value: 24500, n: 1 },
    { id: 'session-start-composition.repo.rules', period: '2026-W48', value: 6000 },
    { id: 'session-start-composition.repo.index', period: '2026-W48', value: 9000 },
    { id: 'session-start-composition.repo.skills', period: '2026-W48', value: 500 },
    { id: 'orchestrate-prompt-bytes', period: 'days-0-0', value: 27661, n: 11 },
    { id: 'rule-skill-stock.total.rule-tokens', period: '2026-W48', value: 13000 },
    { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-W48', value: 4000 },
    { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-W48', value: 8000 },
    { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-20', period: '2026-11', value: 380 },
    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11', value: 3 },
    { id: 'rule-skill-stock-flow.total.added', period: '2026-11', value: 1423, n: 9 },
    { id: 'rule-skill-stock-flow.total.removed', period: '2026-11', value: 210, n: 9 },
    { id: 'knowledge-read-count.claude-code', period: '2026-W48', value: 25, n: 100 },
    { id: 'bank-search-calls-per-session.claude-code', period: '2026-W48', value: 0.2, n: 100 },
    { id: 'bank-search-zero-hit-share.claude-code', period: '2026-W48', value: 0.06, n: 16 },
    { id: 'skill-miss-share', period: '2026-W48', value: 0.1, n: 10 },
    { id: 'skill-miss-share.never-loaded.global/foo-skill', period: 'all', value: 1 },
    { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 114, n: 182 },
    { id: 'knowledge-notes-created-per-week.global', period: '2026-W48', value: 4, n: 4 },
    { id: 'knowledge-notes-invalidated-per-week.global', period: '2026-W48', value: 1, n: 1 },
    { id: 'curate-success-share', period: '2026-W48', value: 0.85, n: 10 },
    { id: 'curate-failed-run-share', period: 'last-30', value: 0.667, n: 30 },
    { id: 'curate-failed-run-share.class.timeout', period: 'last-30', value: 0.2, n: 30 },
    { id: 'curate-failed-run-share.class.unknown', period: 'last-30', value: 14 / 30, n: 30 },
    { id: 'curate-dropped-items-per-run', period: 'last-30', value: 0.07, n: 30 },
    { id: 'curate-omissions-per-run', period: '2026-W48', value: 12, n: 10 },
    { id: 'curate-fix-prs-per-month.2026-11', period: 'days-0-0', value: 30, n: 100 },
    { id: 'curate-duration-and-manual-share.duration-median', period: '2026-W48', value: 300000, n: 10 },
    { id: 'curate-duration-and-manual-share.manual-share', period: '2026-W48', value: 0.4, n: 10 },
    { id: 'curate-usd-burned', period: '2026-W48', value: 1.5, n: 2, unit: 'usd' },
    { id: 'curate-role-cost-and-timeouts.avg-cost.extractor', period: '2026-W48', value: 0.21, n: 10 },
    { id: 'curate-role-cost-and-timeouts.fail-share.extractor', period: '2026-W48', value: 0.1, n: 10 },
    { id: 'curate-usd-per-kept-item', period: '2026-W48', value: 0.35, n: 10, unit: 'usd' },
    { id: 'curate-written-invalidated-share.2026-11', period: 'days-0-0', value: 0.46, n: 200 },
    { id: 'curate-accept-share.rule', period: '2026-W48', value: 0.2, n: 10 },
    { id: 'curate-accept-share.skill', period: '2026-W48', value: 0.5, n: 10 },
    { id: 'curate-accepted-items-per-run.median.note', period: 'all', value: 1, n: 88 },
    { id: 'curate-accepted-items-per-run.p90.note', period: 'all', value: 9, n: 88 },
    { id: 'curate-decline-reasons-by-layer.declined-share.note', period: '2026-W48', value: 0.48, n: 20 },
    { id: 'curate-decline-reasons-by-layer.reason.note.dup-note', period: '2026-W48', value: 6, n: 20 },
  ]);

  try {
    setAuditMeasuresData({ results, prs: [] });
    const state = createShellState();
    state.lens = 'audit';
    state.per = 'week';

    state.topic = 'bank';
    const bOut = getScreen('audit', 'bank')?.({ state, drawQueue: [] });
    assert.ok(bOut);
    assert.match(bOut.html, /Orchestrate prompt size/);
    assert.match(bOut.html, /p-a-ssc/);
    assert.match(bOut.html, /p-a-ssmax/);
    assert.match(bOut.html, /p-a-stock/);
    assert.match(bOut.html, /p-a-cleanup/);
    assert.match(bOut.html, /p-a-addrem/);
    assert.match(bOut.html, /p-a-never/);
    assert.match(bOut.html, /global\/foo-skill/);
    assert.match(bOut.html, /p-a-unread/);
    assert.match(bOut.html, /unitdots/);

    state.topic = 'curate';
    const cOut = getScreen('audit', 'curate')?.({ state, drawQueue: [] });
    assert.ok(cOut);
    assert.match(cOut.html, /USD per kept item/);
    assert.match(cOut.html, /USD lost on failed runs/);
    assert.match(cOut.html, /p-a-fail/);
    assert.match(cOut.html, /no class/);
    assert.match(cOut.html, /14 runs/);
    assert.match(cOut.html, /6 runs/);
    assert.match(cOut.html, /47%/);
    assert.match(cOut.html, /var\(--c-other\)/);
    assert.match(cOut.html, /p-a-dur/);
    assert.match(cOut.html, /p-a-retry/);
    assert.match(cOut.html, /p-a-funnel/);
    assert.match(cOut.html, /p-a-scope/);
    assert.match(cOut.html, /p-a-kept/);
    assert.match(cOut.html, /hatch/);
  } finally {
    resetAuditMeasuresData();
    resetAuditRulesData();
  }
});

test('audit/cost Context size per turn: dashed with its collector tag until rows exist, then the 3 costliest sessions of the latest period, one chart each with a diamond per compaction', () => {
  /** @param {string} platform @param {string} session @param {string} day @param {number | null} cost @param {number[]} samples @param {number[]} compactions */
  const res = (platform, session, day, cost, samples, compactions) => ({
    id: `context-per-turn.${platform}.${session}`, period: day, value: Math.max(...samples), n: samples.length, unit: 'tok', samples, covers: { platform, session, cost, compactions },
  });
  const results = withKinds([
    res('claude-code', 's1', '2026-11-24', 3, [10000, 60000, 90000, 30000, 50000], [3]),
    res('claude-code', 's4', '2026-11-26', 2, [20000, 25000], []),
    res('opencode', 's2', '2026-11-26', 9, [5000, 5000, 80000, 6000], [3, 3]),
    res('agy', 's3', '2026-11-26', 1, [1000, 2000], []),
    res('claude-code', 's5', '2026-11-19', 100, [200000, 210000], [1]),
  ]);
  /** @param {'day' | 'week' | 'month'} per @param {any[]} rows */
  const render = (per, rows) => {
    setAuditMeasuresData({ results: rows, prs: [] });
    const state = createShellState();
    state.lens = 'audit';
    state.topic = 'cost';
    state.per = per;
    const queue = /** @type {any[]} */ ([]);
    const out = getScreen('audit', 'cost')?.({ state, drawQueue: queue });
    assert.ok(out);
    return { html: out.html, queue: queue.filter((d) => String(d.id).startsWith('a-ctx-')) };
  };
  try {
    const empty = render('week', []);
    assert.match(empty.html, /class="pn s12 ghosted" id="p-a-ctx"/);
    assert.match(empty.html, /needs collector/);
    assert.doesNotMatch(empty.html, /LBF-233/, 'LBF-233 is done: the empty panel names no item');
    assert.equal(empty.queue.length, 0);

    const week = render('week', results);
    assert.doesNotMatch(week.html, /needs collector/);
    assert.match(week.html, /2026-W48 · ranked by session cost/);
    assert.deepEqual(week.queue.map((d) => d.id), ['a-ctx-0', 'a-ctx-1', 'a-ctx-2']);
    assert.ok([0, 1, 2].every((i) => week.html.includes(`data-v="a-ctx-${i}"`)));
    const cards = week.html.split('class="ctxm"').slice(1).map((c) => c.split('<div data-v=')[0]);
    assert.equal(cards.length, 3);
    assert.match(cards[0], /s2.*opencode · 4 calls · peak 80k · 1 compaction</, 'costliest first; a compaction index listed twice counts once');
    assert.match(cards[1], /s1.*claude-code · 5 calls · peak 90k · 1 compaction</);
    assert.match(cards[2], /s4.*2 calls · peak 25k · 0 compactions</, 's3 (cost 1) is the fourth and is not shown');
    const svgs = week.queue.map((d) => d.draw(420));
    assert.deepEqual(svgs.map((s) => s.match(/class="cmark"/g)?.length ?? 0), [1, 1, 0]);
    assert.ok(svgs.every((s) => /<text class="tick"[^>]*>100k</.test(s)), 'the three charts share one scale');
    assert.match(svgs[0], /data-tip="Compaction before call 4"/);
    assert.match(week.html, /<th>call<\/th><th>opencode s2<\/th><th>claude-code s1<\/th><th>claude-code s4<\/th>/);
    assert.match(week.html, /<td>6,000 ◆<\/td><td>30,000 ◆<\/td>/);

    assert.match(render('day', results).html, /2026-11-26 · ranked/);
    const month = render('month', results);
    assert.match(month.html, /2026-11 · ranked/);
    assert.match(month.html, /<code[^>]*>s5<\/code>/, 'a month ranks its weeks again, so the costliest session of an earlier week comes first');

    const agy = render('day', withKinds([res('agy', 'agy-1', '2026-11-26', 1, [1000, 2000], [])]));
    assert.match(agy.html, /agy · 2 calls · peak 2k · no compaction record/);
  } finally {
    resetAuditMeasuresData();
  }
});

/** @param {Record<string, Record<string, number>>} byId @returns {any[]} */
const periodRows = (byId) => withKinds(Object.entries(byId).flatMap(([id, byPeriod]) => Object.entries(byPeriod).map(([period, value]) => ({ id, period, value, n: 1 }))));

const TODAY = dayOf(Date.now());
const NOW = { day: TODAY, week: isoWeek(), month: TODAY.slice(0, 7) };
/** @param {number} v @returns {Record<string, number>} */
const running = (v) => ({ [NOW.day]: v, [NOW.week]: v, [NOW.month]: v });

const CURATE_ROWS = periodRows({
  'curate-retry-cost-by-role.calls.drafter': { '2026-11-17': 4, '2026-11-24': 2, '2026-11-25': 3, [NOW.day]: 1 },
  'curate-retry-cost-by-role.retries.drafter': { '2026-11-17': 1, '2026-11-24': 1, '2026-11-25': 1, [NOW.day]: 0 },
  'curate-retry-cost-by-role.cost.drafter': { '2026-11-17': 2, '2026-11-24': 1, '2026-11-25': 1.5, [NOW.day]: 0.1 },
  'curate-retry-cost-by-role.retry-cost.drafter': { '2026-11-17': 0.5, '2026-11-24': 0.4, '2026-11-25': 0.2, [NOW.day]: 0 },
  'curate-retry-cost-by-role.calls.writer': { '2026-11-24': 1 },
  'curate-retry-cost-by-role.retries.writer': { '2026-11-24': 0 },
  'curate-retry-cost-by-role.cost.writer': { '2026-11-24': 0.5 },
  'curate-retry-cost-by-role.retry-cost.writer': { '2026-11-24': 0 },
  'curate-funnel.knowledge.claims': { '2026-11-17': 3, '2026-11-24': 5, '2026-11-25': 3, '2026-W47': 3, '2026-W48': 8, '2026-11': 11, ...running(7) },
  'curate-funnel.knowledge.drafted': { '2026-11-17': 2, '2026-11-24': 3, '2026-11-25': 2, '2026-W47': 2, '2026-W48': 5, '2026-11': 7 },
  'curate-funnel.knowledge.accepted': { '2026-11-17': 1, '2026-11-24': 2, '2026-11-25': 1, '2026-W47': 1, '2026-W48': 3, '2026-11': 4 },
  'curate-funnel.skill.claims': { '2026-11-24': 4, '2026-11-25': 2, '2026-W48': 6, '2026-11': 6 },
  'curate-funnel.skill.drafted': { '2026-11-24': 2, '2026-11-25': 1, '2026-W48': 3, '2026-11': 3 },
  'curate-funnel.skill.accepted': { '2026-11-24': 1, '2026-11-25': 0, '2026-W48': 1, '2026-11': 1 },
  'curate-accepted-by-scope.note.project': { '2026-11-17': 1, '2026-11-24': 2, '2026-11-25': 1, '2026-W47': 1, '2026-W48': 3, '2026-11': 4, ...running(1) },
  'curate-accepted-by-scope.note.global': { '2026-11-24': 1, '2026-11-25': 0, '2026-W48': 1, '2026-11': 1 },
  'curate-accepted-by-scope.skill.project': { '2026-11-24': 1, '2026-11-25': 1, '2026-W48': 2, '2026-11': 2 },
  'curate-accepted-by-scope.skill.global': { '2026-11-24': 0, '2026-11-25': 2, '2026-W48': 2, '2026-11': 2 },
});

/** @param {'day' | 'week' | 'month'} per @param {any[]} rows */
function renderCurate(per, rows) {
  setAuditMeasuresData({ results: rows, prs: [] });
  const state = createShellState();
  state.lens = 'audit';
  state.topic = 'curate';
  state.per = per;
  const queue = /** @type {any[]} */ ([]);
  const out = getScreen('audit', 'curate')?.({ state, drawQueue: queue });
  assert.ok(out);
  /** @param {string} id */
  const chart = (id) => String(queue.find((d) => d.id === id)?.draw(600));
  return { html: out.html, chart };
}

/** @param {string[]} cells */
const tr = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;

test('audit/curate retry, funnel and scope panels follow the period selector', () => {
  try {
    const day = renderCurate('day', CURATE_ROWS);
    const week = renderCurate('week', CURATE_ROWS);
    const month = renderCurate('month', CURATE_ROWS);

    assert.match(day.html, /<b>\$0\.20<\/b> <span class="mute">\(13\.3% of \$1\.50 role cost in 2026-11-25 · 1\/3 calls were retries\)/);
    assert.match(week.html, /<b>\$0\.60<\/b> <span class="mute">\(20\.0% of \$3\.00 role cost in 2026-W48 · 2\/6 calls were retries\)/);
    assert.match(month.html, /<b>\$1\.10<\/b> <span class="mute">\(22\.0% of \$5\.00 role cost in 2026-11 · 3\/10 calls were retries\)/);
    assert.ok(day.html.includes(tr(['2026-11-25', 'drafter', '$0.20', '1', '$1.50', '3'])));
    assert.ok(week.html.includes(tr(['2026-W48', 'drafter', '$0.60', '2', '$2.50', '5'])));
    assert.ok(month.html.includes(tr(['2026-11', 'drafter', '$1.10', '3', '$4.50', '9'])));

    assert.ok(day.html.includes(tr(['2026-11-25', 'knowledge', '3', '2', '1'])));
    assert.ok(week.html.includes(tr(['2026-W48', 'knowledge', '8', '5', '3'])));
    assert.ok(month.html.includes(tr(['2026-11', 'knowledge', '11', '7', '4'])));
    assert.ok(week.html.includes(tr(['2026-W48', 'skill', '6', '3', '1'])), 'the funnel table lists every layer');

    assert.ok(day.html.includes(tr(['2026-11-25', 'note', 'project', '1'])));
    assert.ok(week.html.includes(tr(['2026-W48', 'note', 'project', '3'])));
    assert.ok(month.html.includes(tr(['2026-11', 'note', 'project', '4'])));
    assert.ok(month.html.includes(tr(['2026-11', 'skill', 'global', '2'])));

    for (const view of [day, week, month]) {
      for (const id of ['a-retry-c', 'a-funnel-c', 'a-scope-c', 'a-scope-kind-c']) {
        assert.match(view.chart(id), /\(running, not final\)/, `${id} marks the running period`);
      }
      assert.doesNotMatch(view.html, /id="p-a-(retry|funnel|scope)"[^>]*>[^]*?needs collector/);
    }
    assert.match(week.chart('a-retry-c'), /drafter \$0\.60, writer \$0\.00, total \$0\.60/);
    assert.match(month.chart('a-scope-kind-c'), /note 5, skill 4, rule 0, total 9/);
  } finally {
    resetAuditMeasuresData();
  }
});

test('audit/curate funnel layer toggle swaps the funnel steps drawn, the table keeps every layer', () => {
  try {
    const knowledge = renderCurate('week', CURATE_ROWS);
    assert.match(knowledge.chart('a-funnel-c'), /fact claims 8, draft notes 5, accepted notes 3/);
    assert.match(knowledge.html, /data-funl="knowledge" aria-pressed="true"/);
    setAuditCurateFunnelLayer('skill');
    const skill = renderCurate('week', CURATE_ROWS);
    assert.match(skill.chart('a-funnel-c'), /lesson claims 6, skill drafts 3, owner-accepted 1/);
    assert.doesNotMatch(skill.chart('a-funnel-c'), /draft notes/);
    assert.match(skill.html, /data-funl="skill" aria-pressed="true"/);
    assert.ok(skill.html.includes(tr(['2026-W48', 'knowledge', '8', '5', '3'])));
  } finally {
    setAuditCurateFunnelLayer('knowledge');
    resetAuditMeasuresData();
  }
});

test('audit/curate panels show a text line when their measures have no rows', () => {
  try {
    const { html } = renderCurate('week', []);
    assert.match(html, /class="pn s12" id="p-a-retry"/);
    assert.match(html, /class="pn s6" id="p-a-funnel"/);
    assert.match(html, /class="pn s6" id="p-a-scope"/);
    assert.match(html, /No curate role calls recorded yet\./);
    assert.match(html, /No curate runs recorded yet\./);
    assert.match(html, /No accepted items recorded yet\./);
    assert.doesNotMatch(html, /id="p-a-(retry|funnel|scope)"[^>]*>[^]*?needs collector/);
  } finally {
    resetAuditMeasuresData();
  }
});
