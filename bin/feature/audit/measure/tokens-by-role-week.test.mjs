import { test } from 'node:test';
import assert from 'node:assert/strict';
import measure from './tokens-by-role-week.mjs';
import { runMeasure } from '../measure-run.mjs';

/** @param {string} platform @param {string} session @param {string | null} agent @param {string} model @param {Record<string, unknown> | null} tokens @param {Record<string, unknown>} [extra] */
const row = (platform, session, agent, model, tokens, extra = {}) => ({
  v: 1, kind: 'session-cost', week: '2026-W48', at: '2026-11-26T00:00:00.000Z',
  platform, session, parent: null, agent, model, project: 'demo', directory: '/repo',
  cost: 1, tokens, unmatched: 0, ...extra,
});

test('tokens-by-role-week sums fresh tokens (excluding cacheRead), splits items by group and total, and flags unusable tokens', () => {
  const rows = {
    'session-cost': [
      row('claude-code', 'c1', 'main', 'sonnet', { in: 100, out: 50, cacheRead: 9000, cacheWrite: 25 }, { directory: '/repo/.worktrees/feat-a' }),
      row('claude-code', 'c1', 'luna-bank:reviewer', 'haiku', { in: 40, out: 10, cacheRead: 500, cacheWrite: 5 }, { directory: '/repo/.worktrees/feat-a' }),
      row('claude-code', 'c2', 'main', 'opus', { in: 200, out: 100, cacheRead: 0, cacheWrite: 0 }, { directory: '/repo/.worktrees/feat-a/packages/app' }),
      row('opencode', 'o1', 'build', 'gpt-5', { in: 300, out: 100, cacheRead: 1000, cacheWrite: 50 }, { directory: '/repo/.worktrees/feat-a' }),
      row('agy', 'a1', null, 'gemini-pro', null, { directory: '/repo/.worktrees/feat-b' }),
    ],
  };
  const forever = {
    'session-roles': { c1: 'lead', c2: 'implementer', o1: 'implementer' },
    'backlog-claims': { claims: { demo: { 'feat-a': 'item-a', 'feat-b': 'item-b' } }, branches: {} },
  };
  const out = runMeasure(measure, rows, { now: 0, forever });
  const byId = new Map(out.map(r => [r.id, r]));

  assert.equal(byId.get('tokens-by-role-week.claude-code.lead')?.value, 175);
  assert.equal(byId.get('tokens-by-role-week.claude-code.lead')?.n, 1);
  assert.equal(byId.get('tokens-by-role-week.claude-code.reviewer')?.value, 55);
  assert.equal(byId.get('tokens-by-role-week.claude-code.implementer')?.value, 300);
  assert.equal(byId.get('tokens-by-role-week.opencode.implementer')?.value, 450);

  assert.equal(byId.get('tokens-by-role-week.item.item-a.lead')?.value, 175);
  assert.equal(byId.get('tokens-by-role-week.item.item-a.reviewer')?.value, 55);
  assert.equal(byId.get('tokens-by-role-week.item.item-a.implementer')?.value, 750);
  assert.equal(byId.get('tokens-by-role-week.item.item-a.implementer')?.n, 2);
  assert.equal(byId.get('tokens-by-role-week.item.item-a.total')?.value, 980);
  assert.equal(byId.get('tokens-by-role-week.item.item-a.total')?.n, 3);

  assert.equal(byId.get('tokens-by-role-week.agy.user')?.value, 0);
  assert.deepEqual(byId.get('tokens-by-role-week.agy.user')?.missing, ['tokens']);
  assert.equal(byId.get('tokens-by-role-week.item.item-b.user')?.value, 0);
  assert.deepEqual(byId.get('tokens-by-role-week.item.item-b.user')?.missing, ['tokens']);
  assert.equal(byId.get('tokens-by-role-week.item.item-b.total')?.value, 0);
  assert.deepEqual(byId.get('tokens-by-role-week.item.item-b.total')?.missing, ['tokens']);
});
