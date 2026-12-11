import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmp, mkput, mkrepo } from '../../../testkit.mjs';
import { today } from '../../../infra/time.mjs';
import { appendRows, readHistory } from '../../../entity/audit-history.mjs';
import { isoWeek } from '../../../entity/period.mjs';
import { checkRow } from '../../../entity/audit-kinds.mjs';

const put = mkput(0);
const DAY = 864e5;
const NOW = new Date(`${today()}T12:00:00`).getTime();
const PAST_MS = NOW - 10 * DAY;
const PAST = new Date(PAST_MS).toISOString();
const PAST_WEEK = isoWeek(new Date(PAST_MS));
const NOW_ISO = new Date(NOW).toISOString();

const claudeDir = tmp();
const routerDbPath = join(tmp(), 'router.sqlite');
const opencodeDbPath = join(tmp(), 'opencode.db');
const agyDir = tmp();
const tmpRepo = mkrepo('proj-tmp');

process.env.CLAUDE_CONFIG_DIR = claudeDir;
process.env.SA_ROUTER_DB = routerDbPath;
process.env.BANK_OPENCODE_DB = opencodeDbPath;
process.env.BANK_AGY_DIR = agyDir;

const { default: collector } = await import('./session-cost.mjs');

function stageRouterDb() {
  const h = new DatabaseSync(routerDbPath);
  h.exec('CREATE TABLE usageHistory (timestamp TEXT, provider TEXT, model TEXT, promptTokens INTEGER, completionTokens INTEGER, cost REAL, tokens TEXT)');
  const ins = h.prepare('INSERT INTO usageHistory VALUES (?, ?, ?, ?, ?, ?, ?)');
  ins.run(PAST, 'ant', 'claude-sonnet', 900, 25, 0.4, JSON.stringify({ cached_tokens: 800 }));
  ins.run(PAST, 'ant', 'claude-haiku', 20, 15, 0.1, '{}');
  h.close();
}

function stageClaudeTranscripts() {
  const proj = '/Users/example/proj-alpha';
  /**
   * @param {string} sid
   * @param {string} ts
   * @param {string} [cwd]
   */
  const user = (sid, ts, cwd = proj) => JSON.stringify({ type: 'user', sessionId: sid, cwd, timestamp: ts, message: { role: 'user', content: 'work' } });
  /**
   * @param {string} id
   * @param {string} ts
   * @param {string} model
   * @param {number} out
   * @param {number} [inp]
   * @param {number} [cr]
   * @param {number} [cw]
   */
  const assistant = (id, ts, model, out, inp = 100, cr = 800, cw = 50) => JSON.stringify({
    type: 'assistant',
    timestamp: ts,
    message: { id, model, usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: cr, cache_creation_input_tokens: cw }, content: [] },
  });

  put(claudeDir, 'projects/-proj-alpha/cc-sess-1.jsonl', [
    user('cc-sess-1', PAST),
    assistant('m1', PAST, 'claude-sonnet-4-5', 5, 100, 800, 50),
    assistant('m1', PAST, 'claude-sonnet-4-5', 25, 100, 800, 50),
    assistant('m2', PAST, 'claude-sonnet-4-5', 40, 10, 0, 0),
  ].join('\n') + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-sess-1/subagents/agent-sub1.jsonl', assistant('s1', PAST, 'claude-haiku-4-5', 15, 20, 0, 0) + '\n');
  put(claudeDir, 'projects/-proj-alpha/cc-sess-1/subagents/agent-sub1.meta.json', JSON.stringify({ agentType: 'Explore', model: 'claude-haiku-4-5' }));

  put(claudeDir, 'projects/-proj-alpha/cc-cur.jsonl', [user('cc-cur', NOW_ISO), assistant('mc', NOW_ISO, 'claude-sonnet-4-5', 10)].join('\n') + '\n');
  put(claudeDir, 'projects/-tmp/cc-tmp.jsonl', [user('cc-tmp', PAST, tmpRepo), assistant('mt', PAST, 'claude-sonnet-4-5', 10)].join('\n') + '\n');
}

function stageOpencodeDb() {
  const h = new DatabaseSync(opencodeDbPath);
  h.exec('CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, directory TEXT, agent TEXT, model TEXT, cost REAL, tokens_input INTEGER, tokens_output INTEGER, tokens_cache_read INTEGER, tokens_cache_write INTEGER, time_created INTEGER, time_updated INTEGER)');
  h.exec('CREATE TABLE session_message (session_id TEXT, seq INTEGER, type TEXT, time_created INTEGER, data TEXT)');
  const insS = h.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const insM = h.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)');
  const proj = '/Users/example/proj-beta';
  const modelJson = JSON.stringify({ id: 'gpt-5', providerID: 'openai' });

  insS.run('ses_oc_parent', null, proj, 'build', modelJson, 1.25, 100, 50, 200, 10, PAST_MS, NOW);
  insS.run('ses_oc_child', 'ses_oc_parent', proj, 'explore', modelJson, 0.25, 10, 5, 0, 0, NOW, NOW);
  insS.run('ses_oc_cur', null, proj, 'build', modelJson, 0.5, 10, 5, 0, 0, NOW, NOW);
  insS.run('ses_oc_tmp', null, tmpRepo, 'build', modelJson, 0.5, 10, 5, 0, 0, PAST_MS, PAST_MS);

  insM.run('ses_oc_parent', 1, 'user', PAST_MS - 1000, '{}');
  insM.run('ses_oc_parent', 2, 'assistant', PAST_MS, '{}');
  insM.run('ses_oc_parent', 3, 'system', NOW, '{}');
  insM.run('ses_oc_child', 1, 'assistant', NOW, '{}');
  insM.run('ses_oc_cur', 1, 'assistant', NOW, '{}');
  insM.run('ses_oc_tmp', 1, 'assistant', PAST_MS, '{}');
  h.close();
}

function stageAgyStore() {
  const brain = join(agyDir, 'brain');
  mkdirSync(brain, { recursive: true });
  const h = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  h.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, parent_conversation_id TEXT, agent_name TEXT)');
  const ins = h.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)');
  const projHref = pathToFileURL('/Users/example/proj-gamma').href;

  ins.run('agy-parent', JSON.stringify([projHref]), null, 'planner');
  ins.run('agy-child', JSON.stringify([projHref]), 'agy-parent', null);
  ins.run('agy-cur', JSON.stringify([projHref]), null, 'planner');
  ins.run('agy-unknown-model', JSON.stringify([projHref]), null, null);
  ins.run('agy-tmp', JSON.stringify([pathToFileURL(tmpRepo).href]), null, 'planner');
  h.close();

  /**
   * @param {string} id
   * @param {Array<Record<string, unknown>>} steps
   */
  const writeTranscript = (id, steps) => {
    const dir = join(brain, id, '.system_generated', 'logs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'transcript_full.jsonl'), steps.map(s => JSON.stringify(s)).join('\n') + '\n');
  };

  writeTranscript('agy-parent', [
    { type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: PAST, model: 'gemini-4-neon-high', input_tokens: 100, cache_read_tokens: 800, output_tokens: 20 },
    { type: 'CHECKPOINT', source: 'SYSTEM', created_at: PAST, input_tokens: 10, cache_read_tokens: 0, output_tokens: 5 },
  ]);
  writeTranscript('agy-child', [
    { type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: NOW_ISO, model: 'gemini-4-hydrogen-high', input_tokens: 1000, cache_read_tokens: 0, output_tokens: 0 },
  ]);
  writeTranscript('agy-cur', [
    { type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: NOW_ISO, model: 'gemini-4-neon-high', input_tokens: 10, cache_read_tokens: 0, output_tokens: 5 },
  ]);
  writeTranscript('agy-unknown-model', [
    { type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: PAST, model: 'unpriced-model-x', input_tokens: 50, cache_read_tokens: 0, output_tokens: 5 },
  ]);
  writeTranscript('agy-tmp', [
    { type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: PAST, model: 'gemini-4-neon-high', input_tokens: 10, cache_read_tokens: 0, output_tokens: 5 },
  ]);
}

stageRouterDb();
stageClaudeTranscripts();
stageOpencodeDb();
stageAgyStore();

test('session-cost collect(): reads raw claude-code, opencode, and agy stores, respects ctx.bank for skipTmp, and dedupes against history', async () => {
  const nonTmpBank = '/nonexistent/real-bank';
  const rows = await collector.collect({ bank: nonTmpBank, now: NOW, history: [] });

  assert.equal(rows.length, 7);
  for (const { kind, week, ...fields } of rows) {
    assert.equal(kind, 'session-cost');
    assert.equal(week, PAST_WEEK);
    assert.deepEqual(checkRow('session-cost', JSON.parse(JSON.stringify(fields))), []);
  }

  const byKey = new Map(rows.map(r => [`${r.platform}|${r.session}|${r.agent ?? ''}`, r]));

  const ccMain = byKey.get('claude-code|cc-sess-1|main');
  assert.ok(ccMain);
  assert.equal(ccMain.cost, 0.4);
  assert.equal(ccMain.unmatched, 1);
  assert.equal(ccMain.model, 'ant/claude-sonnet');
  assert.deepEqual(ccMain.tokens, { in: 110, out: 65, cacheRead: 800, cacheWrite: 50 });

  const ccSub = byKey.get('claude-code|cc-sess-1|Explore');
  assert.ok(ccSub);
  assert.equal(ccSub.cost, 0.1);
  assert.equal(ccSub.unmatched, 0);
  assert.equal(ccSub.model, 'ant/claude-haiku');
  assert.deepEqual(ccSub.tokens, { in: 20, out: 15, cacheRead: 0, cacheWrite: 0 });

  const ocParent = byKey.get('opencode|ses_oc_parent|build');
  assert.ok(ocParent);
  assert.equal(ocParent.parent, null);
  assert.equal(ocParent.model, 'openai/gpt-5');
  assert.equal(ocParent.cost, 1.25);
  assert.deepEqual(ocParent.tokens, { in: 100, out: 50, cacheRead: 200, cacheWrite: 10 });

  const ocChild = byKey.get('opencode|ses_oc_child|explore');
  assert.ok(ocChild);
  assert.equal(ocChild.parent, 'ses_oc_parent');
  assert.equal(ocChild.cost, 0.25);

  const agyParent = byKey.get('agy|agy-parent|planner');
  assert.ok(agyParent);
  assert.equal(agyParent.costEstimated, true);
  assert.ok(Math.abs(/** @type {number} */ (agyParent.cost) - 0.000825) < 1e-12);
  assert.deepEqual(agyParent.tokens, { in: 110, out: 25, cacheRead: 800, cacheWrite: 0 });

  const agyChild = byKey.get('agy|agy-child|');
  assert.ok(agyChild);
  assert.equal(agyChild.parent, 'agy-parent');
  assert.ok(Math.abs(/** @type {number} */ (agyChild.cost) - 0.0015) < 1e-12);

  const agyUnknown = byKey.get('agy|agy-unknown-model|');
  assert.ok(agyUnknown);
  assert.equal(agyUnknown.costEstimated, true);
  assert.equal(agyUnknown.cost, null);

  assert.equal(byKey.has('claude-code|cc-cur|main'), false);
  assert.equal(byKey.has('claude-code|cc-tmp|main'), false);
  assert.equal(byKey.has('opencode|ses_oc_cur|build'), false);
  assert.equal(byKey.has('opencode|ses_oc_tmp|build'), false);
  assert.equal(byKey.has('agy|agy-cur|planner'), false);
  assert.equal(byKey.has('agy|agy-tmp|planner'), false);

  const tmpBank = tmp();
  const tmpRows = await collector.collect({ bank: tmpBank, now: NOW, history: [] });
  const tmpByKey = new Map(tmpRows.map(r => [`${r.platform}|${r.session}|${r.agent ?? ''}`, r]));
  assert.equal(tmpRows.length, 10, 'ctx.bank under /tmp keeps tmp-dir sessions across all 3 platforms');
  const ccTmp = tmpByKey.get('claude-code|cc-tmp|main');
  assert.ok(ccTmp);
  assert.equal(ccTmp.project, 'proj-tmp');
  const ocTmp = tmpByKey.get('opencode|ses_oc_tmp|build');
  assert.ok(ocTmp);
  assert.equal(ocTmp.project, 'proj-tmp');
  const agyTmp = tmpByKey.get('agy|agy-tmp|planner');
  assert.ok(agyTmp);
  assert.equal(agyTmp.project, 'proj-tmp');

  appendRows(tmpBank, tmpRows, new Date(NOW));
  const history = readHistory(tmpBank);
  assert.deepEqual(await collector.collect({ bank: tmpBank, now: NOW, history }), []);
});
