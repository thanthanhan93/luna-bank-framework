import { test } from 'node:test';
import assert from 'node:assert/strict';
import measure from './role-model-cost-week.mjs';
import { runMeasure } from '../measure-run.mjs';

/** @param {string} platform @param {string} session @param {string | null} agent @param {string} model @param {number} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, agent, model, cost, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W47', at: '2026-11-22T00:00:00.000Z',
  platform, session, parent: null, agent, model, project: 'demo', directory: '/repo',
  cost, tokens: { in: 1, out: 1, cacheRead: 0, cacheWrite: 0 }, unmatched: 0, ...extra,
});

test('role-model-cost-week resolves subfolder worktree cwds, excludes orphan children from root counts, and normalizes worker/research roles', () => {
  const rows = {
    'session-cost': [
      row('claude-code', 'c1', 'main', 'sonnet', 2, { directory: '/repo/.worktrees/feat-sub/packages/app' }),
      row('claude-code', 'c2', 'main', 'sonnet', 1, { directory: '/repo' }),
      row('opencode', 'o1', 'build', 'gpt-5', 3, { directory: '/repo' }),
      row('opencode', 'o-orphan-child', 'explore', 'gpt-5-mini', 0.5, { parent: 'o-missing-parent', directory: '/repo' }),
      row('agy', 'a1', null, 'gemini-pro', 2, { costEstimated: true, directory: '/repo' }),
      row('agy', 'a2', 'research', 'gemini-pro', 1, { parent: 'a1', costEstimated: true, directory: '/repo' }),
    ],
  };
  const forever = {
    'session-roles': { c2: 'worker' },
    'backlog-claims': { claims: { demo: { 'feat-sub': 'item-sub' } }, branches: {} },
  };
  const out = runMeasure(measure, rows, { now: 0, forever });
  const byId = new Map(out.map(r => [r.id, r]));

  assert.equal(byId.get('role-model-cost-week.item.claude-code.user.item-sub')?.value, 2);
  assert.equal(byId.get('role-model-cost-week.coverage.item.claude-code')?.value, 0.5);
  assert.equal(byId.get('role-model-cost-week.coverage.role.opencode')?.n, 1);
  assert.equal(byId.get('role-model-cost-week.coverage.role')?.n, 4);
  assert.equal(byId.has('role-model-cost-week.claude-code.worker.sonnet'), false);
  assert.equal(byId.get('role-model-cost-week.claude-code.generic.sonnet')?.value, 1);
  assert.equal(byId.has('role-model-cost-week.agy.research.gemini-pro'), false);
  assert.equal(byId.get('role-model-cost-week.agy.researcher.gemini-pro')?.value, 1);
});
