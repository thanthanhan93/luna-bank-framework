import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runMeasure } from '../measure-run.mjs';
import idle from './idle-time-and-cache-rewrite-by-role.mjs';
import compactions from './compactions-by-role.mjs';
import tokens from './tokens-by-role-week.mjs';
import cost from './role-model-cost-week.mjs';
import sessions from './sessions-per-cli-role-week.mjs';

const forever = { 'session-roles': { sd: 'dispatcher' }, 'backlog-claims': { claims: {}, branches: {} } };
const base = { v: 1, week: '2026-W48', at: '2026-11-26T00:00:00.000Z', platform: 'claude-code', session: 'sd', parent: null, agent: 'main' };
const costRow = { ...base, kind: 'session-cost', model: 'sonnet', project: 'demo', directory: '/repo', cost: 1, tokens: { in: 10, out: 5, cacheRead: 0, cacheWrite: 0 }, unmatched: 0 };
/** @param {any} m @param {Record<string, any[]>} rows */
const ids = (m, rows) => runMeasure(m, rows, { now: 0, forever }).map(r => r.id);

test('every role measure reports a Claude root session registered as dispatcher under role dispatcher', () => {
  /** @type {Array<[any, Record<string, any[]>, string]>} */
  const cases = [
    [idle, { 'session-idle': [{ ...base, kind: 'session-idle', idleGaps: 1, idleMs: 60000, rewriteTokens: 5, rewriteUsd: 0.1 }] }, 'idle-time-and-cache-rewrite-by-role.dispatcher.idle-minutes'],
    [compactions, { compactions: [{ ...base, kind: 'compactions', count: 2 }] }, 'compactions-by-role.dispatcher'],
    [tokens, { 'session-cost': [costRow] }, 'tokens-by-role-week.claude-code.dispatcher'],
    [cost, { 'session-cost': [costRow] }, 'role-model-cost-week.claude-code.dispatcher.sonnet'],
    [sessions, { 'session-cost': [costRow] }, 'sessions-per-cli-role-week.claude-code.dispatcher'],
  ];
  for (const [m, rows, id] of cases) assert.ok(ids(m, rows).includes(id), `${id} missing`);
});
