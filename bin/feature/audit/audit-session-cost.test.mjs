import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmp, mkput } from '../../testkit.mjs';
import { today } from '../../infra/time.mjs';
import { appendRows, readHistory, HISTORY_REL } from '../../entity/audit-history.mjs';
import { KIND_TABLE } from '../../entity/audit-kinds.mjs';
import { isoWeek, dayOf } from '../../entity/period.mjs';
import { sessionCostRows } from './audit-session-cost.mjs';
import sessionCostCollector, { freshRows } from './collect/session-cost.mjs';

process.env.CLAUDE_CONFIG_DIR = tmp();
process.env.BANK_OPENCODE_DB = join(tmp(), 'absent.db');
process.env.BANK_AGY_DIR = join(tmp(), 'absent-agy');
const put = mkput(0);
const DAY = 864e5, NOW = new Date(today() + 'T12:00:00').getTime();
const PAST = new Date(NOW - 10 * DAY).toISOString(), PAST_WEEK = isoWeek(new Date(PAST));
const OLD = new Date(NOW - 30 * DAY).toISOString(), OLD_WEEK = isoWeek(new Date(OLD));
const none = join(tmp(), 'absent.db');

const full = (/** @type {Record<string, unknown>} */ r, /** @type {string} */ week) => ({ kind: 'session-cost', week, agent: 'main', model: '', project: '', directory: '', unmatched: 0, ...r });
/** Writes the rows as history lines (a row with a `day` as v2, one without as a legacy v1 week row) and runs one measure over them. */
async function measured(/** @type {Record<string, unknown>[]} */ rows, /** @type {string} */ id, now = NOW) {
  const { runMeasures } = await import('./measure-run.mjs'), bank = tmp(), file = join(bank, HISTORY_REL);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, rows.map(row => {
    const f = /** @type {Record<string, any>} */ (full(row, /** @type {string} */ (row.week)));
    delete f.v; delete f.key; delete f.at;
    return JSON.stringify({ v: f.day ? 2 : 1, ...f, key: KIND_TABLE['session-cost'].key(f), at: new Date(now).toISOString() });
  }).join('\n') + '\n');
  return new Map((await runMeasures({ bank, now, ids: [id] })).results.map(r => [`${r.id}|${r.period}`, r]));
}

const call = (/** @type {string} */ id, /** @type {string} */ ts, /** @type {number} */ out, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, model: 'claude-x', usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 80, cache_creation_input_tokens: 10, ...extra }, content: [] } });
const user = (/** @type {string} */ id, /** @type {string} */ ts) => JSON.stringify({ type: 'user', sessionId: id, cwd: '/nowhere', timestamp: ts, message: { role: 'user', content: 'go' } });

function routerDb(/** @type {Array<{ ts: string, out: number, cost: number }>} */ rows) {
  const f = join(tmp(), 'data.sqlite'), h = new DatabaseSync(f);
  h.exec('create table usageHistory (timestamp text, provider text, model text, promptTokens integer, completionTokens integer, cost real, tokens text)');
  const ins = h.prepare('insert into usageHistory values (?,?,?,?,?,?,?)');
  for (const r of rows) ins.run(r.ts, 'p', 'm', 100, r.out, r.cost, '{}');
  h.close();
  return f;
}

function ocDb(/** @type {Array<{ id: string, cost: number, at: number, agent?: string }>} */ rows) {
  const f = join(tmp(), 'opencode.db'), h = new DatabaseSync(f);
  h.exec('create table session_v2 (id text primary key, parent_id text, directory text, agent text, model text, cost real, tokens_input integer, tokens_output integer, tokens_cache_read integer, tokens_cache_write integer, time_created integer, time_updated integer)');
  const ins = h.prepare('insert into session_v2 values (?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const r of rows) ins.run(r.id, null, '/nowhere', r.agent ?? null, JSON.stringify({ id: 'm1', providerID: 'pv' }), r.cost, 5, 6, 7, 8, r.at, r.at);
  h.close();
  return f;
}

function ocMsgDb(/** @type {Array<{ id: string, parent?: string, agent?: string, cost?: number, created?: number, updated?: number, at?: number }>} */ sessions, /** @type {Array<{ session: string, type: string, at: number }>} */ messages = []) {
  const f = join(tmp(), 'opencode.db'), h = new DatabaseSync(f);
  h.exec('create table session_v2 (id text primary key, parent_id text, directory text, agent text, model text, cost real, tokens_input integer, tokens_output integer, tokens_cache_read integer, tokens_cache_write integer, time_created integer, time_updated integer)');
  h.exec('create table session_message (session_id text, seq integer, type text, time_created integer, data text)');
  const insS = h.prepare('insert into session_v2 values (?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const r of sessions) insS.run(r.id, r.parent ?? null, '/nowhere', r.agent ?? null, JSON.stringify({ id: 'm1', providerID: 'pv' }), r.cost ?? 1, 5, 6, 7, 8, r.created ?? /** @type {number} */ (r.at), r.updated ?? /** @type {number} */ (r.at));
  const insM = h.prepare('insert into session_message values (?,?,?,?,?)');
  messages.forEach((m, i) => insM.run(m.session, i + 1, m.type, m.at, '{}'));
  h.close();
  return f;
}

function claudeRoot() {
  const root = tmp();
  put(root, 'p1/sess0001.jsonl', [user('sess0001', PAST), call('a', PAST, 11), call('b', PAST, 22)].join('\n') + '\n');
  put(root, 'p1/sess0001/subagents/agent-x1.jsonl', call('c', PAST, 33) + '\n');
  put(root, 'p1/sess0001/subagents/agent-x1.meta.json', JSON.stringify({ agentType: 'Explore', model: 'claude-y' }));
  put(root, 'p1/old00001.jsonl', [user('old00001', OLD), call('d', OLD, 44)].join('\n') + '\n');
  const recent = new Date(NOW).toISOString();
  put(root, 'p1/cur00001.jsonl', [user('cur00001', recent), call('e', recent, 55)].join('\n') + '\n');
  return root;
}

const args = (o = {}) => ({ bank: tmp(), now: NOW, routerDb: none, opencodeDb: none, agyDir: none, ...o });

test('session-cost claude-code: one row per session and agent, router cost summed, unmatched counted', async () => {
  const router = routerDb([{ ts: PAST, out: 11, cost: 0.5 }, { ts: PAST, out: 33, cost: 0.25 }]);
  const { rows, missing } = await sessionCostRows(args({ root: claudeRoot(), routerDb: router }));
  const mine = rows.filter(r => r.session === 'sess0001').sort((a, b) => /** @type {string} */ (a.agent).localeCompare(/** @type {string} */ (b.agent)));
  assert.deepEqual(mine.map(r => [r.platform, r.agent, r.cost, r.unmatched, r.week]), [['claude-code', 'Explore', 0.25, 0, PAST_WEEK], ['claude-code', 'main', 0.5, 1, PAST_WEEK]]);
  assert.deepEqual(mine[1].tokens, { in: 20, out: 33, cacheRead: 160, cacheWrite: 20 });
  assert.deepEqual([mine[0].directory, mine[1].directory, mine[1].project], ['/nowhere', '/nowhere', ''], 'the cwd is kept when no git project resolves');
  assert.ok(missing.includes('opencode-db'));
});

test('session-cost: only ended weeks; the current week and the clock week of a fresh session are absent', async () => {
  const { rows } = await sessionCostRows(args({ root: claudeRoot() }));
  assert.ok(rows.some(r => r.session === 'old00001' && r.week === OLD_WEEK), 'old ended week backfilled');
  assert.ok(!rows.some(r => r.session === 'cur00001'), 'a session of the current week is not written yet');
});

test('session-cost: router DB absent gives null cost and a missing note, rows still written', async () => {
  const { rows, missing } = await sessionCostRows(args({ root: claudeRoot() }));
  const r = rows.find(x => x.session === 'sess0001' && x.agent === 'main');
  assert.ok(r);
  assert.equal(r.cost, null);
  assert.equal(r.unmatched, 2);
  assert.ok(missing.includes('router-db'));
});

test('session-cost opencode: one row per session from session_v2, ended weeks only', async () => {
  const db = ocDb([{ id: 'ses_old', cost: 1.5, at: Date.parse(PAST), agent: 'build' }, { id: 'ses_new', cost: 2, at: NOW }]);
  const { rows, missing } = await sessionCostRows(args({ root: join(tmp(), 'none'), opencodeDb: db }));
  const oc = rows.filter(r => r.platform === 'opencode');
  assert.equal(oc.length, 1);
  assert.deepEqual([oc[0].session, oc[0].agent, oc[0].model, oc[0].cost, oc[0].week], ['ses_old', 'build', 'pv/m1', 1.5, PAST_WEEK]);
  assert.deepEqual(oc[0].tokens, { in: 5, out: 6, cacheRead: 7, cacheWrite: 8 });
  assert.deepEqual([oc[0].directory, oc[0].project], ['/nowhere', ''], 'the cwd is kept when no git project resolves');
  assert.ok(!missing.includes('opencode-db'));
});

test('session-cost: all sources absent fail open with no rows', async () => {
  const r = await sessionCostRows(args({ root: join(tmp(), 'none') }));
  assert.deepEqual(r.rows, []);
  assert.deepEqual(r.missing.sort(), ['agy-data', 'opencode-db']);
});

test('session-cost history: keys per platform, a rerun appends nothing', async () => {
  const db = ocDb([{ id: 'ses_old', cost: 1, at: Date.parse(PAST) }]);
  const { rows } = await sessionCostRows(args({ root: claudeRoot(), opencodeDb: db }));
  const bank = tmp();
  appendRows(bank, rows, new Date(NOW));
  const keys = readHistory(bank).filter(r => r.kind === 'session-cost').map(r => r.key);
  assert.ok(keys.includes('claude-code|sess0001|main'));
  assert.ok(keys.includes('opencode|ses_old'));
  assert.equal(appendRows(bank, rows, new Date(NOW)).length, 0);
});

test('session measures: split by platform, one result per ended week, pi named missing through 2026-W47 only', async () => {
  const preWeek = '2026-W45', cutoffWeek = '2026-W47', postWeek = '2026-W48';
  const tok = { in: 10, out: 1, cacheRead: 80, cacheWrite: 10 };
  const mk = (/** @type {string} */ platform, /** @type {string} */ session, /** @type {number} */ cost, week = preWeek) => ({ platform, session, week, cost, tokens: tok });
  const rows = [
    mk('claude-code', 's1', 1, preWeek), { ...mk('claude-code', 's1', 2, preWeek), agent: 'Explore' }, mk('claude-code', 's2', 3, preWeek),
    mk('claude-code', 's3', 5, cutoffWeek),
    mk('claude-code', 's4', 4, postWeek),
  ];
  const get = async (/** @type {string} */ id, /** @type {string} */ pf, week = preWeek) => /** @type {NonNullable<ReturnType<Awaited<ReturnType<typeof measured>>['get']>>} */ ((await measured(rows, id)).get(`${id}.${pf}|${week}`));
  assert.equal((await get('session-cost-usd-per-week', 'claude-code')).value, 6);
  assert.equal((await get('sessions-per-week', 'claude-code')).value, 2);
  assert.equal((await get('session-cache-hit-share', 'claude-code')).value, 0.8);
  const none = await get('sessions-per-week', 'opencode', preWeek);
  assert.deepEqual([none.value, none.n, none.missing], [null, 0, ['pi', 'opencode-db']], 'pre-removal week keeps pi in missing');
  assert.deepEqual((await get('sessions-per-week', 'claude-code', preWeek)).missing, ['pi']);
  assert.deepEqual((await get('sessions-per-week', 'claude-code', cutoffWeek)).missing, ['pi'], 'inclusive cutoff week 2026-W47 keeps pi');
  assert.deepEqual((await get('sessions-per-week', 'opencode', cutoffWeek)).missing, ['pi', 'opencode-db']);
  assert.deepEqual((await get('sessions-per-week', 'claude-code', postWeek)).missing, []);
  assert.deepEqual((await get('sessions-per-week', 'opencode', postWeek)).missing, ['opencode-db']);
});

test('session-cost opencode: a row keeps parent; a parent with two children counts as one session', async () => {
  const f = join(tmp(), 'opencode.db'), h = new DatabaseSync(f);
  h.exec('create table session_v2 (id text primary key, parent_id text, directory text, agent text, model text, cost real, tokens_input integer, tokens_output integer, tokens_cache_read integer, tokens_cache_write integer, time_created integer, time_updated integer)');
  const at = Date.parse(PAST);
  for (const [id, parent] of [['ses_p', null], ['ses_c1', 'ses_p'], ['ses_c2', 'ses_p']]) h.prepare('insert into session_v2 values (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, parent, '/nowhere', 'build', '{}', 1, 1, 1, 1, 1, at, at);
  h.close();
  const sessionCost = await sessionCostRows(args({ root: join(tmp(), 'none'), opencodeDb: f }));
  assert.deepEqual(sessionCost.rows.map(r => [r.session, /** @type {{ parent?: string | null }} */ (r).parent]).sort(), [['ses_c1', 'ses_p'], ['ses_c2', 'ses_p'], ['ses_p', null]]);
  const out = await measured(sessionCost.rows, 'sessions-per-week');
  const v = out.get(`sessions-per-week.opencode|${dayOf(Date.parse(PAST))}`);
  assert.ok(v);
  assert.equal(v.value, 1);
});

test('session-cost claude-code: two subagents of one agentType give one row', async () => {
  const root = tmp();
  put(root, 'p1/sess0002.jsonl', [user('sess0002', PAST), call('a', PAST, 11)].join('\n') + '\n');
  for (const n of ['x1', 'x2']) {
    put(root, `p1/sess0002/subagents/agent-${n}.jsonl`, call(n, PAST, 33) + '\n');
    put(root, `p1/sess0002/subagents/agent-${n}.meta.json`, JSON.stringify({ agentType: 'Explore' }));
  }
  const { rows } = await sessionCostRows(args({ root }));
  const mine = rows.filter(r => r.session === 'sess0002');
  assert.deepEqual(mine.map(r => r.agent).sort(), ['Explore', 'main']);
  const exp = mine.find(r => r.agent === 'Explore');
  assert.ok(exp);
  assert.equal(exp.tokens.out, 66);
});

test('session measures: null cost of a row is left out of the cost sum and names the router DB missing', async () => {
  const week = isoWeek(new Date(NOW - 7 * DAY)), tok = { in: 1, out: 1, cacheRead: 1, cacheWrite: 1 };
  const out = await measured([{ platform: 'claude-code', session: 's1', week, cost: null, tokens: tok }, { platform: 'claude-code', session: 's2', week, cost: 2, tokens: tok }], 'session-cost-usd-per-week');
  const r = out.get(`session-cost-usd-per-week.claude-code|${week}`);
  assert.ok(r);
  assert.equal(r.value, 2);
  assert.ok(/** @type {string[]} */ (r.missing).includes('router-db'));
});

test('session-cost: a session whose last call is in the current week is not written yet', async () => {
  const root = tmp(), now = new Date(NOW), cur = isoWeek(now);
  assert.equal(isoWeek(new Date(PAST)) < cur, true);
  put(root, 'p1/span0001.jsonl', [user('span0001', PAST), call('a', PAST, 11), call('b', new Date(NOW).toISOString(), 22)].join('\n') + '\n');
  const { rows } = await sessionCostRows(args({ root }));
  assert.ok(!rows.some(r => r.session === 'span0001'), 'a session crossing into the current week waits');
});

test('session-cost: a session spanning two ended weeks is a row of the week of its last call, and that week\'s measure counts it', async () => {
  const first = new Date(NOW - 17 * DAY).toISOString(), last = new Date(NOW - 10 * DAY).toISOString(), lastWeek = isoWeek(new Date(last));
  assert.notEqual(isoWeek(new Date(first)), lastWeek);
  const root = tmp(); put(root, 'p1/span0002.jsonl', [user('span0002', first), call('a', first, 11), call('b', last, 22)].join('\n') + '\n');
  const router = routerDb([{ ts: first, out: 11, cost: 1 }, { ts: last, out: 22, cost: 2 }]);
  const db = ocDb([{ id: 'ses_span', cost: 3, at: Date.parse(first) }]);
  const h = new DatabaseSync(db); h.prepare('update session_v2 set time_updated = ? where id = ?').run(Date.parse(last), 'ses_span'); h.close();
  const sessionCost = await sessionCostRows(args({ root, routerDb: router, opencodeDb: db }));
  assert.deepEqual(sessionCost.rows.filter(r => r.session.endsWith('span0002') || r.session === 'ses_span').map(r => [r.platform, r.week, r.cost]).sort(), [['claude-code', lastWeek, 3], ['opencode', lastWeek, 3]]);
  const out = await measured(sessionCost.rows, 'sessions-per-week', Date.parse(last) + 7 * DAY);
  assert.deepEqual(['claude-code', 'opencode'].map(pf => (/** @type {{ value: number | null }} */ (out.get(`sessions-per-week.${pf}|${dayOf(Date.parse(last))}`))).value), [1, 1]);
});

test('session-cost history: a session resumed in a later ended week keeps one row per platform, not a second one with its cumulative totals', async () => {
  const first = new Date(NOW - 17 * DAY).toISOString(), later = new Date(NOW - 10 * DAY).toISOString(), root = tmp(), f = 'p1/resu0001.jsonl';
  put(root, f, [user('resu0001', first), call('a', first, 11)].join('\n') + '\n');
  const db = ocDb([{ id: 'ses_r', cost: 1, at: Date.parse(first) }]);
  const bank = tmp(), at = new Date(NOW - 8 * DAY);
  appendRows(bank, (await sessionCostRows(args({ root, opencodeDb: db, now: NOW - 8 * DAY }))).rows, at);
  put(root, f, [user('resu0001', first), call('a', first, 11), call('b', later, 22)].join('\n') + '\n');
  const h = new DatabaseSync(db); h.prepare('update session_v2 set time_updated = ?, cost = 2 where id = ?').run(Date.parse(later), 'ses_r'); h.close();
  appendRows(bank, (await sessionCostRows(args({ root, opencodeDb: db }))).rows, new Date(NOW));
  const mine = readHistory(bank).filter(r => r.kind === 'session-cost' && (r.session === 'resu0001' || r.session === 'ses_r'));
  assert.equal(mine.length, 2, 'one row per platform, not one per week');
  assert.deepEqual(mine.map(r => [r.platform, r.tokens.out, r.cost]).sort(), [['claude-code', 11, null], ['opencode', 6, 1]], 'the row written first stays: the later call is not counted twice');
});

test('session measures: a session resumed in a later ended week is counted once, from its first row, not again with its running totals', async () => {
  const w44 = new Date(NOW - 24 * DAY).toISOString(), w45 = new Date(NOW - 17 * DAY).toISOString(), root = tmp(), f = 'p1/resu0002.jsonl';
  put(root, f, [user('resu0002', w44), call('a', w44, 11)].join('\n') + '\n');
  const router = routerDb([{ ts: w44, out: 11, cost: 1 }, { ts: w45, out: 22, cost: 4 }]);
  const bank = tmp(), first = await sessionCostRows(args({ root, routerDb: router, now: NOW - 17 * DAY }));
  appendRows(bank, freshRows(first.rows, readHistory(bank)), new Date(NOW - 17 * DAY));
  put(root, f, [user('resu0002', w44), call('a', w44, 11), call('b', w45, 22)].join('\n') + '\n');
  const next = await sessionCostRows(args({ root, routerDb: router, now: NOW - 10 * DAY }));
  assert.equal(freshRows(next.rows, readHistory(bank)).length, 0, 'the written row is not replaced');
  const out = await measured(readHistory(bank).filter(r => r.kind === 'session-cost'), 'session-cost-usd-per-week');
  assert.deepEqual([...out.values()].filter(r => r.id.endsWith('claude-code')).map(r => [r.period, r.value]), [[dayOf(Date.parse(w44)), 1]], 'the later week does not count the session again');
});

test('session-cost opencode: week comes from last user/assistant message, not time_updated, with fallback when no messages', async () => {
  const w47 = Date.parse('2026-11-18T12:00:00Z'), w48 = Date.parse('2026-11-25T12:00:00Z'), w49 = Date.parse('2026-12-01T12:00:00Z');
  const db = ocMsgDb(
    [
      { id: 'ses_msg', created: w47, updated: w48 },
      { id: 'ses_nomsg', created: w47, updated: w48 },
      { id: 'ses_cur_upd', created: w48, updated: w49 },
    ],
    [
      { session: 'ses_msg', type: 'user', at: w47 },
      { session: 'ses_msg', type: 'assistant', at: w47 + 1000 },
      { session: 'ses_msg', type: 'system', at: w48 },
      { session: 'ses_cur_upd', type: 'assistant', at: w48 },
    ],
  );
  const { rows } = await sessionCostRows(args({ root: join(tmp(), 'none'), opencodeDb: db, now: w49 }));
  const byId = new Map(rows.map(r => [r.session, r.week]));
  assert.equal(byId.get('ses_msg'), '2026-W47', 'uses last user/assistant message week, ignoring later time_updated and system row');
  assert.equal(byId.get('ses_nomsg'), '2026-W48', 'falls back to time_updated when session has no user/assistant messages');
  assert.equal(byId.get('ses_cur_upd'), '2026-W48', 'ended-week filter uses last message week even when time_updated is in current week');
});

test('session-cost opencode: child sessions take root parent week, with cycle and missing-parent fallback', async () => {
  const w47 = Date.parse('2026-11-18T12:00:00Z'), w48 = Date.parse('2026-11-25T12:00:00Z'), w49 = Date.parse('2026-12-01T12:00:00Z');
  const db = ocMsgDb(
    [
      { id: 'ses_p', at: w47 },
      { id: 'ses_c', parent: 'ses_p', at: w48 },
      { id: 'ses_gc', parent: 'ses_c', at: w49 },
      { id: 'ses_cur_p', at: w49 },
      { id: 'ses_cur_c', parent: 'ses_cur_p', at: w48 },
      { id: 'ses_orphan', parent: 'ses_missing', at: w47 },
      { id: 'ses_cyc1', parent: 'ses_cyc2', at: w47 },
      { id: 'ses_cyc2', parent: 'ses_cyc1', at: w48 },
    ],
    [
      { session: 'ses_p', type: 'assistant', at: w47 },
      { session: 'ses_c', type: 'assistant', at: w48 },
      { session: 'ses_gc', type: 'assistant', at: w49 },
      { session: 'ses_cur_p', type: 'assistant', at: w49 },
      { session: 'ses_cur_c', type: 'assistant', at: w48 },
      { session: 'ses_orphan', type: 'assistant', at: w47 },
      { session: 'ses_cyc1', type: 'assistant', at: w47 },
      { session: 'ses_cyc2', type: 'assistant', at: w48 },
    ],
  );
  const { rows } = await sessionCostRows(args({ root: join(tmp(), 'none'), opencodeDb: db, now: w49 }));
  const byId = new Map(rows.map(r => [r.session, r.week]));
  assert.equal(byId.get('ses_p'), '2026-W47');
  assert.equal(byId.get('ses_c'), '2026-W47', 'child in W48 takes parent week W47');
  assert.equal(byId.get('ses_gc'), '2026-W47', 'grandchild in current week W49 takes root week W47 and passes ended-week filter');
  assert.equal(byId.has('ses_cur_p'), false);
  assert.equal(byId.has('ses_cur_c'), false, 'child in ended week W48 is excluded when parent is in current week W49');
  assert.equal(byId.get('ses_orphan'), '2026-W47', 'missing parent falls back to session own week');
  assert.equal(byId.get('ses_cyc1'), '2026-W47', 'cycle falls back to session own week');
  assert.equal(byId.get('ses_cyc2'), '2026-W48', 'cycle falls back to session own week');
});

test('session-cost claude-code: session split by agent type across two weeks is counted in both when collected per week', async () => {
  const w46 = '2026-11-11T12:00:00Z', w47 = '2026-11-18T12:00:00Z';
  const now47 = Date.parse('2026-11-19T12:00:00Z'), now48 = Date.parse('2026-11-26T12:00:00Z');
  const root = tmp(), bank = tmp();
  put(root, 'p1/split001.jsonl', [user('split001', w46), call('a', w46, 11)].join('\n') + '\n');
  const first = await sessionCostRows(args({ root, now: now47 }));
  appendRows(bank, freshRows(first.rows, readHistory(bank)), new Date(now47));
  put(root, 'p1/split001/subagents/agent-x1.jsonl', call('b', w47, 22) + '\n');
  put(root, 'p1/split001/subagents/agent-x1.meta.json', JSON.stringify({ agentType: 'Explore' }));
  const next = await sessionCostRows(args({ root, now: now48 }));
  appendRows(bank, freshRows(next.rows, readHistory(bank)), new Date(now48));
  const out = await measured(readHistory(bank).filter(r => r.kind === 'session-cost'), 'sessions-per-week', now48);
  const r46 = out.get('sessions-per-week.claude-code|2026-11-11');
  assert.ok(r46);
  assert.equal(r46.value, 1);
  const r47 = out.get('sessions-per-week.claude-code|2026-11-18');
  assert.ok(r47);
  assert.equal(r47.value, 1);
});

function agyStage(/** @type {Array<{ id: string, ts: string, agent?: string, parent?: string, dir?: string, model?: string }>} */ sessions) {
  const dir = tmp();
  const brain = join(dir, 'brain');
  mkdirSync(brain, { recursive: true });
  const h = new DatabaseSync(join(dir, 'conversation_summaries.db'));
  h.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text, agent_name text)');
  const ins = h.prepare('insert into conversation_summaries values (?,?,?,?)');
  for (const s of sessions) {
    ins.run(s.id, JSON.stringify([pathToFileURL(s.dir ?? '/nowhere').href]), s.parent ?? null, s.agent ?? null);
    const logDir = join(brain, s.id, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript_full.jsonl'), JSON.stringify({
      type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: s.ts, model: s.model ?? 'gemini-4-neon-high',
      input_tokens: 10, cache_read_tokens: 80, output_tokens: 5,
    }) + '\n');
  }
  h.close();
  return dir;
}

test('session-cost agy: ended weeks only, skipTmp, estimated cost, parent-week rule, key agy|<session>', async () => {
  const dir = agyStage([
    { id: 'agy_p', ts: PAST, agent: 'planner' },
    { id: 'agy_c', ts: new Date(NOW).toISOString(), parent: 'agy_p' },
    { id: 'agy_cur', ts: new Date(NOW).toISOString() },
    { id: 'agy_tmp', ts: PAST, dir: tmp() },
    { id: 'agy_unk', ts: PAST, model: 'unknown-model-x' },
  ]);
  const { rows, missing } = await sessionCostRows(args({ bank: '/Users/example/bank', root: join(tmp(), 'none'), agyDir: dir }));
  const agy = rows.filter(r => r.platform === 'agy').sort((a, b) => a.session.localeCompare(b.session));
  assert.deepEqual((/** @type {{ session: string, parent?: string | null, agent: string | null, costEstimated?: boolean, unmatched: number, week: string }[]} */ (agy)).map(r => [r.session, r.parent, r.agent, r.costEstimated, r.unmatched, r.week]), [
    ['agy_c', 'agy_p', null, true, 0, PAST_WEEK],
    ['agy_p', null, 'planner', true, 0, PAST_WEEK],
    ['agy_unk', null, null, true, 0, PAST_WEEK],
  ]);
  const agyP = agy.find(r => r.session === 'agy_p');
  assert.ok(agyP && agyP.cost !== null);
  assert.ok(Math.abs(agyP.cost - 0.000078) < 1e-12);
  const agyUnk = agy.find(r => r.session === 'agy_unk');
  assert.ok(agyUnk);
  assert.equal(agyUnk.cost, null);
  assert.ok(!missing.includes('agy-data'));
  const bank = tmp();
  appendRows(bank, agy, new Date(NOW));
  assert.deepEqual(readHistory(bank).map(r => r.key).sort(), ['agy|agy_c', 'agy|agy_p', 'agy|agy_unk']);
  assert.equal(freshRows(agy, readHistory(bank)).length, 0);
});

test('session-cost claude-code: a session the skipSession predicate names is not scanned', async () => {
  const { rows } = await sessionCostRows(args({ root: claudeRoot(), skipSession: (/** @type {string} */ sid) => sid === 'sess0001' }));
  assert.deepEqual([...new Set(rows.map(r => r.session))], ['old00001']);
});

test('session-cost collector skips claude-code sessions its kind already has in history, even for an unwritten agent', async () => {
  const cfgDir = tmp();
  put(cfgDir, 'projects/p1/sess0001.jsonl', [user('sess0001', PAST), call('a', PAST, 11)].join('\n') + '\n');
  put(cfgDir, 'projects/p1/sess0001/subagents/agent-x1.jsonl', call('c', PAST, 33) + '\n');
  put(cfgDir, 'projects/p1/sess0001/subagents/agent-x1.meta.json', JSON.stringify({ agentType: 'Explore', model: 'claude-y' }));
  put(cfgDir, 'projects/p1/old00001.jsonl', [user('old00001', OLD), call('d', OLD, 44)].join('\n') + '\n');
  const prev = { cfg: process.env.CLAUDE_CONFIG_DIR, router: process.env.SA_ROUTER_DB };
  process.env.CLAUDE_CONFIG_DIR = cfgDir;
  process.env.SA_ROUTER_DB = none;
  try {
    const recorded = { kind: 'session-cost', platform: 'claude-code', session: 'sess0001', agent: 'main', week: PAST_WEEK };
    const sessions = async (/** @type {Array<Record<string, unknown>>} */ history) => [...new Set((await sessionCostCollector.collect({ bank: tmp(), now: NOW, history })).map(r => r.session))].sort();
    assert.deepEqual(await sessions([recorded]), ['old00001']);
    assert.deepEqual(await sessions([{ ...recorded, kind: 'session-idle' }]), ['old00001', 'sess0001']);
  } finally {
    if (prev.cfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = prev.cfg;
    if (prev.router === undefined) delete process.env.SA_ROUTER_DB; else process.env.SA_ROUTER_DB = prev.router;
  }
});
