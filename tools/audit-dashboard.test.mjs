import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { today } from '../bin/infra/time.mjs';
import { MEASURES } from '../bin/feature/audit/measures.mjs';
import { defaultOutputPath, readCurateCache } from './audit-dashboard/collect.mjs';
import { generateDashboard } from './audit-dashboard/render.mjs';
import { verifyHtml } from './audit-dashboard/verify.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(REPO, 'tools', 'audit-dashboard.mjs');

const NOW_MS = new Date(2026, 10, 26, 14, 30, 0).getTime();

function buildFixtureReport({ offline = false } = {}) {
  const results = [
    { id: 'curate-written-invalidated-share.2026-10', period: 'days-0-0', value: 0.66, n: 200, unit: 'share', missing: [], current: true, row: 'curate / Survives' },
    { id: 'curate-written-invalidated-share.2026-11', period: 'days-0-0', value: 0.28, n: 300, unit: 'share', missing: [], current: true, row: 'curate / Survives' },
    { id: 'curate-failed-run-share', period: 'last-30', value: 0.25, n: 20, unit: 'share', missing: [], row: 'curate / Reliable' },
    { id: 'curate-failed-run-share.class.timeout', period: 'last-30', value: 0.15, n: 20, unit: 'share', missing: [], row: 'curate / Reliable' },
    { id: 'curate-failed-run-share.step.extract', period: 'last-30', value: 0.15, n: 20, unit: 'share', missing: [], row: 'curate / Reliable' },
    { id: 'curate-dropped-items-per-run', period: 'last-30', value: 1.5, n: 10, unit: 'per run', missing: ['findings.jsonl'], row: 'curate / Reliable' },
    { id: 'curate-omissions-per-run', period: 'last-30', value: 0.5, n: 10, unit: 'per run', missing: ['findings.jsonl'], row: 'curate / Reliable' },
    { id: 'curate-accept-share.rule', period: 'all', value: 0.2, n: 25, unit: 'share', missing: ['curate-run.declinedByKind'], row: 'curate / Good drafts' },
    { id: 'curate-accept-share.skill', period: 'all', value: 0.5, n: 50, unit: 'share', missing: ['curate-run.declinedByKind'], row: 'curate / Good drafts' },

    { id: 'orchestrate-handoff-to-merge-hours-median', period: '2026-W46', value: 6, n: 3, unit: 'hours', missing: [], row: 'orchestrate / Time' },
    { id: 'orchestrate-handoff-to-merge-hours-median', period: '2026-W47', value: 4.5, n: 2, unit: 'hours', missing: [], row: 'orchestrate / Time' },
    { id: 'orchestrate-prompt-bytes', period: 'days-0-0', value: 31274, n: 12, unit: 'bytes', missing: [], current: true, row: 'orchestrate / Lean process' },
    { id: 'unit-minutes-by-role.agy.implementer.p50', period: '2026-W47', value: 4, n: 9, unit: 'minutes', missing: [], row: 'orchestrate / Time' },
    { id: 'unit-minutes-by-role.agy.implementer.p95', period: '2026-W47', value: 11.5, n: 9, unit: 'minutes', missing: [], row: 'orchestrate / Time' },
    { id: 'silent-exits-by-role.agy.implementer', period: '2026-W47', value: 3, n: 12, unit: 'dispatches', missing: [], row: 'orchestrate / Time' },
    { id: 'role-invariants.checked.lead.claude', period: '2026-W47', value: 1, n: 1, unit: 'sessions', missing: [], row: 'orchestrate / Consistency' },
    { id: 'role-invariants.lead.L1', period: '2026-W47', value: 2, n: 2, unit: 'violations', missing: [], covers: { sessions: ['s-lead-1'] }, row: 'orchestrate / Consistency' },
    { id: 'role-invariants.checked.brainstormer.agy', period: '2026-W47', value: 1, n: 1, unit: 'sessions', missing: [], row: 'orchestrate / Consistency' },
    { id: 'orchestrate-owner-turns-per-run', period: '2026-W47', value: 2, n: 4, unit: 'turns', missing: ['judge'], row: 'orchestrate / Autonomy' },
    { id: 'orchestrate-usd-per-run.2026-W46', period: 'all', value: 5, n: 2, unit: 'usd', missing: ['session-cost'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'orchestrate-usd-per-run.2026-W47', period: 'all', value: null, n: 0, unit: 'usd', missing: ['router-db'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W46', value: 1200, n: 100, unit: 'usd', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cost-usd-per-week.opencode', period: '2026-W46', value: 80, n: 20, unit: 'usd', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cost-usd-per-week.claude-code', period: '2026-W47', value: 900, n: 90, unit: 'usd', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cost-usd-per-week.opencode', period: '2026-W47', value: 60, n: 15, unit: 'usd', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cache-hit-share.claude-code', period: '2026-W46', value: 0.91, n: 100, unit: 'share', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cache-hit-share.opencode', period: '2026-W46', value: 0.85, n: 20, unit: 'share', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cache-hit-share.claude-code', period: '2026-W47', value: 0.93, n: 90, unit: 'share', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },
    { id: 'session-cache-hit-share.opencode', period: '2026-W47', value: 0.94, n: 15, unit: 'share', missing: ['pi'], row: 'orchestrate / Lower cost at kept quality' },

    { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11', value: 3, n: 3, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11', value: 1200, n: 3, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-compress-count', period: '2026-11', value: 2, n: 2, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-compress-tokens', period: '2026-11', value: 800, n: 2, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-demote-count', period: '2026-11', value: 0, n: 0, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-demote-tokens', period: '2026-11', value: 0, n: 0, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-promote-count', period: '2026-11', value: 1, n: 1, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-promote-tokens', period: '2026-11', value: 500, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-remove-count', period: '2026-11', value: 0, n: 0, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-actions-per-month.clean-remove-tokens', period: '2026-11', value: 0, n: 0, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-tokens-saved-per-batch.batches', period: '2026-11', value: 2, n: 2, unit: 'batches', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-tokens-saved-per-batch.tokens-saved', period: '2026-11', value: 2500, n: 2, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-tokens-saved-per-batch.tokens-per-batch', period: '2026-11', value: 1250, n: 2, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-24', period: '2026-11', value: 1500, n: 4, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'cleanup-tokens-saved-per-batch.batch-2026-11-10', period: '2026-11', value: 1000, n: 2, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'guard-block-fires-per-session.pull-main.claude-code', period: '2026-W47', value: 0.1, n: 50, unit: 'fires/session', missing: ['eval-rule', 'pi-split'], row: 'bank-memory / Followed' },
    { id: 'guard-block-fires-per-session.pull-main.opencode', period: '2026-W47', value: 0, n: 30, unit: 'fires/session', missing: ['eval-rule'], row: 'bank-memory / Followed' },
    { id: 'guard-inject-fires-per-session.pull-main.claude-code', period: '2026-W47', value: 2.5, n: 50, unit: 'fires/session', missing: ['eval-rule', 'pi-split'], row: 'bank-memory / Followed' },
    { id: 'guard-inject-fires-per-session.pull-main.opencode', period: '2026-W47', value: 1.5, n: 30, unit: 'fires/session', missing: ['eval-rule'], row: 'bank-memory / Followed' },
    { id: 'recorded-mistakes.2026-10', period: 'days-0-0', value: 12, n: 80, unit: 'count', missing: ['recurrence', 'pi'], current: true, row: 'bank-memory / No repeated mistakes' },
    { id: 'recorded-mistakes.2026-11', period: 'days-0-0', value: 18, n: 100, unit: 'count', missing: ['recurrence', 'pi'], current: true, row: 'bank-memory / No repeated mistakes' },
    { id: 'recorded-mistakes.2026-11.claude-code', period: 'days-0-0', value: 14, n: 70, unit: 'count', missing: ['recurrence', 'pi'], current: true, row: 'bank-memory / No repeated mistakes' },
    { id: 'corrects-lines-per-month.2026-10', period: 'days-0-0', value: 2, n: 80, unit: 'lines', missing: ['harm', 'pi'], current: true, row: 'bank-memory / Not misled' },
    { id: 'corrects-lines-per-month.2026-11', period: 'days-0-0', value: 5, n: 100, unit: 'lines', missing: ['harm', 'pi'], current: true, row: 'bank-memory / Not misled' },
    { id: 'corrects-lines-per-month.2026-11.claude-code', period: 'days-0-0', value: 4, n: 70, unit: 'lines', missing: ['harm', 'pi'], current: true, row: 'bank-memory / Not misled' },
    { id: 'session-start-chars.global', period: '2026-W46', value: 12000, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'session-start-chars.luna-bank-framework', period: '2026-W46', value: 41000, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'session-start-chars.global', period: '2026-W47', value: 12500, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'session-start-chars.luna-bank-framework', period: '2026-W47', value: 42500, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'session-start-chars.global', period: '2026-W48', value: 13000, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'session-start-chars.luna-bank-framework', period: '2026-W48', value: 43200, n: 1, unit: 'chars', missing: [], row: 'bank-memory / Lean context' },
    { id: 'sessions-per-week.claude-code', period: '2026-W46', value: 200, n: 200, unit: 'sessions', missing: ['pi'], row: 'bank-memory / Every platform' },
    { id: 'sessions-per-week.opencode', period: '2026-W46', value: 80, n: 80, unit: 'sessions', missing: ['pi'], row: 'bank-memory / Every platform' },
    { id: 'sessions-per-week.claude-code', period: '2026-W47', value: 150, n: 150, unit: 'sessions', missing: ['pi'], row: 'bank-memory / Every platform' },
    { id: 'sessions-per-week.opencode', period: '2026-W47', value: 70, n: 70, unit: 'sessions', missing: ['pi'], row: 'bank-memory / Every platform' },
    { id: 'bank-search-calls-per-session.claude-code', period: '2026-W47', value: 1.5, n: 50, unit: 'calls/session', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'bank-search-calls-per-session.opencode', period: '2026-W47', value: 0.5, n: 30, unit: 'calls/session', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'bank-search-zero-hit-share.claude-code', period: '2026-W47', value: 0.2, n: 75, unit: 'share', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'bank-search-zero-hit-share.opencode', period: '2026-W47', value: 0.1, n: 15, unit: 'share', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'knowledge-read-count.claude-code', period: '2026-W47', value: 120, n: 50, unit: 'reads', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'knowledge-read-count.opencode', period: '2026-W47', value: 40, n: 30, unit: 'reads', missing: ['pi'], row: 'bank-memory / Read use' },
    { id: 'knowledge-notes-unread-90d.claude-code', period: 'all', value: 150, n: 250, unit: 'notes', missing: ['pi', 'history-90d'], current: true, row: 'bank-memory / Read use' },
    { id: 'knowledge-notes-unread-90d.opencode', period: 'all', value: 170, n: 250, unit: 'notes', missing: ['pi', 'history-90d'], current: true, row: 'bank-memory / Read use' },
    { id: 'knowledge-notes-created-per-week.global', period: 'days-0-0', value: 3, n: 100, unit: 'notes', missing: [], current: true, row: 'bank-memory / Knowledge growth' },
    { id: 'knowledge-notes-created-per-week.luna-bank-framework', period: 'days-0-0', value: 2, n: 40, unit: 'notes', missing: [], current: true, row: 'bank-memory / Knowledge growth' },
    { id: 'knowledge-notes-invalidated-per-week.global', period: 'days-0-0', value: 1, n: 100, unit: 'notes', missing: [], current: true, row: 'bank-memory / Knowledge growth' },
    { id: 'knowledge-notes-invalidated-per-week.luna-bank-framework', period: 'days-0-0', value: 1, n: 40, unit: 'notes', missing: [], current: true, row: 'bank-memory / Knowledge growth' },
    { id: 'knowledge-summary-defects-share.global', period: 'days-0-0', value: 0.05, n: 100, unit: 'share', missing: [], current: true, row: 'bank-memory / Knowledge quality' },
    { id: 'knowledge-summary-defects-share.luna-bank-framework', period: 'days-0-0', value: 0.1, n: 40, unit: 'share', missing: [], current: true, row: 'bank-memory / Knowledge quality' },
    { id: 'rule-skill-stock.global.rule-tokens', period: '2026-W46', value: 1200, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-desc-tokens', period: '2026-W46', value: 500, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-body-tokens', period: '2026-W46', value: 2000, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.rule-count', period: '2026-W46', value: 10, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-count', period: '2026-W46', value: 12, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-tokens', period: '2026-W46', value: 2900, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-W46', value: 1800, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-W46', value: 6200, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-count', period: '2026-W46', value: 24, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-count', period: '2026-W46', value: 40, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-tokens', period: '2026-W47', value: 3300, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-W47', value: 2000, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-W47', value: 6800, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-count', period: '2026-W47', value: 26, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-count', period: '2026-W47', value: 45, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.rule-tokens', period: '2026-W48', value: 1400, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-desc-tokens', period: '2026-W48', value: 600, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-body-tokens', period: '2026-W48', value: 2200, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.rule-count', period: '2026-W48', value: 12, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.global.skill-count', period: '2026-W48', value: 14, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.luna-bank-framework.rule-tokens', period: '2026-W48', value: 1600, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.luna-bank-framework.skill-desc-tokens', period: '2026-W48', value: 1250, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.luna-bank-framework.skill-body-tokens', period: '2026-W48', value: 4200, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.luna-bank-framework.rule-count', period: '2026-W48', value: 13, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.luna-bank-framework.skill-count', period: '2026-W48', value: 26, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.my.proj.rule-tokens', period: '2026-W48', value: 100, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.my.proj.skill-desc-tokens', period: '2026-W48', value: 50, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.my.proj.skill-body-tokens', period: '2026-W48', value: 200, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.my.proj.rule-count', period: '2026-W48', value: 1, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.my.proj.skill-count', period: '2026-W48', value: 2, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-tokens', period: '2026-W48', value: 3100, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-desc-tokens', period: '2026-W48', value: 1900, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-body-tokens', period: '2026-W48', value: 6600, n: 1, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.rule-count', period: '2026-W48', value: 26, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock.total.skill-count', period: '2026-W48', value: 42, n: 1, unit: 'count', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.added', period: '2026-09', value: 5200, n: 4, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.removed', period: '2026-09', value: 1800, n: 4, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.added', period: '2026-10', value: 6800, n: 4, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.removed', period: '2026-10', value: 5900, n: 4, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.added', period: '2026-11', value: 5100, n: 3, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
    { id: 'rule-skill-stock-flow.total.removed', period: '2026-11', value: 6300, n: 3, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
  ];

  const ghMeasures = [
    { id: 'curate-fix-prs-per-month.2026-10', period: 'days-0-0', value: 2, n: 10, unit: 'count', missing: [], row: 'curate / Reliable' },
    { id: 'curate-fix-prs-per-month.2026-11', period: 'days-0-0', value: 1, n: 8, unit: 'count', missing: [], row: 'curate / Reliable' },
    { id: 'hq-no-rework-share-proxy', period: 'days-14-44', value: 0.475, n: 242, unit: 'share', missing: ['acceptance'], row: 'orchestrate / High quality' },
    { id: 'fix-prs-per-merged-pr.2026-10', period: 'days-0-0', value: 0.2, n: 100, unit: 'ratio', missing: [], row: 'orchestrate / No bugs from the process' },
    { id: 'fix-prs-per-merged-pr.2026-11', period: 'days-0-0', value: 0.15, n: 80, unit: 'ratio', missing: [], row: 'orchestrate / No bugs from the process' },
  ];

  if (offline) {
    return { results, skipped: ['curate-fix-prs-per-month', 'fix-prs-per-merged-pr', 'hq-no-rework-share-proxy'] };
  }
  return { results: [...results, ...ghMeasures], skipped: [] };
}

function buildFixturePrImpacts() {
  return [
    {
      pr: { number: 654, title: 'fix(setup): chain bank git hooks into a foreign real hook file', headRefName: 'hook-chain-install', mergedAt: '2026-11-26T21:30:00Z', mergeDate: '2026-11-26', state: 'MERGED' },
      prReason: null, mergeDate: '2026-11-26', mergeDateReason: null,
      item: 'hook-install-chain-not-clobber', itemReason: null, cli: ['opencode'], cliReason: null,
      sessions: 3, sessionsReason: null, itemKind: 'fix', itemKindReason: null,
      changeType: 'code', changeTypeReason: null,
      targetMeasure: {
        id: 'session-cache-hit-share.opencode', status: 'ok', reason: null, isMonthly: false,
        series: [{ id: 'session-cache-hit-share.opencode', mergePeriod: '2026-W48', before: [{ period: '2026-W46', value: 0.85, n: 20, unit: 'share' }], during: [], after: [] }],
      },
      sessionCost: { status: 'ok', reason: null, platforms: { opencode: { cost: 1.25, unknown: false, estimated: false } }, missing: [] },
      samePeriodPrs: { status: 'ok', reason: null, prs: [{ number: 653, title: 'feat(audit): orchestrate measures from orca-run rows', mergedDate: '2026-11-26' }] },
      fixItemsCitingPr: [], fixItemsReason: null,
    },
    {
      pr: { number: 578, title: 'docs: report of the Autopilot-full live run', headRefName: 'docs-autopilot', mergedAt: '2026-11-23T10:00:00Z', mergeDate: '2026-11-23', state: 'MERGED' },
      prReason: null, mergeDate: '2026-11-23', mergeDateReason: null,
      item: null, itemReason: 'no ledger rows', cli: [], cliReason: 'no ledger rows',
      sessions: 0, sessionsReason: null, itemKind: null, itemKindReason: 'no ledger rows',
      changeType: 'other', changeTypeReason: null,
      targetMeasure: { id: null, status: 'missing', reason: 'no ledger rows', series: [], isMonthly: false },
      sessionCost: { status: 'missing', reason: 'no session ids in ledger', platforms: {}, missing: [] },
      samePeriodPrs: { status: 'missing', reason: 'merged PRs unavailable', prs: [] },
      fixItemsCitingPr: [], fixItemsReason: 'no project',
    },
    { prNumber: 999, error: 'bank audit report --pr 999 exited 2: PR #999 not found' },
  ];
}

function buildFixtureBank(root) {
  const curate = join(root, '.cache', 'curate');
  mkdirSync(curate, { recursive: true });

  const day24 = new Date(2026, 10, 24, 10, 0, 0).getTime();
  const day25 = new Date(2026, 10, 25, 11, 0, 0).getTime();
  const day26 = new Date(2026, 10, 26, 9, 0, 0).getTime();

  const runsJsonl = [
    { run: '20261124-100000-proj', project: 'proj', state: 'failed', step: 'extract', class: 'timeout', costUsd: 1.5, durationMs: 30000, manual: true, at: day24 },
    { run: '20261124-120000-proj', project: 'proj', state: 'ready', costUsd: 2.0, durationMs: 25000, at: day24 + 7200000 },
    { run: '20261125-110000-proj', project: 'proj', state: 'failed', step: 'verify', class: 'content', costUsd: 0.5, durationMs: 20000, manual: true, at: day25 },
    { run: '20261125-130000-proj', project: 'proj', state: 'ready', costUsd: 3.0, durationMs: 22000, at: day25 + 7200000 },
    { run: '20261126-090000-proj', project: 'proj', state: 'ready', costUsd: 1.0, durationMs: 18000, at: day26 },
  ];
  writeFileSync(join(curate, 'runs.jsonl'), runsJsonl.map(r => JSON.stringify(r)).join('\n') + '\n');

  const r1 = join(curate, '20261124-120000-proj');
  mkdirSync(join(r1, 'validate'), { recursive: true });
  mkdirSync(join(r1, 'write'), { recursive: true });
  mkdirSync(join(r1, 'draft'), { recursive: true });
  mkdirSync(join(r1, 'apply'), { recursive: true });

  writeFileSync(join(r1, 'roles.jsonl'), [
    { role: 'extractor', attempt: 1, step: 'extract', model: 'haiku', ok: true, costUsd: 0.4, at: day24 },
    { role: 'writer', attempt: 1, step: 'write', model: 'sonnet', ok: true, costUsd: 0.8, at: day24 },
    { role: 'drafter', attempt: 1, step: 'draft', model: 'sonnet', ok: true, costUsd: 0.5, at: day24 },
    { role: 'drafter', attempt: 2, step: 'verify', model: 'sonnet', ok: true, costUsd: 0.3, at: day24 },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');

  writeFileSync(join(r1, 'validate', 'claims-fact.json'), JSON.stringify([
    { id: 'c1', scope: 'proj' },
    { id: 'c2', scope: 'global' },
    { id: 'c3', scope: 'proj' },
  ]));
  writeFileSync(join(r1, 'validate', 'claims-lesson.json'), JSON.stringify([
    { id: 'l1', scope: 'proj' },
    { id: 'l2', scope: 'global' },
  ]));
  writeFileSync(join(r1, 'write', 'manifest.json'), JSON.stringify([
    { target: 'proj/n1', status: 'new', claims: ['c1'] },
    { target: 'global/n2', status: 'updated', claims: ['c2'] },
    { target: 'proj/n3', status: 'skip', claims: ['c3'], reason: 'dup-note' },
  ]));
  writeFileSync(join(r1, 'draft', 'drafts.json'), JSON.stringify([
    { target: 'skills/proj/s1/SKILL.md', claims: ['l1'] },
    { target: 'rules/global/r1.md', claims: ['l2'] },
    { target: 'skills/proj/s2/SKILL.md', claims: ['l2'], skip: 'covered' },
  ]));
  writeFileSync(join(r1, 'apply', 'apply.json'), JSON.stringify({
    applied: [
      { target: 'skills/proj/s1/SKILL.md', kind: 'skill', status: 'new', shownAt: 1000, appliedAt: 1000 + 2 * 60000 },
    ],
    declined: [
      { target: 'rules/global/r1.md', kind: 'rule', reason: 'too narrow', shownAt: 1000, appliedAt: 1000 + 4 * 60000 },
    ],
    vetoed: [],
  }));
  writeFileSync(join(r1, 'findings.jsonl'), [
    { at: day24, step: 'verify', severity: 'warn', message: 'warn: note frontmatter summary over 80 chars in knowledge/proj/n1.md' },
    { at: day24, step: 'verify', role: 'drafter', severity: 'error', class: 'item', message: 'draft skills/proj/s1/SKILL.md: quote is a log line, not evidence' },
    { at: day24, step: 'verify', role: 'drafter', severity: 'retry', message: 'retry verify' },
  ].map(f => JSON.stringify(f)).join('\n') + '\n');

  const r2 = join(curate, '20261125-130000-proj');
  mkdirSync(join(r2, 'writer'), { recursive: true });
  writeFileSync(join(r2, 'claims-fact.json'), JSON.stringify([{ id: 'c4', scope: 'proj' }]));
  writeFileSync(join(r2, 'writer', 'manifest.json'), JSON.stringify([{ target: 'proj/n4', status: 'new', claims: ['c4'] }]));
  writeFileSync(join(r2, 'drafts.json'), JSON.stringify([{ target: 'rules/proj/r2.md', claims: ['l3'] }]));
  writeFileSync(join(r2, 'apply.json'), JSON.stringify([{ outcome: 'applied', target: 'rules/proj/r2.md' }]));
}

test('defaultOutputPath targets <bank>/work/luna-bank-framework/docs/audit-measures-dashboard/<date>-audit-measures-dashboard.html', () => {
  const out = defaultOutputPath('/tmp/my-bank', NOW_MS);
  const expectedDate = today(new Date(NOW_MS));
  assert.equal(out, `/tmp/my-bank/work/luna-bank-framework/docs/audit-measures-dashboard/${expectedDate}-audit-measures-dashboard.html`);
});

test('generateDashboard renders 5 r5 tabs, all 58 measures once, numbered sections, 3+ period trends vs number tiles, and passes verifyHtml', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-v2-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: false });
    const { html } = generateDashboard(/** @type {Parameters<typeof generateDashboard>[0]} */ ({ bank: root, reportData, now: NOW_MS, prImpacts: buildFixturePrImpacts() }));

    assert.equal(html.includes('—'), false, 'HTML must not contain em dash');
    assert.match(html, /:root\s*\{/);
    assert.match(html, /prefers-color-scheme:\s*dark/);
    assert.match(html, /--inbar:/, 'chart contrast variable --inbar present');
    assert.match(html, /svg text\{fill:var\(--ink\)\}/, 'global svg text fill prevents black-on-dark');

    const tabExpectations = { overview: 11, curate: 13, orchestrate: 16, 'bank-memory': 18 };
    for (const [tab, expected] of Object.entries(tabExpectations)) {
      const btn = html.match(new RegExp(`<button data-t="${tab}">[\\s\\S]*?<i class="bd"[^>]*>(\\d+)</i></button>`));
      assert.ok(btn, `tab button ${tab} exists`);
      assert.equal(Number(btn[1]), expected, `tab badge for ${tab} is ${expected}`);
      const sec = html.match(new RegExp(`<section[^>]+id="${tab}"[\\s\\S]*?<\\/section>`));
      assert.ok(sec, `section#${tab} exists`);
      const secIds = [...sec[0].matchAll(/data-measure-id="([^"]+)"/g)].map(m => m[1]);
      assert.equal(secIds.length, expected, `section#${tab} renders ${expected} measures`);
    }
    assert.match(html, /<button data-t="guide"><span class="i18n-vi">Hướng dẫn &amp; Thuật ngữ<\/span><span class="i18n-en">Guide &amp; Glossary<\/span><\/button>/);
    const guideHtml = html.match(/<section[^>]+id="guide"[\s\S]*?<\/section>/)?.[0] ?? '';
    for (const heading of ['Cách đọc nhanh', 'Thuật ngữ', 'Nguồn dữ liệu', 'Quy ước khung thời gian', 'Nhãn trạng thái']) {
      assert.ok(new RegExp(`<h2[^>]*>(?:<span class="i18n-vi">)?${heading}`).test(guideHtml), `guide tab has ${heading}`);
    }
    assert.match(guideHtml, /<div class="term-row"><strong>Rule<\/strong>: <span class="i18n-vi">[^\n]+<\/div>/, 'guide term rows are single-line');

    const allIds = [...html.matchAll(/data-measure-id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(allIds.length, 58, `expected 58 measures total, got ${allIds.length}`);
    assert.equal(new Set(allIds).size, 58, 'no duplicate data-measure-id');
    for (const m of MEASURES) {
      assert.ok(allIds.includes(m.name), `missing measure ${m.name}`);
    }

    const curateHtml = html.match(/<section[^>]+id="curate"[\s\S]*?<\/section>/)[0];
    const orchHtml = html.match(/<section[^>]+id="orchestrate"[\s\S]*?<\/section>/)[0];
    const bmHtml = html.match(/<section[^>]+id="bank-memory"[\s\S]*?<\/section>/)[0];
    assert.equal([...curateHtml.matchAll(/<div class="grp"><span class="num">/g)].length, 4);
    assert.equal([...orchHtml.matchAll(/<div class="grp"><span class="num">/g)].length, 5);
    assert.equal([...bmHtml.matchAll(/<div class="grp"><span class="num">/g)].length, 7);

    assert.match(curateHtml, /Tiền lãng phí do retry \(chạy lại\) rơi vào role nào\?/);
    assert.match(curateHtml, /\$0\.30/);
    assert.match(curateHtml, /Luồng knowledge \(note\): rút ra -&gt; nháp -&gt; chấp nhận/);
    assert.match(curateHtml, /Luồng skill &amp; rule: rút ra -&gt; nháp -&gt; chấp nhận/);
    assert.match(curateHtml, /Các mục đã chấp nhận thuộc scope nào: project hay global\?/);
    const sec4Idx = curateHtml.indexOf('Kết quả, độ bền (Survives) &amp; chất lượng nháp');
    const invIdx = curateHtml.indexOf('data-measure-id="curate-written-invalidated-share"');
    assert.ok(sec4Idx > 0 && invIdx > sec4Idx, 'curate-written-invalidated-share is under section 4');

    const sec5Html = bmHtml.slice(bmHtml.indexOf('Bảo trì rule &amp; learned skill'), bmHtml.indexOf('<h3><span class="i18n-vi">Guards</span>'));
    for (const id of ['rule-skill-stock', 'cleanup-actions-per-month', 'cleanup-tokens-saved-per-batch', 'rule-skill-stock-flow']) {
      assert.ok(sec5Html.includes(`data-measure-id="${id}"`), `${id} is in bank-memory section 5`);
    }
    const actBlock = bmHtml.match(/<div[^>]+data-measure-id="cleanup-actions-per-month"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)[0];
    assert.match(actBlock, /Gộp \/ khử trùng \(merge\)/);
    assert.match(actBlock, /-1\.2k tok/);
    const batchBlock = bmHtml.match(/<div[^>]+data-measure-id="cleanup-tokens-saved-per-batch"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)[0];
    assert.match(batchBlock, /2026-11-24/);
    assert.match(batchBlock, /4 mục/);

    const stockBlock = bmHtml.match(/<div[^>]+data-measure-id="rule-skill-stock"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(stockBlock, /<svg class="chart"/, 'rule-skill-stock renders stacked bar SVG');
    assert.match(stockBlock, /11\.6k \(68\)/, 'rule-skill-stock bar label includes count');
    assert.match(stockBlock, /<text class="ax"[^>]*>1\.8k<\/text>/, 'short stacked-bar segment (<16px) renders label outside/beside bar');
    assert.match(stockBlock, /<div class="tbl-wrap"/, 'rule-skill-stock table wrapped in .tbl-wrap');
    assert.match(stockBlock, />project<\/td>/, 'rule-skill-stock table has project row');
    assert.match(stockBlock, />project<\/td><td>14 · 1\.7k<\/td><td>28<\/td>/, 'rule-skill-stock table sums dotted project scopes');
    assert.match(stockBlock, />global<\/td>/, 'rule-skill-stock table has global row');
    assert.match(stockBlock, /class="tot-row"><td><span class="i18n-vi">Tổng<\/span>/, 'rule-skill-stock table has Tổng row');

    const flowBlock = bmHtml.match(/<div[^>]+data-measure-id="rule-skill-stock-flow"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(flowBlock, /<svg class="chart"/, 'rule-skill-stock-flow renders paired bar SVG');
    assert.match(flowBlock, /\+5\.2k/, 'rule-skill-stock-flow renders added label');
    assert.match(flowBlock, /-1\.8k/, 'rule-skill-stock-flow renders removed label');
    assert.match(flowBlock, /class="par"/, 'rule-skill-stock-flow highlights running month with .par');
    assert.match(flowBlock, /Thg 11\* \(-1\.2k\)/, 'rule-skill-stock-flow marks running month with *');

    assert.equal(html.includes('class="mid"'), false, 'raw measure ids (.mid) must not render on cards');
    for (const m of MEASURES) {
      const block = html.match(new RegExp(`<div[^>]+data-measure-id="${m.name}"[\\s\\S]*?(?=<div[^>]+data-measure-id="|<\\/section>)`))?.[0] ?? '';
      assert.ok(block.includes('unit-pill'), `${m.name} has unit-pill`);
      assert.ok(block.includes('good-pill'), `${m.name} has good-pill`);
    }

    const startBlock = bmHtml.match(/<div[^>]+data-measure-id="session-start-chars"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)[0];
    assert.match(startBlock, /<svg class="chart"/, '3+ periods renders SVG chart');
    const handoffBlock = orchHtml.match(/<div[^>]+data-measure-id="orchestrate-handoff-to-merge-hours-median"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)[0];
    assert.match(handoffBlock, /early-tile/, '<3 periods renders number tile');
    assert.equal(/<svg class="chart"/.test(handoffBlock), false, '<3 periods must not render trend SVG');

    const fixPrsBlock = orchHtml.match(/<div[^>]+data-measure-id="fix-prs-per-merged-pr"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)[0];
    assert.equal(/viewBox="0 0 520 /.test(fixPrsBlock), false, 'fix-prs-per-merged-pr must not use narrow 520 viewBox in full-width panel');

    const roleInvBlock = orchHtml.match(/<div[^>]+data-measure-id="role-invariants"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(roleInvBlock, /<code>L1<\/code>/);
    assert.match(roleInvBlock, /<code>s-lead-1<\/code>/);
    assert.match(roleInvBlock, /<b>brainstormer<\/b>\/agy: 1/);

    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('overview renders tokens-by-role-week role and item tables with K/M suffix and passes verifyHtml', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-tbr-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'tokens-by-role-week.claude-code.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.claude-code.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.total', period: '2026-W47', value: 1_542_500, n: 4, unit: 'tokens', missing: [] },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const panel = html.match(/<div[^>]+data-measure-id="tokens-by-role-week"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>lead<\/td><td>1\.5M<\/td><td>2<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>implementer<\/td><td>42\.5K<\/td><td>3<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by item"[\s\S]*?<td[^>]*>LBF-53<\/td><td>1\.5M<\/td><td>42\.5K<\/td><td>-<\/td><td><b>1\.5M<\/b><\/td>/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('generateDashboard keeps all 58 measures rendered when --offline skips 3 gh measures', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-off-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: true });
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const measureIds = [...html.matchAll(/data-measure-id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(measureIds.length, 58, `expected 58 measures even offline, got ${measureIds.length}`);
    const skippedIds = [...html.matchAll(/data-measure-id="([^"]+)"[^>]*data-skipped="true"/g)].map(m => m[1]);
    assert.deepEqual(skippedIds.sort(), ['curate-fix-prs-per-month', 'fix-prs-per-merged-pr', 'hq-no-rework-share-proxy']);
    const roleMapBlock = html.match(/<div[^>]+data-measure-id="role-map-misses-per-week"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(roleMapBlock, /data-skipped="false"/);
    assert.match(roleMapBlock, /data-empty="true"/);
    assert.equal(roleMapBlock.includes('bỏ qua ở --offline'), false, '0-row non-gh measure must not claim skipped in --offline');
    assert.match(roleMapBlock, /Chưa có dữ liệu/);
    assert.match(html, /đã bỏ qua 3 chỉ số GitHub/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI generates HTML and --verify passes on match and exits non-zero on cell mismatch', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-cli-'));
  try {
    buildFixtureBank(root);
    const reportPath = join(root, 'report.json');
    const outPath = join(root, 'out.html');
    const reportData = buildFixtureReport({ offline: true });
    writeFileSync(reportPath, JSON.stringify(reportData));

    const gen = spawnSync(process.execPath, [
      CLI, outPath, '--bank', root, '--report-json', reportPath, '--offline', '--now', String(NOW_MS),
    ], { encoding: 'utf8' });
    assert.equal(gen.status, 0, `generator CLI failed: ${gen.stderr}`);
    assert.ok(existsSync(outPath), 'output HTML written');

    const okRun = spawnSync(process.execPath, [
      CLI, '--verify', outPath, '--bank', root, '--report-json', reportPath, '--offline', '--now', String(NOW_MS),
    ], { encoding: 'utf8' });
    assert.equal(okRun.status, 0, `verify CLI failed: ${okRun.stderr}`);

    const html = readFileSync(outPath, 'utf8');
    const tamperedRaw = html.replace(
      /(data-measure-id="sessions-per-week"[^>]*data-raw-value=")[^"]+(")/,
      '$1999999$2',
    );
    assert.notEqual(tamperedRaw, html, 'tamper must change sessions-per-week data-raw-value');
    const badPath = join(root, 'bad.html');
    writeFileSync(badPath, tamperedRaw);

    const badRun = spawnSync(process.execPath, [
      CLI, '--verify', badPath, '--bank', root, '--report-json', reportPath, '--offline', '--now', String(NOW_MS),
    ], { encoding: 'utf8' });
    assert.notEqual(badRun.status, 0, '--verify must exit non-zero on raw echo mismatch');
    assert.match(badRun.stderr, /sessions-per-week/);

    const tamperedVisible = html.replace(
      /(data-measure-id="sessions-per-week"[\s\S]*?<span class="v" data-shown-val>)220(<\/span>)/,
      '$1999$2',
    );
    assert.notEqual(tamperedVisible, html, 'tamper must change visible sessions-per-week value');
    const badVisiblePath = join(root, 'bad-visible.html');
    writeFileSync(badVisiblePath, tamperedVisible);

    const badVisibleRun = spawnSync(process.execPath, [
      CLI, '--verify', badVisiblePath, '--bank', root, '--report-json', reportPath, '--offline', '--now', String(NOW_MS),
    ], { encoding: 'utf8' });
    assert.notEqual(badVisibleRun.status, 0, '--verify must exit non-zero when visible cell value is altered');
    assert.match(badVisibleRun.stderr, /sessions-per-week/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readCurateCache counts only real role rows (ignores verify rows) and includes findingsSev.fail in summary', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-roles-'));
  try {
    buildFixtureBank(root);
    const r1 = join(root, '.cache', 'curate', '20261124-120000-proj');
    const day24 = new Date(2026, 10, 24, 10, 0, 0).getTime();
    writeFileSync(join(r1, 'roles.jsonl'), [
      { role: 'extractor', attempt: 1, step: 'extract', model: 'haiku', ok: true, costUsd: 0.4, at: day24 },
      { role: 'drafter', attempt: 2, step: 'verify', model: 'sonnet', ok: true, costUsd: 0.3, at: day24 },
      { kind: 'verify', attempt: 1, ok: false, errors: ['bad'], at: day24 },
      { kind: 'verify', attempt: 2, ok: false, errors: ['bad2'], at: day24 },
    ].map(r => JSON.stringify(r)).join('\n') + '\n');
    writeFileSync(join(r1, 'findings.jsonl'), [
      { at: day24, step: 'verify', severity: 'warn', message: 'warn: summary over 80 chars' },
      { at: day24, step: 'verify', severity: 'error', message: 'quote is a log line' },
      { at: day24, step: 'verify', severity: 'retry', message: 'retry verify' },
      { at: day24, step: 'verify', severity: 'fail', message: 'verify failed' },
    ].map(f => JSON.stringify(f)).join('\n') + '\n');

    const c = readCurateCache(root, NOW_MS);
    assert.equal(c.roleCalls, 2);
    assert.equal(c.retryCalls, 1);
    assert.equal(c.findingsSev.get('fail'), 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('rolling last-30 windows and running weeks are marked partial / period not ended and excluded from ended-period trends', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-last30-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: true });
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });

    const failShareOpen = html.match(/<div[^>]+data-measure-id="curate-failed-run-share"[^>]*>/)?.[0] ?? '';
    assert.ok(failShareOpen, 'curate-failed-run-share cell exists');
    assert.match(failShareOpen, /data-ended-periods=""/, 'last-30 excluded from ended periods');
    assert.match(failShareOpen, /data-partial="true"/, 'last-30 cell marked partial');
    assert.match(failShareOpen, /data-marks="[^"]*period not ended/, 'last-30 cell marked period not ended');

    const startCharsOpen = html.match(/<div[^>]+data-measure-id="session-start-chars"[^>]*>/)?.[0] ?? '';
    assert.match(startCharsOpen, /data-ended-periods="2026-W46,2026-W47"/, 'running week 2026-W48 excluded from ended periods');
    assert.match(startCharsOpen, /data-marks="[^"]*period not ended/, 'running week marked period not ended');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verifyHtml fails when visible displayed value or n is altered while hidden echoes stay untouched', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-vis-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: true });
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });

    const alteredVal = html.replace(
      /(data-measure-id="sessions-per-week"[\s\S]*?<span class="v" data-shown-val>)220(<\/span>)/,
      '$1999$2',
    );
    assert.notEqual(alteredVal, html);
    const resVal = verifyHtml(alteredVal, reportData, { now: NOW_MS });
    assert.equal(resVal.ok, false, 'verifyHtml must fail when visible value changes');
    assert.ok(resVal.errors.some(e => e.includes('sessions-per-week')), `errors should name sessions-per-week: ${resVal.errors}`);

    const alteredN = html.replace(
      /(data-measure-id="sessions-per-week"[\s\S]*?<span data-shown-n>)220(<\/span>)/,
      '$1999$2',
    );
    assert.notEqual(alteredN, html);
    const resN = verifyHtml(alteredN, reportData, { now: NOW_MS });
    assert.equal(resN.ok, false, 'verifyHtml must fail when visible n changes');
    assert.ok(resN.errors.some(e => e.includes('sessions-per-week')), `errors should name sessions-per-week: ${resN.errors}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('full-width trend panels use wide 1080 viewBox or .two split, never oversized 520 viewBox', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-wide-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: true });
    reportData.results.push(
      { id: 'skill-miss-share.never-loaded-share', period: '2026-W45', value: 0.5, n: 20, unit: 'share', missing: [], row: 'bank-memory / Used' },
      { id: 'skill-miss-share.never-loaded-share', period: '2026-W46', value: 0.4, n: 20, unit: 'share', missing: [], row: 'bank-memory / Used' },
      { id: 'skill-miss-share.never-loaded-share', period: '2026-W47', value: 0.3, n: 20, unit: 'share', missing: [], row: 'bank-memory / Used' },
      { id: 'tool-errors-per-session', period: '2026-W45', value: 2.0, n: 50, unit: 'errors/session', missing: [], row: 'bank-memory / No repeated mistakes' },
      { id: 'tool-errors-per-session', period: '2026-W46', value: 1.5, n: 50, unit: 'errors/session', missing: [], row: 'bank-memory / No repeated mistakes' },
      { id: 'tool-errors-per-session', period: '2026-W47', value: 1.0, n: 50, unit: 'errors/session', missing: [], row: 'bank-memory / No repeated mistakes' },
      { id: 'tool-errors-per-session.top.other', period: '2026-W47', value: 10, n: 20, unit: 'errors', missing: [], row: 'bank-memory / No repeated mistakes' },
    );
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });

    const skillBlock = html.match(/<div[^>]+data-measure-id="skill-miss-share"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(skillBlock, /viewBox="0 0 1080 168"/, 'full-width skill-miss-share must use wide 1080 viewBox');

    const toolBlock = html.match(/<div[^>]+data-measure-id="tool-errors-per-session"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(toolBlock, /<div class="two"><svg class="chart" width="520"/, 'tool-errors-per-session with top errors uses .two split');

    const failBlock = html.match(/<div[^>]+data-measure-id="curate-failed-run-share"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.equal([...failBlock.matchAll(/data-shown-val/g)].length, 1, 'renderSnapPanel emits data-shown-val once');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('orchestrate tab renders unit-minutes and silent-exits tables per CLI and role', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-role-time-'));
  try {
    buildFixtureBank(root);
    const { html } = generateDashboard(/** @type {Parameters<typeof generateDashboard>[0]} */ ({ bank: root, reportData: buildFixtureReport({ offline: false }), now: NOW_MS, prImpacts: buildFixturePrImpacts() }));
    const orch = html.match(/<section[^>]+id="orchestrate"[\s\S]*?<\/section>/)[0];
    assert.match(orch, /aria-label="unit-minutes-by-role"[\s\S]*?<td>agy<\/td><td>implementer<\/td><td>4\.0<\/td><td>11\.5<\/td><td>9<\/td>/);
    assert.match(orch, /aria-label="silent-exits-by-role"[\s\S]*?<td>agy<\/td><td>implementer<\/td><td>3<\/td><td>12<\/td>/);
    assert.match(orch, /5 groups · 16 measures/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('tab badges equal 11, 13, 16, 18 across the 58 registered measures even when report has extra or missing rows', () => {
  assert.equal(MEASURES.length, 58);
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-badges-'));
  try {
    buildFixtureBank(root);
    const partialReport = {
      results: [
        { id: 'curate-written-invalidated-share.2026-10', period: 'days-0-0', value: 0.5, n: 10, unit: 'share', missing: [], row: 'curate / Survives' },
        { id: 'extra-unregistered-measure', period: 'days-0-0', value: 1, n: 1, unit: 'count', missing: [], row: 'curate / Reliable' },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData: partialReport, offline: true, now: NOW_MS });
    for (const [tab, expected] of Object.entries({ overview: 11, curate: 13, orchestrate: 16, 'bank-memory': 18 })) {
      const m = html.match(new RegExp(`<button data-t="${tab}">[\\s\\S]*?<i class="bd" title="(\\d+) chỉ số">(\\d+)</i></button>`));
      assert.ok(m, `badge for tab ${tab} exists`);
      assert.equal(Number(m[1]), expected, `title count for ${tab} matches ${expected}`);
      assert.equal(Number(m[2]), expected, `badge count for ${tab} matches ${expected}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('cleanup-actions-per-month renders honest empty state when n=0', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-clean0-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'cleanup-actions-per-month.clean-merge-count', period: '2026-11', value: 0, n: 0, unit: 'events', missing: [], row: 'bank-memory / Lean context' },
        { id: 'cleanup-actions-per-month.clean-merge-tokens', period: '2026-11', value: 0, n: 0, unit: 'tokens', missing: [], row: 'bank-memory / Lean context' },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const actBlock = html.match(/<div[^>]+data-measure-id="cleanup-actions-per-month"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(actBlock, /Chưa có sự kiện dọn dẹp nào \(n=0\)/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('overview renders tokens-by-role-week role and item tables with K/M suffix and passes verifyHtml', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-tbr-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'tokens-by-role-week.claude-code.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.claude-code.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.total', period: '2026-W47', value: 1_542_500, n: 4, unit: 'tokens', missing: [] },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const panel = html.match(/<div[^>]+data-measure-id="tokens-by-role-week"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>lead<\/td><td>1\.5M<\/td><td>2<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>implementer<\/td><td>42\.5K<\/td><td>3<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by item"[\s\S]*?<td[^>]*>LBF-53<\/td><td>1\.5M<\/td><td>42\.5K<\/td><td>-<\/td><td><b>1\.5M<\/b><\/td>/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('dashboard is bilingual: vi default lang, VI|EN toggle, dual i18n spans with distinct texts, and lang CSS', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-i18n-'));
  try {
    buildFixtureBank(root);
    const reportData = buildFixtureReport({ offline: true });
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });

    assert.match(html, /<html lang="vi">/);

    assert.match(html, /<div class="lang-sw"[^>]*><button type="button" data-lang="vi" class="on">VI<\/button><button type="button" data-lang="en">EN<\/button><\/div>/);

    assert.match(html, /html\[lang=["']?en["']?\]\s*\.i18n-vi\s*\{[^}]*display:\s*none/);
    assert.match(html, /html\[lang=["']?vi["']?\]\s*\.i18n-en\s*\{[^}]*display:\s*none/);

    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'dashboard includes inline client script');
    const runClient = (storedLang) => {
      const store = new Map(storedLang !== undefined ? [['audit-dashboard-lang', storedLang]] : []);
      const mkBtn = (lang) => {
        const classes = new Set(lang === 'vi' ? ['on'] : []);
        return { dataset: { lang }, classList: { toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)), has: c => classes.has(c) }, onclick: null };
      };
      const btns = [mkBtn('vi'), mkBtn('en')];
      const stubEl = () => ({ classList: { toggle() {} }, style: {}, disabled: false, textContent: '', onclick: null });
      const documentElement = { lang: 'vi' };
      vm.runInNewContext(scriptMatch[1], {
        document: {
          documentElement,
          querySelectorAll: (sel) => (sel === '.lang-sw button' ? btns : []),
          querySelector: () => null,
          getElementById: () => stubEl(),
        },
        localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
        window: { addEventListener() {}, scrollTo() {}, scrollY: 0 },
        location: { hash: '', reload() {} },
        history: { replaceState() {} },
        alert() {},
        fetch: async () => ({ ok: true }),
      });
      return { documentElement, btns, store };
    };
    const initial = runClient(undefined);
    assert.equal(initial.documentElement.lang, 'vi');
    assert.equal(initial.btns[0].classList.has('on'), true);
    assert.equal(initial.btns[1].classList.has('on'), false);
    initial.btns[1].onclick();
    assert.equal(initial.documentElement.lang, 'en');
    assert.equal(initial.btns[0].classList.has('on'), false);
    assert.equal(initial.btns[1].classList.has('on'), true);
    assert.equal(runClient(initial.store.get('audit-dashboard-lang')).documentElement.lang, 'en');
    assert.equal(runClient('fr').documentElement.lang, 'vi');

    assert.match(html, /<span class="i18n-vi">Tổng quan<\/span><span class="i18n-en">Overview<\/span>/);
    assert.match(html, /<span class="i18n-vi">Chi phí session mỗi tuần là bao nhiêu\?<\/span><span class="i18n-en">How much do sessions cost per week\?<\/span>/);
    const viHit = html.match(/<span class="i18n-vi">Chi phí session mỗi tuần là bao nhiêu\?<\/span>/);
    const enHit = html.match(/<span class="i18n-en">How much do sessions cost per week\?<\/span>/);
    assert.ok(viHit && enHit, 'known string has both .i18n-vi and .i18n-en spans');
    assert.notEqual(viHit[0], enHit[0], 'dual spans carry distinct texts');

    for (const m of html.matchAll(/<span class="v" data-shown-val>([^<]*)<\/span>/g)) {
      assert.ok(!m[1].includes('i18n'), 'data-shown-val must stay unwrapped');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('overview renders role-model-cost-week per-CLI tables, coverage row, user lead item label, and passes verifyHtml', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-rmc-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'role-model-cost-week.claude-code.user.sonnet', period: '2026-W45', value: 2, n: 1, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.claude-code.user.sonnet', period: '2026-W46', value: 3, n: 1, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.claude-code.user.sonnet', period: '2026-W47', value: 4, n: 2, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.claude-code.reviewer.haiku', period: '2026-W47', value: 1, n: 2, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.opencode.user.gpt-5', period: '2026-W47', value: 3, n: 1, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.agy.implementer.gemini-pro', period: '2026-W47', value: 2, n: 1, unit: 'usd', missing: ['cost-estimated'] },
        { id: 'role-model-cost-week.item.claude-code.user.item-a', period: '2026-W47', value: 4, n: 2, unit: 'usd', missing: [] },
        { id: 'role-model-cost-week.coverage.role', period: '2026-W47', value: 0.5, n: 4, unit: 'share', missing: [] },
        { id: 'role-model-cost-week.coverage.role.claude-code', period: '2026-W47', value: 0.5, n: 2, unit: 'share', missing: [] },
        { id: 'role-model-cost-week.coverage.item.claude-code', period: '2026-W47', value: 0.5, n: 2, unit: 'share', missing: [] },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const panel = html.match(/<div[^>]+data-measure-id="role-model-cost-week"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(panel, /claude-code \(W47\)/);
    assert.match(panel, /opencode \(W47\)/);
    assert.match(panel, /agy \(W47\)/);
    assert.match(panel, /user acting as lead on item-a/);
    assert.match(panel, /50\.0%/);
    assert.match(panel, /<span data-shown-n>4<\/span>/);
    assert.match(panel, /per parent session/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('overview renders tokens-by-role-week role and item tables with K/M suffix and passes verifyHtml', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-tbr-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'tokens-by-role-week.claude-code.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.claude-code.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.lead', period: '2026-W47', value: 1_500_000, n: 2, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.implementer', period: '2026-W47', value: 42_500, n: 3, unit: 'tokens', missing: [] },
        { id: 'tokens-by-role-week.item.LBF-53.total', period: '2026-W47', value: 1_542_500, n: 4, unit: 'tokens', missing: [] },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const panel = html.match(/<div[^>]+data-measure-id="tokens-by-role-week"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>lead<\/td><td>1\.5M<\/td><td>2<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by role"[\s\S]*?<td>claude-code<\/td><td>implementer<\/td><td>42\.5K<\/td><td>3<\/td>/);
    assert.match(panel, /aria-label="fresh tokens by item"[\s\S]*?<td[^>]*>LBF-53<\/td><td>1\.5M<\/td><td>42\.5K<\/td><td>-<\/td><td><b>1\.5M<\/b><\/td>/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('role-invariants groups by covers.topic (including new invariants) and gates Report card / live counts by precision', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-dash-ri-topics-'));
  try {
    buildFixtureBank(root);
    const reportData = {
      results: [
        { id: 'role-invariants.checked.lead.claude', period: '2026-W47', value: 3, n: 3, unit: 'sessions', missing: [] },
        { id: 'role-invariants.checked.dispatcher.opencode', period: '2026-W47', value: 2, n: 2, unit: 'sessions', missing: [] },
        { id: 'role-invariants.lead.L1', period: '2026-W47', value: 2, n: 2, unit: 'violations', missing: [], covers: { sessions: ['s1'], topic: 'worktree', live: true, reportCard: true, precision: { tp: 10, n: 10, rate: 1 } } },
        { id: 'role-invariants.dispatcher.D11', period: '2026-W47', value: 1, n: 1, unit: 'violations', missing: [], covers: { sessions: ['s2'], topic: 'merge', live: true, reportCard: true, precision: { tp: 6, n: 6, rate: 1 } } },
        { id: 'role-invariants.lead.L4', period: '2026-W47', value: 2, n: 2, unit: 'violations', missing: [], covers: { sessions: ['s3'], topic: 'handoff', live: false, reportCard: false } },
        { id: 'role-invariants.lead.L99', period: '2026-W47', value: 1, n: 1, unit: 'violations', missing: [], covers: { sessions: ['s4'], topic: 'review', live: false, reportCard: false } },
      ],
      skipped: [],
    };
    const { html } = generateDashboard({ bank: root, reportData, offline: true, now: NOW_MS });
    const panel = html.match(/<div[^>]+data-measure-id="role-invariants"[\s\S]*?(?=<div[^>]+data-measure-id="|<\/section>)/)?.[0] ?? '';
    assert.match(panel, /data-shown-val>3<\/span>/);
    assert.match(panel, /data-ri-report-card>3<\/b>/);
    assert.match(panel, /data-ri-weekly-only>3<\/b>/);
    assert.match(html, /\.badge\.ok\{/);
    assert.match(html, /\.badge\.mute\{/);
    assert.match(html, /tr\.topic-hdr\s+td\{/);
    assert.match(panel, /data-topic-group="worktree"[\s\S]*?data-invariant="L1"[\s\S]*?data-ri-gate="live">live \(10\/10\)/);
    assert.match(panel, /data-topic-group="merge"[\s\S]*?data-invariant="D11"[\s\S]*?data-ri-gate="live">live \(6\/6\)/);
    assert.match(panel, /data-topic-group="review"[\s\S]*?data-invariant="L99"[\s\S]*?data-ri-gate="weekly-only">weekly-only/);
    assert.match(panel, /data-topic-group="handoff"[\s\S]*?data-invariant="L4"[\s\S]*?data-ri-gate="weekly-only">weekly-only/);
    const v = verifyHtml(html, reportData, { now: NOW_MS });
    assert.equal(v.ok, true, `verifyHtml failed: ${v.errors.join('; ')}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
