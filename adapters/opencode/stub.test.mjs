import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkrepo } from '../../bin/testkit.mjs';
import { t, fx, REC_SID, ev, bank, stubEnv } from './testkit.mjs';

test('stubs ignores in-flight dotfile temp entries', async () => {
  const p = await stubEnv();
  const d = join(process.env.MEMORY_BANK, 'work/px/log');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '.2026-11-02-1830-stub-bcdef123.md.66687.tmp'), 'temp');
  assert.equal((await p.stubs(0)).length, 0);
});

test('compaction leaves one stub with session id and cwd; repeat does not duplicate', async () => {
  const p = await stubEnv();
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' });
  const [s] = await p.stubs();
  assert.match(s, /session: ses_abcdef123/); assert.ok(s.includes(`cwd: ${p.r}`));
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' }); await new Promise(f => setTimeout(f, 500));
  assert.equal((await p.stubs()).length, 1);
});

test('session.execution.succeeded leaves a stub; session.deleted is ignored', async () => {
  const p1 = await stubEnv();
  p1.emit(ev('session.step.started', 'ses_other0001')); // ignored
  p1.emit(ev('session.execution.succeeded', 'ses_end123456'));
  const all = await p1.stubs();
  assert.equal(all.length, 1); assert.match(all[0], /session: ses_end123456/); assert.ok(all[0].includes('session.execution.succeeded'));

  const p2 = await stubEnv();
  p2.emit(ev('session.deleted', 'ses_del123456'));
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p2.stubs(0)).length, 0);
});

test('child session: end events and compaction leave no stub', async () => {
  const p = await stubEnv();
  p.children.add('ses_child1');
  p.emit(ev('session.execution.succeeded', 'ses_child1'));
  await p.hooks.compaction({ sessionID: 'ses_child1' });
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p.stubs(0)).length, 0);
});

test('context-check: checked at turn end from the last step tokens; >= 185k warns in later context calls, cleared by compaction', async () => {
  const p = await stubEnv();
  // below threshold: nothing
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 40000, cache: { read: 10000 } } }));
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  await new Promise(f => setTimeout(f, 200));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
  // at or above threshold: next context call contains context-check
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 120000, cache: { read: 70000 } } }));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/); // not per step
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  // the guard runs a bank subprocess (node startup): deadline poll, not a fixed count, so CPU load cannot make it give up early
  for (const end = Date.now() + 15000; Date.now() < end;) {
    if ((await p.system('ses_main1')).includes('context-check: Context')) break;
    await new Promise(f => setTimeout(f, 25));
  }
  assert.match(await p.system('ses_main1'), /context-check: Context/);
  // after compaction: gone
  await p.hooks.compaction({ sessionID: 'ses_main1' });
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
});

test('context-check: turn nudge fires at the turn end with no step tokens, then clears itself on the next turn', async () => {
  const keep = process.env.BANK_TURN_NUDGE_TURNS;
  process.env.BANK_TURN_NUDGE_TURNS = '2';
  try {
    const p = await stubEnv(), sid = `ses_nudge${process.pid}${Date.now()}`;
    const until = async (pred) => { for (const end = Date.now() + 15000; Date.now() < end;) { if (pred(await p.system(sid))) return; await new Promise(f => setTimeout(f, 25)); } };
    p.emit(ev('session.execution.succeeded', sid));
    await new Promise(f => setTimeout(f, 300));
    assert.doesNotMatch(await p.system(sid), /user turns this session/);
    p.emit(ev('session.execution.succeeded', sid));
    await until(s => s.includes('user turns this session'));
    assert.match(await p.system(sid), /2 user turns this session, no bank log written yet/);
    p.emit(ev('session.execution.succeeded', sid));
    await until(s => !s.includes('user turns this session'));
    assert.doesNotMatch(await p.system(sid), /user turns this session/);
  } finally {
    if (keep === undefined) delete process.env.BANK_TURN_NUDGE_TURNS; else process.env.BANK_TURN_NUDGE_TURNS = keep;
  }
});

test('recorded events: the real stream and the recorded session.get reply run through the adapter', async () => {
  const p = await stubEnv();
  assert.match(REC_SID, /^[\w-]{8,}$/);
  for (const k of ['event.session.created', 'event.session.inbox.enqueued', 'event.session.execution.started', 'event.session.instructions.updated', 'event.session.inbox.delivered']) p.emit(fx(k));
  p.emit(fx('event.session.execution.failed')); // a failed turn is not a turn end: no stub
  await new Promise(f => setTimeout(f, 300));
  assert.equal((await p.stubs(0)).length, 0);
  assert.match(await p.system(REC_SID), /# Memory bank protocol/);
});

test('recorded turn end: session.step.ended then session.execution.succeeded leave one stub for the recorded session and no guard warning below the threshold', async () => {
  const p = await stubEnv(), end = fx('event.session.execution.succeeded'), step = fx('event.session.step.ended');
  assert.ok(step.data.tokens.input < 185000); // the recorded step is a small turn
  p.emit(step); p.emit(end);
  const [s] = await p.stubs();
  assert.match(s, new RegExp(`session: ${end.data.sessionID}`));
  assert.doesNotMatch(await p.system(end.data.sessionID), /context-check: Context/);
});

test('BANK_DUMP_EVENTS: hook inputs, session.get replies and stream events are written as <n>-<kind>.json', async () => {
  const dir = join(t(), 'd');
  const code = `import p from ${JSON.stringify(new URL('./bank.js', import.meta.url).href)};
    const q = [{ type: 'session.execution.failed', data: { sessionID: 'ses_dump0001' } }], hooks = {};
    await p.setup({ location: { directory: process.cwd() }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: process.cwd() } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () { yield* q; } } });
    await hooks.context({ sessionID: 'ses_dump0001', system: [] });
    await new Promise(f => setTimeout(f, 300));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, BANK_DUMP_EVENTS: dir }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const kinds = readdirSync(dir).map(f => f.replace(/^\d+-|\.json$/g, '')).sort();
  assert.deepEqual(kinds, ['event.session.execution.failed', 'hook.context', 'session.get']);
});

test('plugin setup spawns log-sweep --bg: an idle transcript under HOME gets a stub, setup does not wait for it', async () => {
  const b = t(), r = mkrepo('px'), home = t(), prevHome = process.env.HOME, dir = join(home, '.claude', 'projects', 'p'), tr = join(dir, 'sweep123-aaaa.jsonl');
  mkdirSync(dir, { recursive: true });
  const rec = (type, ts, text) => JSON.stringify({ type, sessionId: 'sweep123-aaaa', cwd: r, gitBranch: 'main', timestamp: ts, message: { content: text } }) + '\n';
  writeFileSync(tr, rec('user', '2026-01-01T00:00:00Z', 'hello') + rec('user', '2026-01-01T00:10:00Z', 'again'));
  const old = (Date.now() - 3 * 3600e3) / 1000; utimesSync(tr, old, old);
  process.env.MEMORY_BANK = b; process.env.HOME = home;
  try {
    const { default: plugin } = await import('./bank.js');
    await plugin.setup({ location: { directory: r }, session: { hook() {}, get: async () => ({ location: { directory: r } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
  } finally { process.env.HOME = prevHome; }
  const d = join(b, 'work/px/log');
  for (let i = 0; i < 200 && !(existsSync(d) && readdirSync(d).some(f => f.includes('-stub-sweep123'))); i++) await new Promise(f => setTimeout(f, 50));
  const f = readdirSync(d).find(x => x.includes('-stub-sweep123'));
  assert.ok(f, 'sweep wrote the stub');
  assert.match(readFileSync(join(d, f), 'utf8'), /^closed: 2026-01-01T00:10:00.000Z$/m);
});
