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

const { t, repo, withStubEnv, withReal, withMode, withSharedMode, recordedGet, spawnReal } = createHarness({ tmp, mkrepo, mkput, spawnBank });

let childCtxPromise = null;
const getChildCtxRun = () => (childCtxPromise ??= withSharedMode('inject', async p => {
  const sys1 = await ctxCall(p, 'ses_child_a');
  const sys2 = await ctxCall(p, 'ses_child_a');
  return { sys1, sys2, ctx: ctxCalls(p), sub: subCalls(p) };
}));

let mainCtxPromise = null;
const getMainCtxRun = () => (mainCtxPromise ??= withSharedMode('inject', async p => {
  const sys1 = await ctxCall(p, 'ses_bg1');
  await ctxCall(p, 'ses_bg1');
  const ctxAfterMain = ctxCalls(p);
  const subAfterMain = subCalls(p);
  await ctxOnce(p, 'ses_child_bg');
  await pollUntil(() => p.curates().length >= 1 && p.audits().length >= 1 && p.allCalls().filter(c => c.a.join(' ') === 'backlog sync --bg').length >= 2);
  const cmdsAfterPair = p.allCalls().map(c => c.a.join(' '));
  const curatesAfterPair = p.curates();
  const auditsAfterPair = p.audits();
  await ctxOnce(p, 'ses_bg2');
  const curates2 = await curatesAfter(p, 2);
  const audits2 = p.audits();
  return { sys1, ctxAfterMain, subAfterMain, cmdsAfterPair, curatesAfterPair, auditsAfterPair, curates2, audits2 };
}));

let lookupFailPromise = null;
const getLookupFailRun = () => (lookupFailPromise ??= (async () => {
  let fail = true;
  return withMode('allow', async p => {
    await ctxOnce(p, 'ses_bgf');
    const callsWhileFailing = p.allCalls();
    await ctxOnce(p, 'ses_bgf');
    fail = false;
    await ctxOnce(p, 'ses_bgf');
    await pollUntil(() => p.curates().length >= 1 && p.audits().length >= 1 && p.allCalls().some(c => c.a[0] === 'backlog'));
    const cmdsAfterFirstOk = p.allCalls().map(c => c.a[0]);
    await ctxOnce(p, 'ses_bgf');
    await ctxOnce(p, 'ses_bgsentinel');
    const curates2 = await curatesAfter(p, 2);
    return { callsWhileFailing, cmdsAfterFirstOk, curates2 };
  }, async () => { if (fail) throw new Error('down'); return { location: { directory: repo } }; });
})());

let markedWorkerPromise = null;
const getMarkedWorkerRun = () => (markedWorkerPromise ??= withMarker('1', () => withMode('inject', async p => {
  await ctxCall(p, REC_SID);
  const ctx1 = ctxCalls(p);
  await Promise.all([
    ctxCall(p, REC_SID),
    exec(p, 'shell', { command: 'ls' }, REC_SID),
    exec(p, 'shell', { command: 'ls' }, 'ses_child_a'),
  ]);
  const bySid = new Map(p.calls().filter(c => c.a[2] === 'before-tool').map(x => { const j = JSON.parse(x.input); return [j.session_id, j]; }));
  return { ctx1, ctx2: ctxCalls(p), sub: subCalls(p), top: bySid.get(REC_SID), child: bySid.get('ses_child_a') };
}, /** @param {{ sessionID?: string }} [arg] */ async ({ sessionID } = {}) => ({ ...fx('session.get'), location: { directory: repo }, ...(sessionID === 'ses_child_a' ? { parentID: REC_SID, agent: 'probe-cap' } : {}) }))));

test('subagent-start: a child session first context call pushes the guard message and sends the canonical payload', async () => {
  const { sys1, sub } = await getChildCtxRun();
  assert.deepEqual(sys1.at(-1), { type: 'text', text: 'g-inj: remember x' });
  const [c, ...rest] = sub;
  assert.equal(rest.length, 0);
  assert.deepEqual(c.a, ['guard', 'run', 'subagent-start', '--cli', 'opencode']);
  assert.deepEqual(JSON.parse(c.input), { hook_event_name: 'SubagentStart', session_id: 'ses_child_a', cwd: repo, agent_id: 'ses_child_a', agent_type: 'probe-cap' });
});
test('subagent-start: the second context call of the same child runs no guard and pushes nothing', async () => {
  const { sys2, sub } = await getChildCtxRun();
  assert.equal(sys2.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(sub.length, 1);
});
test('subagent-start: a main session never runs the guard', async () => {
  const { sys1, subAfterMain } = await getMainCtxRun();
  assert.equal(sys1.some(x => x.text === 'g-inj: remember x'), false);
  assert.equal(subAfterMain.length, 0);
});
test('subagent-start: crash, garbage and hang leave e.system unchanged, and the child is still marked done', () => withEnv({ BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SUBAGENT_HANG_MS ?? '6000' }, () => withSharedMode('by-sid', async p => {
  const modes = ['crash', 'garbage', 'hang'];
  await Promise.all(modes.map(async m => {
    const sid = `ses_child__${m}`;
    assert.deepEqual(await ctxCall(p, sid), [], m);
    assert.deepEqual(await ctxCall(p, sid), [], m);
  }));
  const seen = subCalls(p).map(c => JSON.parse(c.input).session_id);
  for (const m of modes) assert.equal(seen.filter(s => s === `ses_child__${m}`).length, 1, m);
})));

const fakeGhBin = () => {
  const bin = join(tmp(), 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), ['#!/bin/sh', 'echo "$PWD $@" >> "$GH_LOG"', 'while [ -n "$GH_GATE" ] && [ ! -e "$GH_GATE" ]; do sleep 0.02; done', 'echo done >> "$GH_DONE"', 'if [ "$1" = pr ]; then printf "[]"; else printf \'{"defaultBranchRef":{"name":"main"}}\'; fi', ''].join('\n'));
  chmodSync(join(bin, 'gh'), 0o755);
  return bin;
};
const PR_LIST = /pr list --head feat-s --state all/g;
const ghSeen = (log, re) => pollUntil(() => existsSync(log) && re.test(readFileSync(log, 'utf8')));
const linkItem = (bank, repo) => {
  const k = mkput(0);
  k(bank, 'work/px/backlog/a.md', '# a\n\nTodo:\n');
  k(bank, 'work/px/backlog/a.claim', `feat-s\ncheckout: ${realpathSync(join(repo, '.git'))}\nlinked: 2026-11-01T00:00:00.000Z\n`);
};
let syncRepo = null;
const getSyncRepo = () => (syncRepo ??= mkrepo('px'));
let cachedFakeGh = null;
const getFakeGhBin = () => (cachedFakeGh ??= fakeGhBin());

test('context hook spawns backlog sync --bg in the session dir: detached, context returns before gh ends, one spawn per session start, non-git dir fails open', async () => {
  const b = t(), repoX = getSyncRepo(), plainDir = t(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  const env = { MEMORY_BANK: b, PATH: getFakeGhBin() + ':' + process.env.PATH, GH_LOG: log, GH_GATE: gate, GH_DONE: done };
  await withReal('backlog:sync,context:glossary', async p => {
    const text = await p.system('ses_sync1');
    assert.ok(text.length > 0, 'context is non-empty');
    assert.ok(await ghSeen(log, /repo view/), 'sync reached gh');
    assert.ok(!existsSync(done), 'gh is still blocked on the gate: context did not wait for it');
    writeFileSync(gate, '');
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all/), 'sync reached gh pr list');
    assert.ok(readFileSync(log, 'utf8').includes(realpathSync(repoX) + '/.git pr list'), 'gh ran in the session repo (sync runs it in the checkout .git dir)');
    await p.system('ses_sync1');
    await p.system('ses_sync3');
    assert.ok(await ghSeen(log, /pr list --head feat-s --state all[\s\S]*pr list --head feat-s --state all/), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 2, 'cached call must not spawn again');
  }, { dir: repoX, env });
  await withReal('backlog:sync', async plain => {
    assert.equal(typeof await plain.system('ses_sync2'), 'string');
  }, { dir: plainDir, env });
});

test('context hook spawns no backlog sync while the session lookup fails (nothing is cached, so every call would respawn)', async () => {
  const b = t(), repoX = getSyncRepo(), log = join(tmp(), 'gh.log'), gate = join(tmp(), 'gate'), done = join(tmp(), 'gh.done');
  linkItem(b, repoX);
  writeFileSync(gate, '');
  const env = { MEMORY_BANK: b, PATH: getFakeGhBin() + ':' + process.env.PATH, GH_LOG: log, GH_GATE: gate, GH_DONE: done };
  let fail = true;
  await withReal('backlog:sync', async p => {
    await p.hooks.context({ sessionID: 'ses_fail1', system: [] });
    await p.hooks.context({ sessionID: 'ses_fail1', system: [] });
    fail = false;
    await p.hooks.context({ sessionID: 'ses_ok1', system: [] });
    assert.ok(await ghSeen(log, PR_LIST), 'sentinel spawn reached gh');
    assert.equal((readFileSync(log, 'utf8').match(PR_LIST) ?? []).length, 1, 'failing lookup must not spawn');
  }, { dir: repoX, env, get: async () => { if (fail) throw new Error('down'); return { location: { directory: repoX } }; } });
});

test('context policy: a child session first context call runs one `context subagent --cli opencode`, no skills-sync', async () => {
  assert.deepEqual((await getChildCtxRun()).ctx, [['context', 'subagent', '--cli', 'opencode']]);
});
test('context policy: the main session runs the five context commands plus skills-sync', async () => {
  const got = (await getMainCtxRun()).ctxAfterMain.map(a => a.join(' ')).sort();
  assert.deepEqual(got, ['context glossary', 'context glossary --inbox', 'context protocol', 'context rules --global', 'context skills', 'skills-sync']);
});

test('context hook spawns curate-bg --quiet once per session: two calls spawn once, a second session spawns again, a child session spawns none', async () => {
  const { curates2: c, audits2 } = await getMainCtxRun();
  assert.equal(c.length, 2);
  assert.deepEqual(c.map(x => x.a), [['curate-bg', '--quiet'], ['curate-bg', '--quiet']]);
  assert.equal(realpathSync(c[0].cwd), realpathSync(repo));
  assert.deepEqual(audits2.map(x => x.a), [['audit', 'snapshot', '--due', '--bg'], ['audit', 'snapshot', '--due', '--bg']], 'audit snapshot --due --bg follows the same once-per-main-session gate');
});

test('context hook spawns curate-bg --quiet once when the first session lookup fails and the second succeeds', async () => {
  assert.equal((await getLookupFailRun()).curates2.length, 2);
});

test('marked session: first context call runs one context subagent --cli opencode --worker, no skills-sync', async () => {
  assert.deepEqual((await getMarkedWorkerRun()).ctx1, [['context', 'subagent', '--cli', 'opencode', '--worker']]);
});
test('marked session: second context call keeps the subagent set and runs no second subagent-start', async () => {
  const { ctx2, sub } = await getMarkedWorkerRun();
  assert.deepEqual(ctx2, [['context', 'subagent', '--cli', 'opencode', '--worker']]);
  assert.equal(sub.length, 1);
});
test('unmarked main session: execute.before sends no top_level_worker', () => withSharedMode('allow', async p => {
  await exec(p, 'shell', { command: 'ls' }, 'ses_unmarked_tlw');
  const c = JSON.parse(p.calls().at(-1).input);
  assert.equal('top_level_worker' in c, false);
}));
test('marked session: turn end leaves no stub', () => withStubEnv('log-stub', async p => {
  const SENTINEL = 'ses_sentinel01';
  await p.system(SENTINEL);
  await withMarker('1', async () => {
    p.emit(ev('session.execution.succeeded', REC_SID));
    p.emit(ev('session.execution.succeeded', SENTINEL));
    const got = await p.stubs(1);
    const all = await p.stubs(1);
    assert.ok(got.some(x => x.includes(`session: ${SENTINEL}`)), 'sentinel stub written');
    assert.equal(all.some(x => x.includes(`session: ${REC_SID}`)), false);
  });
}));
test('marked session: no curate-bg', () => withMode('allow', async p => {
  await withMarker('1', () => ctxOnce(p, REC_SID));
  await ctxOnce(p, 'ses_sentinel_bg');
  assert.equal((await curatesAfter(p, 1)).length, 1, 'only the unmarked sentinel spawned curate-bg');
  assert.equal(p.audits().length, 1, 'audit snapshot follows the same gate: only the unmarked sentinel spawned it');
}, recordedGet));
test('BANK_DISPATCH=0 and empty are not marked: the main set runs', () => withMode('allow', async p => {
  let prev = 0;
  for (const [i, v] of ['0', ''].entries()) {
    await withMarker(v, () => ctxCall(p, `${REC_SID}-unm-${i}`));
    const slice = ctxCalls(p).slice(prev);
    prev += slice.length;
    assert.deepEqual(slice.map(a => a.join(' ')).sort(), MAIN_SET, `BANK_DISPATCH=${JSON.stringify(v)}`);
  }
}, recordedGet));

test('context policy: the main session system text waits for a slow skills-sync to finish', () => withEnv({ BANK_STUB_SKILLS_SYNC: 'slow' }, () => withSharedMode('allow', async p => {
  await ctxCall(p, 'ses_slow_sync');
  assert.ok(p.allCalls().some(c => c.a[0] === 'skills-sync-done'), 'skills-sync had finished when the context call returned');
})));

test('detached background spawn failure (session dir missing) is logged and does not crash the process', () => withMode('allow', async p => {
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await p.hooks.context({ sessionID: 'ses_gone1', system: [] });
    await pollUntil(() => errs.some(e => e.startsWith('bank: backlog sync:') || e.startsWith('bank: curate:')));
  } finally { console.error = prev; }
  assert.ok(errs.some(e => e.startsWith('bank: backlog sync:') || e.startsWith('bank: curate:')), errs.join('\n'));
}, async () => ({ location: { directory: join(tmp('bank-oc-'), 'gone') } })));

test('opencode context: successful lookup starts backlog sync in session dir; main session also syncs skills and starts curate-bg and due audit', async () => {
  const { cmdsAfterPair: cmds, curatesAfterPair: curates, auditsAfterPair: audits } = await getMainCtxRun();
  assert.ok(cmds.includes('skills-sync'));
  assert.ok(cmds.includes('curate-bg --quiet'));
  assert.ok(cmds.includes('audit snapshot --due --bg'));
  assert.equal(cmds.filter(c => c === 'backlog sync --bg').length, 2, 'backlog sync started for both main and child');
  assert.equal(curates.length, 1);
  assert.equal(audits.length, 1);
  assert.equal(realpathSync(curates[0].cwd), realpathSync(repo));
});

test('opencode lookup failure: skips backlog sync, curate-bg and audit snapshot until a later lookup succeeds', async () => {
  const { callsWhileFailing, cmdsAfterFirstOk: cmds } = await getLookupFailRun();
  assert.equal(callsWhileFailing.filter(c => ['backlog', 'curate-bg', 'audit'].includes(c.a[0])).length, 0);
  assert.equal(cmds.filter(c => c === 'backlog').length, 1);
  assert.equal(cmds.filter(c => c === 'curate-bg').length, 1);
  assert.equal(cmds.filter(c => c === 'audit').length, 1);
});

test('subagent start: injects subagent context and runs subagent-start guard (once per child on opencode)', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  const subCmds = hooksJson.SubagentStart.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1]));
  assert.deepEqual(subCmds, ['context subagent --cli claude', 'ledger-hook --cli=claude', 'guard run subagent-start --cli claude']);
  const b = t(), r = mkrepo('subboth');
  mkput(0)(b, 'rules/subboth/r.md', '---\nsource: x\ncreated: 2026-01-01\n---\nSUB RULE\n');
  mkput(0)(b, 'guards/global/sg/GUARD.md', '---\nid: sg\nbehaviour: sub\nfact: sub\nparent: p\nsource: user\ncreated: 2026-11-01\nevent: subagent-start\neffect: inject\n---\nsub inject\n');
  mkput(0)(b, 'guards/global/sg/check.mjs', 'export default () => ({ fire: true });\n');
  const cCtx = spawnReal(b, r, ['context', 'subagent', '--cli', 'claude']);
  assert.equal(JSON.parse(cCtx.stdout).hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(JSON.parse(cCtx.stdout).hookSpecificOutput.additionalContext, /SUB RULE/);
  const cGuard = spawnReal(b, r, ['guard', 'run', 'subagent-start', '--cli', 'claude'], { hook_event_name: 'SubagentStart', session_id: 'ses-sub-1', cwd: r });
  assert.match(JSON.parse(cGuard.stdout).hookSpecificOutput.additionalContext, /sub inject/);

  const { sys1, sys2, ctx, sub } = await getChildCtxRun();
  assert.match(sys1.map(x => x.text).join('\n'), /g-inj: remember x/);
  assert.equal(sys2.some(x => x.text === 'g-inj: remember x'), false);
  assert.deepEqual(ctx, [['context', 'subagent', '--cli', 'opencode']]);
  assert.equal(sub.length, 1);
});

test('opencode marked worker: uses child context and sends agent_id, with top_level_worker: true only when parentless', async () => {
  const { ctx2, sub, top: topExec, child: childExec } = await getMarkedWorkerRun();
  assert.deepEqual(ctx2, [['context', 'subagent', '--cli', 'opencode', '--worker']]);
  const s = JSON.parse(sub[0].input);
  assert.equal(s.agent_id, REC_SID);
  assert.equal(s.top_level_worker, true);
  assert.equal(topExec.agent_id, REC_SID);
  assert.equal(topExec.top_level_worker, true);
  assert.equal(childExec.agent_id, 'ses_child_a');
  assert.equal('top_level_worker' in childExec, false);
});

test('opencode marked worker and real child subagent in group memory get compact me.md and guide without Replies/Decisions or protocol', async () => {
  const b = t(), home = t(), r = mkrepo('oc-grp-worker');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  const put = mkput(0);
  put(b, 'me.md', '## Replies\n- REPLIES_WORD\n\n## Decisions\n- DECISIONS_WORD\n\n## Evidence\n- BEFORE_ACTING_WORD\n');
  put(b, 'groups/cds/group.json', JSON.stringify({ repos: [r], bots: [] }));
  put(b, 'groups/cds/guide.md', '## Guide\n- GUIDE_WORD\n');
  put(b, 'groups/cds/inbox.jsonl', JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_WORD' }) + '\n');
  const env = { ...process.env, MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: 'term_oc_grp', BANK_DISPATCH: undefined, ORCA_AGENT_LAUNCH: undefined, BANK_ROLE_MAP_WAIT_MS: undefined };
  const reg = spawnBank(['role-register', '--terminal', 'term_oc_grp', '--role', 'implementer'], { env: { ...process.env, MEMORY_BANK: b, HOME: home }, cwd: r });
  assert.equal(reg.status, 0, reg.stderr);
  await withReal('context:role,context:subagent', async p => {
    const worker = await p.system('ses_oc_grp_worker');
    assert.match(worker, /BEFORE_ACTING_WORD/);
    assert.match(worker, /# Group cds guide/);
    assert.match(worker, /GUIDE_WORD/);
    assert.doesNotMatch(worker, /## Replies|REPLIES_WORD/);
    assert.doesNotMatch(worker, /## Decisions|DECISIONS_WORD/);
    assert.doesNotMatch(worker, /Group memory protocol/);
    assert.doesNotMatch(worker, /Said today/);
    const child = await p.system('ses_oc_grp_child');
    assert.match(child, /BEFORE_ACTING_WORD/);
    assert.match(child, /# Group cds guide/);
    assert.match(child, /GUIDE_WORD/);
    assert.doesNotMatch(child, /## Replies|REPLIES_WORD/);
    assert.doesNotMatch(child, /## Decisions|DECISIONS_WORD/);
    assert.doesNotMatch(child, /Group memory protocol/);
    assert.doesNotMatch(child, /Said today/);
  }, {
    dir: r,
    env,
    get: async (/** @type {{ sessionID?: string }} */ { sessionID } = {}) => ({
      ...fx('session.get'),
      location: { directory: r },
      ...(sessionID === 'ses_oc_grp_child' ? { parentID: 'ses_oc_grp_worker', agent: 'probe-cap' } : {}),
    }),
  });
});

test('opencode main session in group memory gets me.md, inbox and guide from separate context commands', async () => {
  const b = t(), home = t(), r = mkrepo('oc-grp-main');
  mkdirSync(join(home, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(home, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  const put = mkput(0);
  put(b, 'me.md', '## Replies\n- REPLIES_WORD\n\n## Decisions\n- DECISIONS_WORD\n');
  put(b, 'groups/cds/group.json', JSON.stringify({ repos: [r], bots: [] }));
  put(b, 'groups/cds/guide.md', '## Guide\n- GUIDE_WORD\n');
  put(b, 'groups/cds/inbox.jsonl', JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_WORD' }) + '\n');
  const env = { ...process.env, MEMORY_BANK: b, HOME: home, ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: undefined, BANK_DISPATCH: undefined, ORCA_AGENT_LAUNCH: undefined };
  await withReal('context:glossary,context:protocol,context:rules,context:skills', async p => {
    const out = await p.system('ses_oc_grp_main');
    assert.match(out, /REPLIES_WORD/);
    assert.match(out, /DECISIONS_WORD/);
    assert.match(out, /## Said today/);
    assert.match(out, /INBOX_WORD/);
    assert.match(out, /# Group cds guide/);
    assert.match(out, /GUIDE_WORD/);
  }, {
    dir: r,
    env,
    get: async () => ({ ...fx('session.get'), location: { directory: r } }),
  });
});

test('reportError: missing session dir still records opencode error signal in MEMORY_BANK', async () => {
  const bank = t();
  const gone = join(t(), 'gone');
  const hooks = {};
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withEnv({ MEMORY_BANK: bank }, async () => {
      const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
      await plugin.setup({
        location: { directory: gone },
        session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: gone } }) },
        tool: { hook() {} },
        permission: { hook() {} },
        event: { subscribe: async function* () {} },
      });
      await hooks.context({ sessionID: 'ses_gone_sig', system: [] });
      const { readSignals } = await import('../../bin/entity/guard-signal.mjs');
      await pollUntil(() => readSignals(bank).some(r => r.cli === 'opencode' && r.kind === 'error' && r.guard === '-'));
      const sigs = readSignals(bank).filter(r => r.cli === 'opencode' && r.kind === 'error' && r.guard === '-');
      assert.ok(sigs.length >= 1, 'expected opencode error signal to land despite missing cwd');
    });
  } finally { console.error = prev; }
});

test('latency: a hook event writes an opencode latency signal with ms > 0', async () => {
  const bank = t();
  const gone = join(t(), 'gone');
  const hooks = {}, tools = {};
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withEnv({ MEMORY_BANK: bank }, async () => {
      const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
      await plugin.setup({
        location: { directory: gone },
        session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: gone } }) },
        tool: { hook: (n, f) => { tools[n] = f; } },
        permission: { hook() {} },
        event: { subscribe: async function* () {} },
      });
      await tools['execute.before']({ sessionID: 'ses_lat_sig', tool: 'read', input: { filePath: 'x' } });
      const { readSignals } = await import('../../bin/entity/guard-signal.mjs');
      await pollUntil(() => readSignals(bank).some(r => r.cli === 'opencode' && r.kind === 'latency'));
      const rows = readSignals(bank).filter(r => r.cli === 'opencode' && r.kind === 'latency');
      assert.ok(rows.length >= 1 && rows.every(r => r.event && r.ms > 0), 'expected latency rows with event and ms > 0');
    });
  } finally { console.error = prev; }
});

test('latency: session context load writes an opencode SessionStart latency signal', async () => {
  const bank = t();
  const gone = join(t(), 'gone');
  const hooks = {}, tools = {};
  const errs = [], prev = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    await withEnv({ MEMORY_BANK: bank }, async () => {
      const { default: plugin } = /** @type {{ default: { setup: (ctx: Record<string, unknown>) => Promise<void> } }} */ (/** @type {unknown} */ (await import('./bank.js')));
      await plugin.setup({
        location: { directory: gone },
        session: { hook: (n, f) => { hooks[n] = f; }, get: async () => ({ location: { directory: gone } }) },
        tool: { hook: (n, f) => { tools[n] = f; } },
        permission: { hook() {} },
        event: { subscribe: async function* () {} },
      });
      await hooks.context({ sessionID: 'ses_lat_ss', system: [] });
      const { readSignals } = await import('../../bin/entity/guard-signal.mjs');
      await pollUntil(() => readSignals(bank).some(r => r.cli === 'opencode' && r.kind === 'latency' && r.event === 'SessionStart'));
      const rows = readSignals(bank).filter(r => r.cli === 'opencode' && r.kind === 'latency' && r.event === 'SessionStart');
      assert.ok(rows.length >= 1 && rows.every(r => r.event && r.ms > 0), 'expected latency rows with event and ms > 0');
    });
  } finally { console.error = prev; }
});
