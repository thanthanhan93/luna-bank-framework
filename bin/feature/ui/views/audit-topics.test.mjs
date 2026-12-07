import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createShellState, getScreen } from '../core/dashboard-shell.mjs';
import { setAuditMeasuresData, resetAuditMeasuresData } from '../core/audit-cache.mjs';
import { setAuditRulesData, resetAuditRulesData } from './audit-rules.mjs';
import './audit-workers.mjs';
import './audit-cost.mjs';
import './audit-reliability.mjs';

test('audit/workers, audit/cost, audit/rules, and audit/reliability screens render KPIs, charts, and gap tags', () => {
  const results = [
    { id: 'sessions-per-week.claude-code', period: '2026-W47', value: 10, n: 10 },
    { id: 'sessions-per-week.claude-code', period: '2026-W48', value: 14, n: 14 },
    { id: 'sessions-per-cli-role-week.claude-code.lead', period: '2026-W48', value: 6, n: 6 },
    { id: 'silent-exits-by-role.claude.lead', period: '2026-W48', value: 2, n: 6 },
    { id: 'unit-minutes-by-role.claude.lead.p50', period: '2026-W48', value: 12, n: 5 },
    { id: 'unit-minutes-by-role.claude.lead.p95', period: '2026-W48', value: 25, n: 5 },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W47', value: 20, n: 10, unit: 'usd' },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'cost-per-merged-pr', period: '2026-W48', value: 4.5, n: 4, unit: 'usd' },
    { id: 'cost-by-cli.claude-code', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'cost-by-model.claude/claude-opus-5-5', period: '2026-W48', value: 12, n: 8, unit: 'usd' },
    { id: 'cost-by-model.custom/my-model', period: '2026-W48', value: 6, n: 6, unit: 'usd' },
    { id: 'role-model-cost-week.claude-code.lead.opus', period: '2026-W48', value: 9, n: 4, unit: 'usd' },
    { id: 'cost-by-project.luna-bank-framework', period: '2026-W48', value: 18, n: 14, unit: 'usd' },
    { id: 'session-cache-hit-share.claude-code', period: '2026-W48', value: 0.85, n: 14, unit: 'share' },
    { id: 'subagent-cost-share', period: '2026-W48', value: 0.4, n: 14, unit: 'share' },
    { id: 'orchestrate-usd-per-run.2026-W49', period: 'all', value: 1.85, n: 74, unit: 'usd' },
    { id: 'role-invariants.lead.L1', period: '2026-W48', value: 3, n: 3, unit: 'violations' },
    { id: 'guard-block-fires-per-session.tool-cap-block.claude-code', period: '2026-W48', value: 0.2, n: 10 },
    { id: 'guard-inject-fires-per-session.skill-nudge.claude-code', period: '2026-W48', value: 0.5, n: 10 },
    { id: 'tool-errors-per-session', period: '2026-W48', value: 0.4, n: 10 },
    { id: 'role-map-misses-per-week', period: '2026-W48', value: 5, n: 5 },
    { id: 'adapter-fix-commit-rate', period: '2026-W48', value: 0.1, n: 10 },
  ];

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
    assert.match(wOut.html, /needs G7/);
    assert.match(wOut.html, /needs collector/);

    state.topic = 'cost';
    const cOut = getScreen('audit', 'cost')?.({ state, drawQueue: [] });
    assert.ok(cOut);
    assert.match(cOut.html, /p-a-cost/);
    assert.match(cOut.html, /p-a-bymodel/);
    assert.match(cOut.html, /Orchestrate USD \/ run/);
    assert.match(cOut.html, /\$1\.85/);
    assert.doesNotMatch(cOut.html, /data-cu="tok"/);

    setAuditRulesData({
      results: [{ id: 'reviewer-findings-by-kind.bug', period: '2026-W48', value: 1, n: 2, unit: 'findings/item' }],
    });
    state.topic = 'rules';
    const ruOut = getScreen('audit', 'rules')?.({ state, drawQueue: [] });
    assert.ok(ruOut);
    assert.match(ruOut.html, /p-a-find/);
    assert.match(ruOut.html, /p-a-viol/);
    assert.match(ruOut.html, /p-a-prec/);
    assert.match(ruOut.html, /needs sample/);
    assert.match(ruOut.html, /p-a-guards/);

    state.topic = 'reliability';
    const reOut = getScreen('audit', 'reliability')?.({ state, drawQueue: [] });
    assert.ok(reOut);
    assert.match(reOut.html, /p-a-tool/);
    assert.match(reOut.html, /p-a-lat/);
    assert.match(reOut.html, /needs G9/);
    assert.match(reOut.html, /needs G10/);
  } finally {
    resetAuditMeasuresData();
    resetAuditRulesData();
  }
});
