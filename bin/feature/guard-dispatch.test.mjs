import test from 'node:test';
import assert from 'node:assert/strict';
import { mkbank, tmp } from '../testkit.mjs';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { readGuards } from '../entity/guard.mjs';
import { readSignals } from '../entity/guard-signal.mjs';
import { dispatch } from './guard-dispatch.mjs';

const withEnv = async (vars, fn) => { const old = {}; for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; } try { return await fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } } };
// Each test: own TMPDIR (continue counters, error markers, relay queues) and the limit env unset unless given.
const T = (name, fn, env = {}) => test(name, () => withEnv({ TMPDIR: tmp(), BANK_GUARD_MAX_CONTINUES: undefined, BANK_GUARD_DISPATCH_TIMEOUT_MS: undefined, ...env }, fn));
const addGuard = (bank, id, fm, body = 'stop it', check) => { const d = join(bank, 'guards', 'global', id); mkdirSync(d, { recursive: true }); const head = Object.entries({ id, behaviour: 'b', fact: 'f', parent: 'user order', source: 'user order', created: '2026-11-02', ...fm }).map(([k, v]) => `${k}: ${v}`).join('\n'); writeFileSync(join(d, 'GUARD.md'), `---\n${head}\n---\n${body}\n`); if (check) writeFileSync(join(d, 'check.mjs'), check); return d; };
const NOW = new Date('2026-11-02T10:00:00Z');
const ev = (o = {}) => ({ session_id: 'sess-aaaa1111', cwd: tmp(), hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm -rf x' }, ...o });
const go = (bank, o = {}, deps) => dispatch({ moment: 'before-tool', cli: 'claude', event: ev(o.event), bank, now: NOW, ...o.args }, deps);
const kinds = bank => readSignals(bank).map(r => `${r.guard}:${r.kind}${r.detail ? ':' + r.detail : ''}`).filter(k => k !== '-:dispatcher:no-project');
const fake = mods => name => name in mods ? Promise.resolve({ default: mods[name] }) : Promise.reject(Object.assign(new Error('nope'), { code: 'ERR_MODULE_NOT_FOUND' }));
const BLOCK = { event: 'before-tool', effect: 'block', 'match-tool': 'Bash', 'match-command': 'rm -rf' };
const PROMPT = { event: 'prompt-submit' };
const STOP = { hook_event_name: 'Stop' };
const TRUE = 'export default () => ({ fire: true });';
const AFTER = { event: { hook_event_name: 'PostToolUse' }, args: { moment: 'after-tool' } };
const denied = r => r?.hookSpecificOutput?.permissionDecision === 'deny';
const noWork = bank => assert.equal(existsSync(join(bank, 'work')), false);

T('dispatch: no guard for the event writes nothing and returns null', async () => {
  const bank = mkbank();
  assert.deepEqual(await go(bank), { reply: null, wrote: false });
  addGuard(bank, 'no-rm', BLOCK);
  assert.deepEqual(await go(bank, { event: { hook_event_name: 'UserPromptSubmit' }, args: { moment: 'prompt-submit' } }), { reply: null, wrote: false });
  const b2 = mkbank();
  addGuard(b2, 'oc', { ...BLOCK, cli: '[opencode]' });
  assert.deepEqual(await go(b2), { reply: null, wrote: false });
  noWork(bank); noWork(b2);
});

T('dispatch: unknown moment returns null and writes nothing', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  assert.deepEqual(await go(bank, { args: { moment: 'bogus' } }), { reply: null, wrote: false });
  noWork(bank);
  const r = await go(bank, { args: { moment: undefined } });
  assert.ok(denied(r.reply));
});

T('dispatch: a firing block guard replies deny with its id and records run and fire', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank);
  assert.equal(r.reply.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(r.reply.hookSpecificOutput.permissionDecisionReason, /no-rm/);
  assert.equal(r.wrote, true);
  const recs = readSignals(bank).filter(x => x.guard !== '-');
  assert.deepEqual(recs.map(x => x.kind).sort(), ['fire', 'run']);
  const [{ version }] = readGuards(bank);
  for (const x of recs) { assert.equal(x.guard, 'no-rm'); assert.equal(x.version, version); }
  assert.equal(recs.find(x => x.kind === 'fire').effect, 'block');
});

T('dispatch: a match miss is a run, not a fire', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank, { event: { tool_input: { command: 'ls' } } });
  assert.equal(r.reply, null);
  assert.equal(r.wrote, true);
  assert.deepEqual(kinds(bank), ['no-rm:run']);
});

T('dispatch: unreadable declaration is recorded and the other guards still run', async () => {
  const bank = mkbank();
  mkdirSync(join(bank, 'guards', 'global', 'bad'), { recursive: true });
  writeFileSync(join(bank, 'guards', 'global', 'bad', 'GUARD.md'), 'no frontmatter here\n');
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank);
  assert.ok(denied(r.reply));
  assert.ok(kinds(bank).includes('bad:error:unreadable'));
});

T('dispatch: a check.mjs that throws is an error record and does not stop other guards', async () => {
  const bank = mkbank();
  addGuard(bank, 'bad', { event: 'before-tool', effect: 'block' }, 'x', 'export default () => { throw new Error(\'boom\') }');
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank);
  assert.ok(kinds(bank).includes('bad:error:check'));
  assert.ok(denied(r.reply));
});

T('dispatch: a check.mjs that never settles ends as an error record before the deadline', async () => {
  const bank = mkbank();
  addGuard(bank, 'bad', { event: 'before-tool', effect: 'block' }, 'x', 'export default () => new Promise(() => {});');
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank);
  assert.ok(denied(r.reply));
  const k = kinds(bank);
  assert.ok(k.includes('bad:error:check'));
  assert.ok(!k.includes('-:dispatcher:timeout'));
}, { BANK_GUARD_DISPATCH_TIMEOUT_MS: '1000' });

T('dispatch: the dispatcher deadline fails open and drops late records', async () => {
  const bank = mkbank();
  addGuard(bank, 'fx', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x' });
  let release; const gate = new Promise(r => { release = r; });
  const r = await go(bank, AFTER, { load: fake({ fix: async () => { await gate; return { result: 'changed' }; } }) });
  assert.equal(r.reply, null);
  assert.ok(kinds(bank).includes('-:dispatcher:timeout'));
  release();
  await new Promise(r => setImmediate(r));
  assert.equal(readSignals(bank).filter(x => x.kind === 'fire').length, 0);
}, { BANK_GUARD_DISPATCH_TIMEOUT_MS: '100' });

T('dispatch: an effect that throws is an error record, a snapshot guard and a block guard on one event both finish', async () => {
  const bank = mkbank();
  addGuard(bank, 'fx', { event: 'before-tool', effect: 'snapshot', 'match-tool': 'Bash' });
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank, {}, { load: fake({ snapshot: async () => { throw new Error('boom'); } }) });
  assert.ok(kinds(bank).includes('fx:error:effect'));
  assert.ok(denied(r.reply));
});

T('dispatch: an absent effect module records no-effect and does not throw', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x' });
  const r = await go(bank, AFTER, { load: fake({}) });
  assert.ok(kinds(bank).includes('g:error:no-effect:fix'));
  assert.deepEqual(Object.keys(r.reply), ['systemMessage']);
  assert.match(r.reply.systemMessage, /\bg\b/);
  assert.doesNotMatch(r.reply.systemMessage, /\n/);
});

T('dispatch: an effect outside the vocabulary is an error and does nothing', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'before-tool', effect: 'telepathy', 'match-tool': 'Bash' });
  let called = 0;
  await go(bank, {}, { load: () => { called++; return fake({})('x'); } });
  assert.ok(kinds(bank).includes('g:error:unknown-effect'));
  assert.equal(called, 0);
});

T('dispatch: an effect name that is a path is refused', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'before-tool', effect: '../x', 'match-tool': 'Bash' });
  let called = 0;
  await go(bank, {}, { load: () => { called++; return fake({})('x'); } });
  assert.ok(kinds(bank).includes('g:error:unknown-effect'));
  assert.equal(called, 0);
});

T('dispatch: snapshot runs with the file path and its result is recorded, whatever the others decide', async () => {
  const bank = mkbank();
  addGuard(bank, 'snap', { event: 'before-tool', effect: 'snapshot', 'match-tool': 'Bash' });
  addGuard(bank, 'no-rm', BLOCK);
  const cwd = tmp(), calls = [];
  const r = await go(bank, { event: { cwd, tool_input: { command: 'rm -rf x', file_path: '/tmp/é x.txt' } } }, { load: fake({ snapshot: async (fire, ctx) => { calls.push({ fire, ctx }); return { result: 'changed', dir: 'd' }; } }) });
  assert.ok(denied(r.reply));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].fire.paths, ['/tmp/é x.txt']);
  assert.equal(calls[0].ctx.cwd, cwd);
  assert.equal(calls[0].ctx.sid, 'sess-aaaa1111');
  const f = readSignals(bank).find(x => x.guard === 'snap' && x.kind === 'fire');
  assert.equal(f.effect, 'snapshot');
  assert.equal(f.result, 'changed');
});

T('dispatch: guard paths from fm.paths win over the tool path', async () => {
  const bank = mkbank();
  addGuard(bank, 'snap', { event: 'before-tool', effect: 'snapshot', 'match-tool': 'Bash', paths: '[a.txt, b.txt]' });
  const calls = [];
  await go(bank, { event: { tool_input: { command: 'x', file_path: '/tmp/z' } } }, { load: fake({ snapshot: async fire => { calls.push(fire); return { result: 'unchanged' }; } }) });
  assert.deepEqual(calls[0].paths, ['a.txt', 'b.txt']);
});

T('dispatch: two fixes on the same path are not performed and both record overlap', async () => {
  const bank = mkbank();
  for (const id of ['a', 'b']) addGuard(bank, id, { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x', paths: '[p.txt]' });
  let called = 0;
  await go(bank, AFTER, { load: fake({ fix: async () => { called++; return { result: 'changed' }; } }) });
  assert.equal(called, 0);
  const k = kinds(bank);
  assert.ok(k.includes('a:error:overlap:b'));
  assert.ok(k.includes('b:error:overlap:a'));
});

T('dispatch: two fixes on different paths both run', async () => {
  const bank = mkbank();
  addGuard(bank, 'a', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x', paths: '[p.txt]' });
  addGuard(bank, 'b', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x', paths: '[q.txt]' });
  let called = 0;
  await go(bank, AFTER, { load: fake({ fix: async () => { called++; return { result: 'changed' }; } }) });
  assert.equal(called, 2);
  assert.deepEqual(kinds(bank).filter(k => k.endsWith(':fire')).sort(), ['a:fire', 'b:fire']);
});

T('dispatch: two replaces are an overlap error and neither applies', async () => {
  const bank = mkbank();
  const check = 'export default () => ({ fire: true, rewrite: { output: \'x\' } });';
  for (const id of ['a', 'b']) addGuard(bank, id, { event: 'after-tool', effect: 'replace' }, 'x', check);
  const r = await go(bank, AFTER);
  assert.deepEqual(Object.keys(r.reply), ['systemMessage']);
  const k = kinds(bank);
  assert.ok(k.includes('a:error:overlap:b'));
  assert.ok(k.includes('b:error:overlap:a'));
  assert.equal(k.filter(x => x.endsWith(':fire')).length, 0);
});

T('dispatch: several inject guards join into one reply with every id', async () => {
  const bank = mkbank();
  addGuard(bank, 'one', { ...PROMPT, effect: 'inject' }, 'un\ndeux', TRUE);
  addGuard(bank, 'two', { ...PROMPT, effect: 'inject' }, 'trois é "q"', TRUE);
  const r = await go(bank, { event: { hook_event_name: 'UserPromptSubmit' }, args: { moment: 'prompt-submit' } });
  const c = r.reply.hookSpecificOutput.additionalContext;
  for (const s of ['one', 'two', 'un\ndeux', 'trois é "q"']) assert.ok(c.includes(s), s);
});

const stop = (bank, extra) => go(bank, { event: STOP, args: { moment: 'turn-end' }, ...extra });

T('dispatch: continue is capped and the cap is a cap record, not an error', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'turn-end', effect: 'continue' }, 'go on', TRUE);
  assert.notEqual((await stop(bank)).reply, null);
  assert.notEqual((await stop(bank)).reply, null);
  assert.equal((await stop(bank)).reply, null);
  const k = kinds(bank);
  assert.equal(k.filter(x => x === 'g:cap').length, 1);
  assert.equal(k.filter(x => x.includes(':error')).length, 0);
  assert.equal(k.filter(x => x === 'g:fire').length, 2);
}, { BANK_GUARD_MAX_CONTINUES: '2' });

T("dispatch: a guard's own max-continues lowers the bound", async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'turn-end', effect: 'continue', 'max-continues': 1 }, 'go on', TRUE);
  assert.notEqual((await stop(bank)).reply, null);
  assert.equal((await stop(bank)).reply, null);
  assert.ok(kinds(bank).includes('g:cap'));
});

T('dispatch: prompt-submit resets the continue count', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'turn-end', effect: 'continue' }, 'go on', TRUE);
  assert.notEqual((await stop(bank)).reply, null);
  assert.notEqual((await stop(bank)).reply, null);
  await go(bank, { event: { hook_event_name: 'UserPromptSubmit' }, args: { moment: 'prompt-submit' } });
  assert.notEqual((await stop(bank)).reply, null);
}, { BANK_GUARD_MAX_CONTINUES: '2' });

T('dispatch: continue with no session id is capped', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'turn-end', effect: 'continue' }, 'go on', TRUE);
  const r = await stop(bank, { event: { ...STOP, session_id: undefined } });
  assert.equal(r.reply, null);
  assert.ok(kinds(bank).includes('g:cap'));
});

T('dispatch: pending relay messages are delivered at prompt-submit even with no guard declared', async () => {
  const bank = mkbank();
  const args = { moment: 'prompt-submit' }, event = { hook_event_name: 'UserPromptSubmit' };
  const r = await go(bank, { event, args }, { drain: () => [{ id: 'g-x', message: 'm é' }] });
  const c = r.reply.hookSpecificOutput.additionalContext;
  assert.ok(c.includes('g-x') && c.includes('m é'));
  assert.equal(r.wrote, false);
  assert.deepEqual(await go(bank, { event, args }, { drain: () => [] }), { reply: null, wrote: false });
});

T('dispatch: a drain that throws is an empty list', async () => {
  const bank = mkbank();
  addGuard(bank, 'one', { ...PROMPT, effect: 'inject' }, 'hello', TRUE);
  const r = await go(bank, { event: { hook_event_name: 'UserPromptSubmit' }, args: { moment: 'prompt-submit' } }, { drain: () => { throw new Error('boom'); } });
  assert.match(r.reply.hookSpecificOutput.additionalContext, /hello/);
});

T('dispatch: readGuards throwing records dispatcher and fails open', async () => {
  const bank = mkbank();
  const r = await go(bank, {}, { readGuards: () => { throw new Error('boom'); } });
  assert.equal(r.reply, null);
  assert.deepEqual(kinds(bank), ['-:dispatcher:read-declarations']);
});

T('dispatch: an unwritable signal store does not change the reply', async () => {
  const bank = mkbank();
  writeFileSync(join(bank, 'work'), 'a file, not a folder');
  addGuard(bank, 'no-rm', BLOCK);
  const r = await go(bank);
  assert.ok(denied(r.reply));
  assert.equal(r.wrote, false);
});

T('dispatch: an unknown cli returns null and writes nothing', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  assert.deepEqual(await go(bank, { args: { cli: 'vim' } }), { reply: null, wrote: false });
  noWork(bank);
});

T('dispatch: an unresolved project is recorded as dispatcher no-project and routed to work/global', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  await go(bank);
  const np = () => readSignals(bank).filter(r => r.guard === '-' && r.kind === 'dispatcher' && r.detail === 'no-project');
  assert.equal(np().length, 1);
  assert.deepEqual({ guard: readSignals(bank)[0].guard, detail: readSignals(bank)[0].detail }, { guard: '-', detail: 'no-project' });
  assert.ok(existsSync(join(bank, 'work', 'global', 'guards')));
  await go(bank);
  assert.equal(np().length, 2);
});

T('dispatch: the first error per guard and session also returns a systemMessage, later ones only record', async () => {
  const bank = mkbank();
  addGuard(bank, 'bad', { event: 'before-tool', effect: 'block' }, 'x', 'export default () => { throw new Error(\'boom\') }');
  const r1 = await go(bank);
  assert.match(r1.reply.systemMessage, /bad/);
  assert.doesNotMatch(r1.reply.systemMessage, /\n/);
  assert.equal((await go(bank)).reply, null);
  assert.equal(kinds(bank).filter(k => k === 'bad:error:check').length, 2);
  const r3 = await go(bank, { event: { session_id: 'sess-bbbb2222' } });
  assert.match(r3.reply.systemMessage, /bad/);
});

T('dispatch: an ask fire records detail ask-unconfirmed', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'before-tool', effect: 'ask', 'match-tool': 'Bash' });
  await go(bank);
  assert.equal(readSignals(bank).find(r => r.kind === 'fire').detail, 'ask-unconfirmed');
});

T('dispatch: records carry agent_id from the event', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  await go(bank, { event: { agent_id: 'sub1' } });
  const a = readSignals(bank);
  assert.ok(a.length >= 3);
  for (const r of a) assert.equal(r.agent_id, 'sub1');
  const bank2 = mkbank();
  addGuard(bank2, 'no-rm', BLOCK);
  await go(bank2);
  for (const r of readSignals(bank2)) assert.equal('agent_id' in r, false);
});

T('dispatch: records never hold the fact or the check detail', async () => {
  const bank = mkbank();
  addGuard(bank, 'g', { event: 'before-tool', effect: 'block' }, 'x', 'export default () => ({ fire: true, detail: \'sk-TESTSECRET\' });');
  const r = await go(bank);
  assert.ok(denied(r.reply));
  assert.doesNotMatch(JSON.stringify(readSignals(bank)), /TESTSECRET/);
});

T('dispatch: every record and message carries the guard id', async () => {
  const bank = mkbank();
  addGuard(bank, 'no-rm', BLOCK);
  addGuard(bank, 'no-rm-two', { ...BLOCK, 'match-command': 'rm' });
  addGuard(bank, 'quiet', { ...BLOCK, 'match-command': 'zzz' });
  const r = await go(bank);
  for (const x of readSignals(bank)) assert.ok(typeof x.guard === 'string' && x.guard !== '');
  const reason = r.reply.hookSpecificOutput.permissionDecisionReason;
  for (const id of ['no-rm', 'no-rm-two']) assert.ok(reason.includes(id), id);
});

T('dispatch: a fix fire records digest evidence and a snapshot fire records bytes evidence in detail', async () => {
  const bank = mkbank(), cwd = tmp();
  writeFileSync(join(cwd, 'p.txt'), 'hello');
  addGuard(bank, 'fx', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'true', paths: '[p.txt]' });
  await go(bank, { event: { ...AFTER.event, cwd }, args: AFTER.args });
  const fx = readSignals(bank).find(r => r.guard === 'fx' && r.kind === 'fire');
  assert.equal(fx.result, 'unchanged');
  assert.match(fx.detail, /^digest:[0-9a-f]{12}$/);
  const bank2 = mkbank();
  addGuard(bank2, 'snap', { event: 'before-tool', effect: 'snapshot', 'match-tool': 'Bash', paths: '[p.txt]' });
  await withEnv({ BANK_GUARD_SNAPSHOT_DIR: tmp() }, () => go(bank2, { event: { cwd } }));
  const sn = readSignals(bank2).find(r => r.guard === 'snap' && r.kind === 'fire');
  assert.equal(sn.result, 'changed');
  assert.equal(sn.detail, 'bytes:5');
});

T('dispatch: a failed fix keeps its own detail', async () => {
  const bank = mkbank(), cwd = tmp();
  writeFileSync(join(cwd, 'p.txt'), 'hello');
  addGuard(bank, 'fx', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'false', paths: '[p.txt]' });
  await go(bank, { event: { ...AFTER.event, cwd }, args: AFTER.args });
  const f = readSignals(bank).find(r => r.guard === 'fx' && r.kind === 'fire');
  assert.equal(f.result, 'failed');
  assert.match(f.detail, /exit:1/);
});

T('dispatch: a guard whose effect has no path on the cli does not run, one with a path does', async () => {
  const REPL = { event: 'after-tool', effect: 'replace' };
  const bank = mkbank();
  addGuard(bank, 'rp', REPL, 'x', TRUE);
  await go(bank, { ...AFTER, args: { ...AFTER.args, cli: 'opencode' } });
  assert.equal(readSignals(bank).filter(r => r.guard !== '-').length, 0);
  const bank2 = mkbank();
  addGuard(bank2, 'rp', REPL, 'x', TRUE);
  await go(bank2, AFTER);
  assert.ok(readSignals(bank2).some(r => r.guard === 'rp' && r.kind === 'fire'));
});

T('dispatch: fix effect process group is killed and does not keep running after dispatcher timeout', async () => {
  const bank = mkbank(), cwd = tmp();
  const marker = join(cwd, 'marker.txt');
  addGuard(bank, 'fx', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: `sleep 1; touch "${marker}"`, paths: ['a.txt'] });
  await go(bank, { event: { ...AFTER.event, cwd }, args: AFTER.args });
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(existsSync(marker), false);
}, { BANK_GUARD_DISPATCH_TIMEOUT_MS: '100' });

T('dispatch: hand-edited bad regex in match-command records error and fails open', async () => {
  const bank = mkbank();
  addGuard(bank, 'bad-re', { ...BLOCK, 'match-command': 'rm ((' });
  const r = await go(bank);
  assert.equal(r.reply?.hookSpecificOutput?.permissionDecision, undefined);
  assert.match(r.reply.systemMessage, /bad-re: bad-regex:match-command/);
  assert.ok(kinds(bank).includes('bad-re:error:bad-regex:match-command'));
});

T('dispatch: two path-less fixes both run without overlap', async () => {
  const bank = mkbank();
  addGuard(bank, 'f1', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'x' });
  addGuard(bank, 'f2', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'y' });
  let called = 0;
  await go(bank, { ...AFTER, event: { ...AFTER.event, tool_name: 'Bash' } }, { load: fake({ fix: async () => { called++; return { result: 'ran' }; } }) });
  assert.equal(called, 2);
  assert.deepEqual(kinds(bank).filter(k => k.endsWith(':fire')).sort(), ['f1:fire', 'f2:fire']);
  assert.equal(kinds(bank).filter(k => k.includes(':error:overlap')).length, 0);
});

T('dispatch: a path-less fix whose command prints a line yields a reply whose additionalContext contains <id>: <line> and the log has one fire with effect fix', async () => {
  const bank = mkbank();
  addGuard(bank, 'fx', { event: 'after-tool', effect: 'fix', 'match-tool': 'Bash', command: 'echo hello' });
  const r = await go(bank, { ...AFTER, event: { ...AFTER.event, tool_name: 'Bash' } }, { load: fake({ fix: async () => ({ result: 'ran', message: 'skipped: dirty checkout' }) }) });
  assert.ok(r.reply?.hookSpecificOutput?.additionalContext?.includes('fx: skipped: dirty checkout'), JSON.stringify(r.reply));
  const sigs = readSignals(bank).filter(s => s.guard === 'fx' && s.kind === 'fire');
  assert.equal(sigs.length, 1);
  assert.equal(sigs[0].effect, 'fix');
  assert.equal(sigs[0].result, 'ran');
});



