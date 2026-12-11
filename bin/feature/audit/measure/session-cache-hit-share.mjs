// Measure session-cache-hit-share.
import { share, perPlatformSessions } from '../measure-kit.mjs';

/** @param {{ tokens: { in: number, cacheRead: number, cacheWrite: number } }[]} rows */
const cacheTokens = rows => rows.reduce((a, r) => ({ read: a.read + r.tokens.cacheRead, all: a.all + r.tokens.in + r.tokens.cacheRead + r.tokens.cacheWrite }), { read: 0, all: 0 });
/** @param {{ tokens: { in: number, cacheRead: number, cacheWrite: number } }[]} rows */
const cacheHit = rows => { const t = cacheTokens(rows); return share(t.read, t.all); };
/** @param {{ tokens: { in: number, cacheRead: number, cacheWrite: number } }[]} rows */
const cacheParts = rows => { const t = cacheTokens(rows); return { num: t.read, den: t.all }; };

const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
/** @param {string} platform @param {string} session @param {number | null} cost @param {Record<string, unknown>} [extra] */
const row = (platform, session, cost, extra = {}) => ({ v: 1, kind: 'session-cost', week: '2026-W45', at: '2026-11-10T00:00:00.000Z', platform, session, agent: 'main', cost, tokens: tok, ...extra });
const ROWS = { 'session-cost': [row('claude-code', 's1', 1), row('claude-code', 's1', 2), row('claude-code', 's2', 3), row('opencode', 'ses_p', 4, { parent: null }), row('opencode', 'ses_c', 5, { parent: 'ses_p' }), row('agy', 'agy_p', 1.5, { parent: null, costEstimated: true }), row('agy', 'agy_c', 2.5, { parent: 'agy_p', costEstimated: true })] };
const POST = { 'session-cost': [row('claude-code', 's3', 1, { week: '2026-W48' }), row('opencode', 'ses_post', 1, { week: '2026-W48', parent: null }), row('agy', 'agy_post', 3, { week: '2026-W48', parent: null, costEstimated: true })] };
const NOW = Date.parse('2026-11-16T00:00:00Z');

const GAPS = { 'session-cost': [row('claude-code', 's1', null), row('claude-code', 's2', 3)] };

export default {
  id: 'session-cache-hit-share',
  combine: 'ratio',
  row: 'orchestrate / Lower cost at kept quality',
  inputs: { kinds: { 'session-cost': ['platform', 'session', 'parent', 'cost', 'costEstimated', 'tokens.in', 'tokens.cacheRead', 'tokens.cacheWrite'] } },
  window: 'day-or-week',
  unit: 'share',
  /** @param {{ 'session-cost': Record<string, any>[] }} rows @param {{ period: string }} ctx */
  compute: (rows, { period }) => perPlatformSessions(rows['session-cost'], cacheHit, 'share', period, cacheParts),
  cases: [{ rows: ROWS, now: NOW, expected: [{ id: 'session-cache-hit-share.claude-code', period: '2026-W45', value: 0.8, n: 2, num: 240, den: 300, unit: 'share', missing: ['pi'] }, { id: 'session-cache-hit-share.opencode', period: '2026-W45', value: 0.8, n: 1, num: 160, den: 200, unit: 'share', missing: ['pi'] }, { id: 'session-cache-hit-share.agy', period: '2026-W45', value: 0.8, n: 1, num: 160, den: 200, unit: 'share', missing: ['pi', 'cost-estimated'] }] },
    { rows: GAPS, now: NOW, expected: [{ id: 'session-cache-hit-share.claude-code', period: '2026-W45', value: 0.8, n: 2, num: 160, den: 200, unit: 'share', missing: ['pi', 'router-db'] }, { id: 'session-cache-hit-share.opencode', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['pi', 'opencode-db'] }, { id: 'session-cache-hit-share.agy', period: '2026-W45', value: null, n: 0, unit: 'share', missing: ['pi', 'agy-data'] }] },
    { rows: POST, now: NOW, expected: [{ id: 'session-cache-hit-share.claude-code', period: '2026-W48', value: 0.8, n: 1, num: 80, den: 100, unit: 'share', missing: [] }, { id: 'session-cache-hit-share.opencode', period: '2026-W48', value: 0.8, n: 1, num: 80, den: 100, unit: 'share', missing: [] }, { id: 'session-cache-hit-share.agy', period: '2026-W48', value: 0.8, n: 1, num: 80, den: 100, unit: 'share', missing: ['cost-estimated'] }] }],
};
