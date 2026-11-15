import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, mkrepo } from '../../bin/testkit.mjs';
import { t, fx, REC_SID, ev, bank, repo, stubEnv, withMode, exec, ctxCall, ctxCalls } from './testkit.mjs';

// subagent-start moment: the first `context` hook call of a child session runs the guard; the inject rides only that first request (Claude injects at spawn time, once).
// Payload hand-built on the recorded hook.context shape ({ sessionID, system }); a child session.get reply (parentID, agent) is not recorded.
const subCalls = p => p.calls().filter(c => c.a[2] === 'subagent-start');
test('subagent-start: a child session first context call pushes the guard message and sends the canonical payload', () => withMode('inject', async p => {
  const sys = await ctxCall(p, 'ses_child_a');
  assert.deepEqual(sys.at(-1), { type: 'text', text: 'g-inj: remember x' });
  const [c, ...rest] = subCalls(p);
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'subagent-start', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'SubagentStart', session_id: 'ses_child_a', cwd: repo, agent_id: 'ses_child_a', agent_type: 'probe-cap' });
}));
test('subagent-start: the second context call of the same child runs no guard and pushes nothing', () => withMode('inject', async p => {
  await ctxCall(p, 'ses_child_a');
  const sys = await ctxCall(p, 'ses_child_a');
  assert.equal(sys.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(subCalls(p).length, 1);
}));
test('subagent-start: a main session never runs the guard', () => withMode('inject', async p => {
  const sys = await ctxCall(p, REC_SID);
  await ctxCall(p, REC_SID);
  assert.equal(sys.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(subCalls(p).length, 0);
}));
// Hang budget 2000 ms: the stub must start and log its call before the timeout kills it, also under full-suite load.
test('subagent-start: crash, garbage and hang leave e.system unchanged, and the child is still marked done', async () => {
  for (const m of ['crash', 'garbage', 'hang']) await withMode(m, async p => { if (m === 'hang') process.env.BANK_ADAPTER_TIMEOUT_MS = '2000'; try {
    assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
    assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
    assert.equal(subCalls(p).length, 1);
  } finally { delete process.env.BANK_ADAPTER_TIMEOUT_MS; } });
});

// Fake gh for the session-start sync tests: appends "$PWD $@" to $GH_LOG, blocks until the $GH_GATE file exists, then appends a line to $GH_DONE, prints [] for `pr`, the default branch for `repo`.
const fakeGhBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', 'echo "$PWD $@" >> "$GH_LOG"', 'while [ -n "$GH_GATE" ] && [ ! -e "$GH_GATE" ]; do sleep 0.05; done', 'echo done >> "$GH_DONE"', 'if [ "$1" = pr ]; then printf "[]"; else printf \'{"defaultBranchRef":{"name":"main"}}\'; fi', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const PR_LIST = /pr list --head feat-s --state all/g;
// Poll the gh log until `re` matches; the bound is BANK_ADAPTER_TIMEOUT_MS (env override from bin/testkit.mjs), not a literal.
const ghSeen = async (log, re) => {
  const end = Date.now() + Number(process.env.BANK_ADAPTER_TIMEOUT_MS || 60000);
  while (Date.now() < end) { if (existsSync(log) && re.test(readFileSync(log, 'utf8'))) return true; await new Promise(f => setTimeout(f, 50)); }
  return false;
};
const linkItem = (bank, repo) => {
  const k = mkput(0);
  k(bank, 'work/px/backlog/a.md', '# a\n\nTodo:\n');
  k(bank, 'work/px/backlog/a.claim', `feat-s\ncheckout: ${realpathSync(join(repo, '.git'))}\nlinked: 2026-11-01T00:00:00.000Z\n`);
};

test('context hook spawns backlog sync --bg in the session dir: detached, context returns before gh ends, one spawn per session start, non-git dir fails open', async () => {
  const b = t(), repoX = mkrepo('px'), plainDir = t(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  const saved = { MEMORY_BANK: process.env.MEMORY_BANK, PATH: process.env.PATH, GH_LOG: process.env.GH_LOG, GH_GATE: process.env.GH_GATE, GH_DONE: process.env.GH_DONE };
  process.env.MEMORY_BANK = b; process.env.PATH = fakeGhBin() + ':' + saved.PATH; process.env.GH_LOG = log; process.env.GH_GATE = gate; process.env.GH_DONE = done;
  try {
    const open = async dirPath => {
      const { default: plugin } = await import('./bank.js'), hooks = {};
      await plugin.setup({ location: { directory: dirPath }, session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: dirPath } }) }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
      return async sid => { const e = { sessionID: sid, system: [] }; await hooks.context(e); return e.system.map(x => x.text).join(''); };
    };
    const system = await open(repoX), text = await system('ses_sync1');
    assert.ok(text.length > 0, 'context is non-empty');
    // The first gh call is `repo view` (default branch): it blocks on the gate, and `pr list` only starts once it ends, so waiting for `pr list` here would wait out gh_ms (5 s).
    assert.ok(await ghSeen(log, /repo view/), 'sync reached gh');
    assert.ok(!existsSync(done), 'gh is still blocked on the gate: context did not wait for it');
    writeFileSync(gate, ''); // release gh; later spawns run to completion
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all/), 'sync reached gh pr list');
    assert.ok(readFileSync(log, 'utf8').includes(realpathSync(repoX) + '/.git pr list'), 'gh ran in the session repo (sync runs it in the checkout .git dir)');
    await system('ses_sync1'); // cached: no second spawn
    await system('ses_sync3'); // sentinel: a new session start spawns; once it is logged, a wrongly spawned cached call (started before it) would be logged too
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all[\s\S]*pr list --head feat-s --state all/), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 2, 'cached call must not spawn again');
    const plain = await open(plainDir);
    assert.equal(typeof await plain('ses_sync2'), 'string'); // non-git dir: no throw, context returns
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('context hook spawns no backlog sync while the session lookup fails (nothing is cached, so every call would respawn)', async () => {
  const b = t(), repoX = mkrepo('px'), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  writeFileSync(gate, ''); // gh never blocks here
  const saved = { MEMORY_BANK: process.env.MEMORY_BANK, PATH: process.env.PATH, GH_LOG: process.env.GH_LOG, GH_GATE: process.env.GH_GATE, GH_DONE: process.env.GH_DONE };
  process.env.MEMORY_BANK = b; process.env.PATH = fakeGhBin() + ':' + saved.PATH; process.env.GH_LOG = log; process.env.GH_GATE = gate; process.env.GH_DONE = done;
  try {
    const open = async get => {
      const { default: plugin } = await import('./bank.js'), hooks = {};
      await plugin.setup({ location: { directory: repoX }, session: { hook: (n, f) => { hooks[n] = f; }, get }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
      return sid => hooks.context({ sessionID: sid, system: [] });
    };
    const failing = await open(async () => { throw new Error('down'); });
    await failing('ses_fail1'); await failing('ses_fail1');
    const ok = await open(async () => ({ location: { directory: repoX } }));
    await ok('ses_ok1'); // sentinel, spawned after the failing calls: once its gh line is logged, an earlier wrong spawn would be logged too
    assert.ok( await ghSeen(log, PR_LIST), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 1, 'failing lookup must not spawn');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

// Background curate trigger: the context miss branch spawns detached `curate-bg --quiet` once per main session (own Set, like subStarted).
const ctxOnce = (p, sid) => p.hooks.context({ sessionID: sid, system: [] });
const curatesAfter = async (p, n) => { for (let i = 0; i < 200 && p.curates().length < n; i++) await new Promise(f => setTimeout(f, 25)); await new Promise(f => setTimeout(f, 150)); return p.curates(); };

test('context hook spawns curate-bg --quiet once per session: two calls spawn once, a second session spawns again, a child session spawns none', () => withMode('allow', async p => {
  await ctxOnce(p, 'ses_bg1'); await ctxOnce(p, 'ses_bg1');
  await ctxOnce(p, 'ses_child_bg');
  await ctxOnce(p, 'ses_bg2');
  const c = await curatesAfter(p, 2);
  assert.equal(c.length, 2);
  assert.deepEqual(c.map(x => x.a), [['curate-bg', '--quiet'], ['curate-bg', '--quiet']]);
  assert.equal(realpathSync(c[0].cwd), realpathSync(repo));
  assert.deepEqual(p.audits().map(x => x.a), [['audit', 'snapshot', '--due', '--bg'], ['audit', 'snapshot', '--due', '--bg']], 'audit snapshot --due --bg follows the same once-per-main-session gate');
}));

test('context hook spawns curate-bg --quiet once when the first session lookup fails and the second succeeds', async () => {
  let fail = true;
  await withMode('allow', async p => {
    await ctxOnce(p, 'ses_bgf'); await ctxOnce(p, 'ses_bgf'); // lookup fails, then not
    fail = false; await ctxOnce(p, 'ses_bgf'); await ctxOnce(p, 'ses_bgf');
    await ctxOnce(p, 'ses_bgsentinel');
    assert.equal((await curatesAfter(p, 2)).length, 2);
  }, async () => { if (fail) throw new Error('down'); return { location: { directory: repo } }; });
});

// Orca dispatch marker: a top-level session (recorded session.get, no parentID) in a process with the marker set is a child session. The marker name is owned by bank.js.
const MAIN_SET = ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync'];
const recordedGet = async () => ({ ...fx('session.get'), location: { directory: repo } });
const withMarker = async (value, fn) => {
  const prev = process.env.BANK_DISPATCH;
  process.env.BANK_DISPATCH = value;
  try { return await fn(); } finally { if (prev === undefined) delete process.env.BANK_DISPATCH; else process.env.BANK_DISPATCH = prev; }
};
test('marked session: first context call runs one context subagent --cli opencode, no skills-sync', () => withMarker('1', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
}, recordedGet)));
test('marked session: second context call keeps the subagent set and runs no second subagent-start', () => withMarker('1', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  await ctxCall(p, REC_SID);
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
  assert.equal(subCalls(p).length, 1);
}, recordedGet)));
test('marked session: execute.before sends agent_id (the sessionID)', () => withMarker('1', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  const c = JSON.parse(p.calls().at(-1).input);
  assert.equal(c.agent_id, REC_SID);
}, recordedGet)));
test('marked top-level session: execute.before sends top_level_worker; a child and the main session send none', () => withMarker('1', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_a');
  const [t, c] = p.calls().slice(-2).map(x => JSON.parse(x.input));
  assert.equal(t.agent_id, REC_SID);
  assert.equal(t.top_level_worker, true);
  assert.equal(c.agent_id, 'ses_child_a');
  assert.equal('top_level_worker' in c, false);
}, async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: REC_SID, agent: 'probe-cap' } : {}) }))));
test('unmarked main session: execute.before sends no top_level_worker', () => withMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  const c = JSON.parse(p.calls().at(-1).input);
  assert.equal('top_level_worker' in c, false);
}));
// stubs(0) returns at once, so absence needs a sentinel: an unmarked session (cached as main before the marker is set) ends after the marked one and must leave its stub.
test('marked session: turn end leaves no stub', async () => {
  const p = await stubEnv(), SENTINEL = 'ses_sentinel01';
  await p.system(SENTINEL);
  await withMarker('1', async () => {
    p.emit(ev('session.execution.succeeded', REC_SID));
    p.emit(ev('session.execution.succeeded', SENTINEL));
    const got = await p.stubs(1);
    await new Promise(f => setTimeout(f, 300));
    const all = await p.stubs(1);
    assert.ok(got.some(x => x.includes(`session: ${SENTINEL}`)), 'sentinel stub written');
    assert.equal(all.some(x => x.includes(`session: ${REC_SID}`)), false);
  });
});
// Absence needs a sentinel, not a wait for the 5 s poll bound: an unmarked main session (marker read at its first lookup) calls after the marked one and must spawn curate-bg; once that one is logged, a wrong spawn by the marked session (started earlier) is logged too.
test('marked session: no curate-bg', () => withMode('allow', async p => {
  await withMarker('1', () => ctxOnce(p, REC_SID));
  await ctxOnce(p, 'ses_sentinel_bg');
  assert.equal((await curatesAfter(p, 1)).length, 1, 'only the unmarked sentinel spawned curate-bg');
  assert.equal(p.audits().length, 1, 'audit snapshot follows the same gate: only the unmarked sentinel spawned it');
}, recordedGet));
test('BANK_DISPATCH=0 and empty are not marked: the main set runs', async () => {
  for (const v of ['0', '']) await withMarker(v, () => withMode('allow', async p => {
    await ctxCall(p, REC_SID);
    assert.deepEqual(ctxCalls(p).map(a => a.join(' ')).sort(), MAIN_SET, `BANK_DISPATCH=${JSON.stringify(v)}`);
  }, recordedGet));
});
