import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, mkrepo, spawnBank } from '../../bin/testkit.mjs';
import {
  fx, REC_SID, ev, MAIN_SET, withEnv, withMarker, pollUntil,
  exec, ctxCall, ctxCalls, subCalls, ctxOnce, curatesAfter,
  createHarness,
} from './harness.mjs';

const { t, repo, stubEnv, withMode, recordedGet, spawnReal } = createHarness({ tmp, mkrepo, mkput, spawnBank });

// subagent-start moment: the first `context` hook call of a child session runs the guard; the inject rides only that first request (Claude injects at spawn time, once).
// Payload hand-built on the recorded hook.context shape ({ sessionID, system }); a child session.get reply (parentID, agent) is not recorded.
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
// Hang budget via BANK_TEST_SUBAGENT_HANG_MS (default 2000 ms): the stub must start and log its call before the timeout kills it, also under full-suite load.
test('subagent-start: crash, garbage and hang leave e.system unchanged, and the child is still marked done', async () => {
  for (const m of ['crash', 'garbage', 'hang']) {
    await withEnv(m === 'hang' ? { BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SUBAGENT_HANG_MS ?? '2000' } : {}, () => withMode(m, async p => {
      assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
      assert.deepEqual(await ctxCall(p, 'ses_child_a'), []);
      assert.equal(subCalls(p).length, 1);
    }));
  }
});

// Fake gh for the session-start sync tests: appends "$PWD $@" to $GH_LOG, blocks until the $GH_GATE file exists, then appends a line to $GH_DONE, prints [] for `pr`, the default branch for `repo`.
const fakeGhBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', 'echo "$PWD $@" >> "$GH_LOG"', 'while [ -n "$GH_GATE" ] && [ ! -e "$GH_GATE" ]; do sleep 0.02; done', 'echo done >> "$GH_DONE"', 'if [ "$1" = pr ]; then printf "[]"; else printf \'{"defaultBranchRef":{"name":"main"}}\'; fi', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const PR_LIST = /pr list --head feat-s --state all/g;
// Poll the gh log until `re` matches; the bound is BANK_ADAPTER_TIMEOUT_MS (env override from bin/testkit.mjs), not a literal.
const ghSeen = (log, re) => pollUntil(() => existsSync(log) && re.test(readFileSync(log, 'utf8')));
const linkItem = (bank, repo) => {
  const k = mkput(0);
  k(bank, 'work/px/backlog/a.md', '# a\n\nTodo:\n');
  k(bank, 'work/px/backlog/a.claim', `feat-s\ncheckout: ${realpathSync(join(repo, '.git'))}\nlinked: 2026-11-01T00:00:00.000Z\n`);
};

test('context hook spawns backlog sync --bg in the session dir: detached, context returns before gh ends, one spawn per session start, non-git dir fails open', async () => {
  const b = t(), repoX = mkrepo('px'), plainDir = t(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  await withEnv({ MEMORY_BANK: b, PATH: fakeGhBin() + ':' + process.env.PATH, GH_LOG: log, GH_GATE: gate, GH_DONE: done }, async () => {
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
  });
});

test('context hook spawns no backlog sync while the session lookup fails (nothing is cached, so every call would respawn)', async () => {
  const b = t(), repoX = mkrepo('px'), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  writeFileSync(gate, ''); // gh never blocks here
  await withEnv({ MEMORY_BANK: b, PATH: fakeGhBin() + ':' + process.env.PATH, GH_LOG: log, GH_GATE: gate, GH_DONE: done }, async () => {
    const open = async get => {
      const { default: plugin } = await import('./bank.js'), hooks = {};
      await plugin.setup({ location: { directory: repoX }, session: { hook: (n, f) => { hooks[n] = f; }, get }, tool: { hook() {} }, permission: { hook() {} }, event: { subscribe: async function* () {} } });
      return sid => hooks.context({ sessionID: sid, system: [] });
    };
    const failing = await open(async () => { throw new Error('down'); });
    await failing('ses_fail1'); await failing('ses_fail1');
    const ok = await open(async () => ({ location: { directory: repoX } }));
    await ok('ses_ok1'); // sentinel, spawned after the failing calls: once its gh line is logged, an earlier wrong spawn would be logged too
    assert.ok(await ghSeen(log, PR_LIST), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 1, 'failing lookup must not spawn');
  });
});

// Context policy: a child session gets rules only; the main session keeps all six parts plus skills-sync (proposal 2026-11-08-subagent-bank-context-policy).
test('context policy: a child session first context call runs one `context subagent --cli opencode`, no skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, 'ses_child_a');
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
}));
test('context policy: the main session runs the six context commands plus skills-sync', () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  const got = ctxCalls(p).map(a => a.join(' ')).sort();
  assert.deepEqual(got, ['context glossary', 'context index', 'context protocol', 'context rules --global', 'context skills', 'context works', 'skills-sync']);
}));

// Background curate trigger: the context miss branch spawns detached `curate-bg --quiet` once per main session (own Set, like subStarted).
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

// Skills-sync links the global skills that `context skills` indexes (bank knowledge skills-sync-link-timing): the system text must not resolve before it ends.
test('context policy: the main session system text waits for a slow skills-sync to finish', () => withEnv({ STUB_SKILLS_SYNC: 'slow' }, () => withMode('allow', async p => {
  await ctxCall(p, REC_SID);
  assert.ok(p.allCalls().some(c => c.a[0] === 'skills-sync-done'), 'skills-sync had finished when the context call returned');
})));

// A detached child whose spawn fails asynchronously (session dir gone: ENOENT) must be logged, never an uncaught 'error' event that kills the server.
test('detached background spawn failure (session dir missing) is logged and does not crash the process', () => withMode('allow', async p => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await p.hooks.context({ sessionID: 'ses_gone1', system: [] });
    await pollUntil(() => errs.some(e => e.startsWith('bank: backlog sync:') || e.startsWith('bank: curate:')));
  } finally { console.error = prev; }
  assert.ok(errs.some(e => e.startsWith('bank: backlog sync:') || e.startsWith('bank: curate:')), errs.join('\n'));
}, async () => ({ location: { directory: join(tmp('bank-oc-'), 'gone') } })));

test('opencode context: successful lookup starts backlog sync in session dir; main session also syncs skills and starts curate-bg and due audit', () => withMode('allow', async p => {
  await ctxOnce(p, REC_SID);
  await ctxOnce(p, 'ses_child_a');
  await pollUntil(() => p.curates().length >= 1 && p.audits().length >= 1 && p.allCalls().filter(c => c.a.join(' ') === 'backlog sync --bg').length >= 2);
  const cmds = p.allCalls().map(c => c.a.join(' '));
  assert.ok(cmds.includes('skills-sync'));
  assert.ok(cmds.includes('curate-bg --quiet'));
  assert.ok(cmds.includes('audit snapshot --due --bg'));
  assert.equal(cmds.filter(c => c === 'backlog sync --bg').length, 2, 'backlog sync started for both main and child');
  assert.equal(p.curates().length, 1);
  assert.equal(p.audits().length, 1);
  assert.equal(realpathSync(p.curates()[0].cwd), realpathSync(repo));
}));

test('opencode lookup failure: skips backlog sync, curate-bg and audit snapshot until a later lookup succeeds', async () => {
  let fail = true;
  await withMode('allow', async p => {
    await ctxOnce(p, 'ses_lfail');
    assert.equal(p.allCalls().filter(c => ['backlog', 'curate-bg', 'audit'].includes(c.a[0])).length, 0);
    fail = false;
    await ctxOnce(p, 'ses_lfail');
    await pollUntil(() => p.curates().length >= 1 && p.audits().length >= 1 && p.allCalls().some(c => c.a[0] === 'backlog'));
    const cmds = p.allCalls().map(c => c.a[0]);
    assert.equal(cmds.filter(c => c === 'backlog').length, 1);
    assert.equal(cmds.filter(c => c === 'curate-bg').length, 1);
    assert.equal(cmds.filter(c => c === 'audit').length, 1);
  }, async () => { if (fail) throw new Error('down'); return { location: { directory: repo } }; });
});

test('subagent start: injects subagent context and runs subagent-start guard (once per child on opencode)', async () => {
  // Claude Code SubagentStart commands in hooks.json
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  const subCmds = hooksJson.SubagentStart.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]));
  assert.deepEqual(subCmds, ['context subagent --cli claude', 'guard run subagent-start --cli claude']);
  const b = t(), r = mkrepo('subboth');
  mkput(0)(b, 'rules/subboth/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nSUB RULE\n');
  mkput(0)(b, 'guards/global/sg/GUARD.md', '---\nid: sg\nbehaviour: sub\nfact: sub\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: subagent-start\neffect: inject\n---\nsub inject\n');
  mkput(0)(b, 'guards/global/sg/check.mjs', 'export default () => ({ fire: true });\n');
  const cCtx = spawnReal(b, r, ['context', 'subagent', '--cli', 'claude']);
  assert.equal(JSON.parse(cCtx.stdout).hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(JSON.parse(cCtx.stdout).hookSpecificOutput.additionalContext, /SUB RULE/);
  const cGuard = spawnReal(b, r, ['guard', 'run', 'subagent-start', '--cli', 'claude'], { hook_event_name: 'SubagentStart', session_id: 'ses-sub-1', cwd: r });
  assert.match(JSON.parse(cGuard.stdout).hookSpecificOutput.additionalContext, /sub inject/);

  // opencode child runs context subagent + subagent-start guard once
  await withMode('inject', async p => {
    const sys1 = await ctxCall(p, 'ses_child_a');
    assert.match(sys1.map(x => x.text).join('\n'), /g-inj: remember x/);
    const sys2 = await ctxCall(p, 'ses_child_a');
    assert.equal(sys2.some(x => x.text === 'g-inj: remember x'), false);
    assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
    assert.equal(subCalls(p).length, 1);
  });
});

test('opencode marked worker: uses child context and sends agent_id, with top_level_worker: true only when parentless', () => withMarker('1', () => withMode('inject', async p => {
  await ctxCall(p, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, REC_SID);
  await exec(p, 'shell', { command: 'ls' }, 'ses_child_a');
  assert.deepEqual(ctxCalls(p), [['context', 'subagent', '--cli', 'opencode']]);
  const sub = JSON.parse(subCalls(p)[0].input);
  assert.equal(sub.agent_id, REC_SID);
  assert.equal(sub.top_level_worker, true);
  const [topExec, childExec] = p.calls().filter(c => c.a[2] === 'before-tool').map(c => JSON.parse(c.input));
  assert.equal(topExec.agent_id, REC_SID);
  assert.equal(topExec.top_level_worker, true);
  assert.equal(childExec.agent_id, 'ses_child_a');
  assert.equal('top_level_worker' in childExec, false);
}, async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: REC_SID, agent: 'probe-cap' } : {}) }))));
