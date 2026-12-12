import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tmp, mkput } from '../../../testkit.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';

const put = mkput(0);
const claudeDir = tmp();
const opencodeDbPath = join(tmp(), 'opencode.db');
const agyDir = tmp();
process.env.CLAUDE_CONFIG_DIR = claudeDir;
process.env.BANK_OPENCODE_DB = opencodeDbPath;
process.env.BANK_AGY_DIR = agyDir;

const { default: collector, sessionTotals, costliestPerWeek } = await import('./context-turns.mjs');

const W48 = '2026-11-26';
const W47 = '2026-11-19';
const ts = '2026-11-26T10:00:00.000Z';

/** @param {string} id @param {number} input @param {number} read @param {number} write */
const call = (id, input, read, write) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage: { input_tokens: input, output_tokens: 7, cache_read_input_tokens: read, cache_creation_input_tokens: write } } });
const boundary = JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: ts });

put(claudeDir, 'projects/-proj/c-big.jsonl', [call('a', 10, 90, 0), call('b', 20, 180, 0), boundary, call('c', 10, 0, 40), call('d', 10, 40, 10)].join('\n') + '\n');
put(claudeDir, 'projects/-proj/c-big/subagents/agent-x.jsonl', call('s', 999, 999, 999) + '\n');
put(claudeDir, 'projects/-proj/c-unpriced.jsonl', call('u', 1, 2, 3) + '\n');
put(claudeDir, 'projects/-proj/old-1.jsonl', call('o', 5, 5, 5) + '\n');

const oc = new DatabaseSync(opencodeDbPath);
oc.exec('CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, data TEXT)');
const ins = oc.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)');
ins.run('1', 'oc-mid', 1, 'assistant', 10, JSON.stringify({ tokens: { input: 100, cache: { read: 0, write: 0 } } }));
ins.run('2', 'oc-mid', 2, 'compaction', 20, JSON.stringify({ status: 'completed' }));
ins.run('4', 'oc-child', 1, 'assistant', 10, JSON.stringify({ tokens: { input: 7, cache: { read: 0, write: 0 } } }));
ins.run('3', 'oc-mid', 3, 'assistant', 30, JSON.stringify({ tokens: { input: 30, cache: { read: 0, write: 20 } } }));
oc.close();

const logs = join(agyDir, 'brain', 'agy-low', '.system_generated', 'logs');
mkdirSync(logs, { recursive: true });
writeFileSync(join(logs, 'transcript_full.jsonl'), [{ input_tokens: 10, cache_read_tokens: 0 }, { input_tokens: 10, cache_read_tokens: 30 }].map(s => JSON.stringify(s)).join('\n') + '\n');

/** @param {string} platform @param {string} session @param {string | null} agent @param {number | null} cost @param {string} day @param {number} [tokens] */
const costRow = (platform, session, agent, cost, day, tokens = 10) => ({
  kind: 'session-cost', day, platform, session, agent, model: null, project: 'p', directory: '/p', cost,
  tokens: { in: tokens, out: 0, cacheRead: 0, cacheWrite: 0 }, unmatched: 0,
});

const bank = tmp();
appendRows(bank, [
  costRow('claude-code', 'c-big', 'main', 5, W48),
  costRow('claude-code', 'c-big', 'Explore', 4, W48),
  costRow('opencode', 'oc-mid', 'build', 6, W48),
  costRow('agy', 'agy-low', null, 1, W48),
  costRow('claude-code', 'c-unpriced', 'main', null, W48, 1e6),
  costRow('claude-code', 'c-gone', 'main', 100, W48),
  costRow('claude-code', 'old-1', 'main', 2, W47),
]);

/** @param {number} top */
async function collectWith(top) {
  process.env.BANK_AUDIT_CONTEXT_TURNS_TOP_COUNT = String(top);
  try { return await collector.collect({ history: readHistory(bank) }); } finally { delete process.env.BANK_AUDIT_CONTEXT_TURNS_TOP_COUNT; }
}

test('context-turns collect(): per week the top N session roots by their own cost get one row per CLI with the context of every call and the call index of each compaction', async () => {
  const rows = await collectWith(4);
  assert.deepEqual(rows.map(r => `${r.platform}|${r.session}`).sort(), ['agy|agy-low', 'claude-code|c-big', 'claude-code|old-1', 'opencode|oc-mid'], 'c-gone ranks first but has no transcript; c-unpriced ranks after the priced sessions');
  const by = new Map(rows.map(r => [r.session, r]));
  assert.deepEqual(by.get('c-big'), { kind: 'context-turns', day: W48, platform: 'claude-code', session: 'c-big', cost: 5, context: [100, 200, 50, 60], compactions: [2] });
  assert.deepEqual(by.get('oc-mid'), { kind: 'context-turns', day: W48, platform: 'opencode', session: 'oc-mid', cost: 6, context: [100, 50], compactions: [1] });
  assert.deepEqual(by.get('agy-low'), { kind: 'context-turns', day: W48, platform: 'agy', session: 'agy-low', cost: 1, context: [10, 40], compactions: [] });
  assert.deepEqual(by.get('old-1'), { kind: 'context-turns', day: W47, platform: 'claude-code', session: 'old-1', cost: 2, context: [15], compactions: [] });
  for (const { kind, ...fields } of rows) assert.deepEqual(checkRow(kind, fields), []);
});

test('context-turns collect(): a re-run writes nothing new, and a larger N adds only the sessions it newly reaches', async () => {
  const first = await collectWith(4);
  appendRows(bank, first);
  assert.deepEqual(await collectWith(4), []);
  const more = await collectWith(5);
  assert.deepEqual(more.map(r => r.session), ['c-unpriced']);
  assert.deepEqual(more[0].context, [6]);
  assert.equal(more[0].cost, null);
});

test('context-turns: each session unit keeps its own cost, a claude-code child has no series of its own, unpriced sessions rank after priced ones', () => {
  const history = [
    { ...costRow('claude-code', 's1', 'main', 1, W48, 5), week: '2026-W48', key: 'claude-code|s1|main' },
    { ...costRow('claude-code', 's1', 'Explore', 1.5, W48, 5), week: '2026-W48', key: 'claude-code|s1|Explore' },
    { ...costRow('agy', 's2', null, null, W48, 50), week: '2026-W48', key: 'agy|s2' },
    { ...costRow('agy', 's3', null, null, W48, 80), week: '2026-W48', key: 'agy|s3' },
    { ...costRow('opencode', 's4', 'x', 2, W48, 1), week: '2026-W48', key: 'opencode|s4' },
  ].map(r => ({ ...r, kind: 'session-cost' }));
  const totals = sessionTotals(history);
  assert.deepEqual(totals.filter(t => t.session === 's1').map(t => [t.agent, t.ownSeries, t.cost]), [['main', true, 1], ['Explore', false, 1.5]]);
  assert.deepEqual(costliestPerWeek(totals.filter(t => t.ownSeries), 3).map(t => t.session), ['s4', 's1', 's3']);
});

test('context-turns collect(): an opencode child session has its own series and ranks among the costliest, a claude-code child does not', async () => {
  const childBank = tmp();
  const rank = (/** @type {Record<string, any>} */ r) => ({ ...r, week: '2026-W48' });
  appendRows(childBank, [
    rank(costRow('claude-code', 'c-big', 'Explore', 90, W48)),
    rank({ ...costRow('opencode', 'oc-child', 'build', 50, W48), parent: 'oc-mid' }),
    rank(costRow('opencode', 'oc-mid', 'build', 6, W48)),
  ]);
  process.env.BANK_AUDIT_CONTEXT_TURNS_TOP_COUNT = '1';
  try {
    const rows = await collector.collect({ history: readHistory(childBank) });
    assert.deepEqual(rows.map(r => `${r.platform}|${r.session}`), ['opencode|oc-child']);
  } finally { delete process.env.BANK_AUDIT_CONTEXT_TURNS_TOP_COUNT; }
});
