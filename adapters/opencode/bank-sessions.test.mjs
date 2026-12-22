import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, mkput, mkrepo } from '../../bin/testkit.mjs';
import { readActions } from '../../bin/entity/action-ledger.mjs';
import {
  fx, REC_SID, ev, withEnv, withMarker, pollUntil,
  ctxOnce, curatesAfter, shutdownCalls,
  createHarness,
} from './harness.mjs';

const { t, withStubEnv, withSharedStubEnv, withMode, withCustom } = createHarness({ tmp, mkrepo, mkput, spawnBank: undefined });

test('stubs ignores in-flight dotfile temp entries', () => withSharedStubEnv('none', async p => {
  const d = join(process.env.MEMORY_BANK, 'work/px/log');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, '.2026-11-02-1830-stub-bcdef123.md.66687.tmp'), 'temp');
  assert.equal((await p.stubs(0)).length, 0);
}));

test('compaction leaves one stub with session id and cwd; repeat does not duplicate', () => withSharedStubEnv('log-stub', async p => {
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' });
  const [s] = await p.stubs();
  assert.match(s, /session: ses_abcdef123/); assert.ok(s.includes(`cwd: ${p.r}`));
  const before = p.stubStat();
  await p.hooks.compaction({ sessionID: 'ses_abcdef123' });
  await pollUntil(() => { const st = p.stubStat(); return st.count > 1 || st.ino !== before.ino; });
  assert.equal((await p.stubs()).length, 1);
}));

test('session.execution.succeeded leaves a stub; session.deleted is ignored', async () => {
  await withSharedStubEnv('log-stub', async p1 => {
    p1.emit(ev('session.step.started', 'ses_other0001'));
    p1.emit(ev('session.execution.succeeded', 'ses_end123456'));
    const all = await p1.stubs();
    assert.equal(all.length, 1); assert.match(all[0], /session: ses_end123456/); assert.ok(all[0].includes('session.execution.succeeded'));
  });
  await withSharedStubEnv('log-stub', async p2 => {
    p2.emit(ev('session.deleted', 'ses_del123456'));
    p2.emit(ev('session.execution.succeeded', 'ses_del_sentinel'));
    const got = await p2.stubs(1);
    assert.equal(got.length, 1);
    assert.match(got[0], /session: ses_del_sentinel/);
    assert.equal(got.some(x => x.includes('ses_del123456')), false);
  });
});

test('child session: end events and compaction leave no stub', () => withSharedStubEnv('log-stub', async p => {
  p.children.add('ses_child1');
  p.emit(ev('session.execution.succeeded', 'ses_child1'));
  await p.hooks.compaction({ sessionID: 'ses_child1' });
  p.emit(ev('session.execution.succeeded', 'ses_child_sentinel'));
  const got = await p.stubs(1);
  assert.equal(got.length, 1);
  assert.match(got[0], /session: ses_child_sentinel/);
  assert.equal(got.some(x => x.includes('ses_child1')), false);
}));

test('context-check: checked at turn end from the last step tokens; >= 200k warns in later context calls, cleared by compaction', () => withSharedStubEnv('log-stub,context-check', async p => {
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 40000, cache: { read: 10000 } } }));
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  await p.stubs(1);
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
  p.emit(ev('session.step.ended', 'ses_main1', { tokens: { input: 130000, cache: { read: 75000 } } }));
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
  p.emit(ev('session.execution.succeeded', 'ses_main1'));
  await pollUntil(async () => (await p.system('ses_main1')).includes('context-check: Context'));
  assert.match(await p.system('ses_main1'), /context-check: Context/);
  await p.hooks.compaction({ sessionID: 'ses_main1' });
  assert.doesNotMatch(await p.system('ses_main1'), /context-check: Context/);
}));

test('context-check: turn nudge fires at the turn end with no step tokens, then clears itself on the next turn', () => withEnv({ BANK_TURN_NUDGE_TURNS: '2' }, () => withSharedStubEnv('log-stub,context-check', async p => {
  const sid = 'ses_main1';
  p.emit(ev('session.execution.succeeded', sid));
  await p.stubs(1);
  assert.doesNotMatch(await p.system(sid), /user turns this session/);
  p.emit(ev('session.execution.succeeded', sid));
  await pollUntil(async () => (await p.system(sid)).includes('user turns this session'));
  assert.match(await p.system(sid), /2 user turns this session, no bank log written yet/);
  const before3 = p.stubStat();
  p.emit(ev('session.execution.succeeded', sid));
  await pollUntil(async () => !(await p.system(sid)).includes('user turns this session') && p.stubStat().ino !== before3.ino);
  assert.doesNotMatch(await p.system(sid), /user turns this session/);
})));

test('recorded events: the real stream and the recorded session.get reply run through the adapter', () => withSharedStubEnv('log-stub,context:protocol', async p => {
  assert.match(REC_SID, /^[\w-]{8,}$/);
  for (const k of ['event.session.created', 'event.session.inbox.enqueued', 'event.session.execution.started', 'event.session.instructions.updated', 'event.session.inbox.delivered']) p.emit(fx(k));
  p.emit(fx('event.session.execution.failed'));
  assert.match(await p.system(REC_SID), /# Memory bank protocol/);
  p.emit(ev('session.execution.succeeded', 'ses_rec_sentinel'));
  const got = await p.stubs(1);
  assert.equal(got.length, 1);
  assert.match(got[0], /session: ses_rec_sentinel/);
  assert.equal(got.some(x => x.includes(REC_SID)), false);
}));

test('recorded turn end: session.step.ended then session.execution.succeeded leave one stub for the recorded session and no guard warning below the threshold', () => withSharedStubEnv('log-stub,context-check', async p => {
  const end = fx('event.session.execution.succeeded'), step = fx('event.session.step.ended');
  assert.ok(step.data.tokens.input < 200000);
  p.emit(step); p.emit(end);
  const [s] = await p.stubs();
  assert.match(s, new RegExp(`session: ${end.data.sessionID}`));
  assert.doesNotMatch(await p.system(end.data.sessionID), /context-check: Context/);
}));

test('session end: location.shutdown sends opencode SessionEnd to log-stub for each main session of the process, then sync --bg', () => withMode('allow', async p => {
  p.emit(ev('session.execution.succeeded', REC_SID));
  p.emit(ev('session.execution.succeeded', 'ses_child_a'));
  p.emit(fx('event.location.shutdown'));
  await pollUntil(() => p.allCalls().some(c => c.a[0] === 'sync'));
  const ends = p.allCalls().filter(c => c.a[0] === 'sync' || (c.a[0] === 'log-stub' && JSON.parse(c.input).hook_event_name === 'opencode SessionEnd')).map(c => c.a[0] === 'sync' ? c.a.join(' ') : JSON.parse(c.input).session_id);
  assert.deepEqual(ends.sort(), [REC_SID, 'sync --bg'].sort());
}));

test('session end: sync --bg starts only after the end log-stub exited, so the pushed stub carries closed:', () => withEnv({ BANK_STUB_LOG_STUB: 'slow' }, () => withMode('allow', async p => {
  const a = await shutdownCalls(p);
  assert.ok(a.includes('sync') && a.indexOf('log-stub-done') !== -1 && a.indexOf('log-stub-done') < a.indexOf('sync'), a.join(' '));
})));

test('session end: a hung log-stub delays sync --bg by at most BANK_ADAPTER_TIMEOUT_MS, then sync runs', () => withEnv({ BANK_STUB_LOG_STUB: 'hang', BANK_ADAPTER_TIMEOUT_MS: process.env.BANK_TEST_SHORT_HANG_MS ?? '1500' }, () => withMode('allow', async p => {
  assert.ok((await shutdownCalls(p)).includes('sync'));
})));

test('stream events without a sessionID: no context-check, no log-stub; a later event with one still runs', () => withMode('allow', async p => {
  const noSid = (type, data = {}) => ({ ...ev(type, undefined, data), properties: undefined });
  p.emit(noSid('session.step.ended', { tokens: { input: 999999 } }));
  p.emit(noSid('session.execution.succeeded'));
  p.emit(ev('session.execution.succeeded', REC_SID));
  await pollUntil(() => p.allCalls().some(c => c.a[0] === 'log-stub'));
  const all = p.allCalls();
  const checks = all.filter(c => c.a[0] === 'context-check'), stubs = all.filter(c => c.a[0] === 'log-stub');
  assert.equal(checks.length, 1); assert.equal(JSON.parse(checks[0].input).session_id, REC_SID); assert.equal(JSON.parse(checks[0].input).tokens, undefined);
  assert.equal(stubs.length, 1); assert.equal(JSON.parse(stubs[0].input).session_id, REC_SID);
}));

test('turn end context check: main session emits context-size warning or log nudge, held by opencode for later context calls', () => withEnv({ BANK_TURN_NUDGE_TURNS: '1' }, () => withSharedStubEnv('context-check', async p => {
  const sid = 'ses_main1';
  p.emit(ev('session.step.ended', sid, { tokens: { input: 130000, cache: { read: 75000 } } }));
  p.emit(ev('session.execution.succeeded', sid));
  await pollUntil(async () => {
    const s = await p.system(sid);
    return s.includes('context-check: Context') && s.includes('user turns this session');
  });
  const out = await p.system(sid);
  assert.match(out, /context-check: Context 205k tokens/);
  assert.match(out, /1 user turns this session, no bank log written yet/);
})));

const runReplyCheckTest = async (clearReply) => {
  const stepFile = join(t(), 'step');
  writeFileSync(stepFile, '1');
  const script = `
    import { readFileSync } from 'node:fs';
    if (process.argv[2] === 'context-check') {
      const step = readFileSync(${JSON.stringify(stepFile)}, 'utf8').trim();
      if (step === '1') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'WARN-ONE' } }));
      else if (step === '2') process.stdout.write(${JSON.stringify(clearReply)});
      else if (step === '3') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'WARN-THREE' } }));
    }
  `;
  await withCustom(script, async p => {
    const sys = async () => { const e = { sessionID: REC_SID, system: [] }; await p.hooks.context(e); return e.system.map(x => x.text).join('\n'); };
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(async () => (await sys()).includes('WARN-ONE'));
    assert.match(await sys(), /WARN-ONE/);
    writeFileSync(stepFile, '2');
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(async () => !(await sys()).includes('WARN-ONE'));
    assert.doesNotMatch(await sys(), /WARN-ONE/);
    writeFileSync(stepFile, '3');
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(async () => (await sys()).includes('WARN-THREE'));
    assert.match(await sys(), /WARN-THREE/);
  });
};

test('opencode turn end: empty context-check reply clears prior warning and next turn checks again', () => runReplyCheckTest(''));

test('opencode turn end: invalid context-check reply clears prior warning and next turn checks again', () => runReplyCheckTest('not json {'));

test('compaction: Claude Code runs stub, context-check and pre-compact guard; opencode clears cached context and warning and starts stub', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(hooksJson.PreCompact.flatMap(g => g.hooks.map(h => h.command.split('bank.mjs" ')[1])), ['log-stub', 'context-check', 'guard run pre-compact --cli claude']);
  const log = join(t(), 'cmp.log');
  const script = `
    import { appendFileSync, readFileSync } from 'node:fs';
    const a = process.argv.slice(2), input = readFileSync(0, 'utf8');
    appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
    if (a[0] === 'context' && a[1] === 'skills') process.stdout.write(readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length < 10 ? 'SKILLS-1' : 'SKILLS-2');
    if (a[0] === 'context-check') process.stdout.write(JSON.stringify({ hookSpecificOutput: { additionalContext: 'CTX-WARN' } }));
  `;
  await withCustom(script, async p => {
    const sys = async () => { const e = { sessionID: REC_SID, system: [] }; await p.hooks.context(e); return e.system.map(x => x.text).join('\n'); };
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(async () => (await sys()).includes('CTX-WARN'));
    assert.match(await sys(), /CTX-WARN/);
    await p.hooks.compaction({ sessionID: REC_SID });
    await pollUntil(() => existsSync(log) && readFileSync(log, 'utf8').includes('log-stub'));
    const afterText = await sys();
    assert.doesNotMatch(afterText, /CTX-WARN/);
    assert.match(afterText, /SKILLS-2/, 'cached context was cleared and re-fetched');
    assert.match(readFileSync(log, 'utf8'), /\["log-stub"\]/);
  });
});

test('session end: Claude runs stub then sync --bg; opencode writes turn stubs and shutdown runs end stubs then sync --bg', async () => {
  const hooksJson = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.equal(hooksJson.SessionEnd.length, 1);
  assert.match(hooksJson.SessionEnd[0].hooks[0].command, /log-stub;\s*node .* sync --bg/);
  assert.equal(hooksJson.SessionEnd[0].hooks.length, 1);
  await withEnv({ BANK_STUB_LOG_STUB: 'slow' }, () => withMode('allow', async p => {
    p.emit(ev('session.execution.succeeded', REC_SID));
    await pollUntil(() => p.allCalls().some(c => c.a[0] === 'log-stub-done'));
    p.emit(fx('event.location.shutdown'));
    await pollUntil(() => p.allCalls().some(c => c.a[0] === 'sync'));
    const all = p.allCalls();
    const endStubs = all.filter(c => c.a[0] === 'log-stub' && JSON.parse(c.input).hook_event_name === 'opencode SessionEnd');
    assert.equal(endStubs.length, 1);
    assert.ok(all.some(c => c.a[0] === 'sync' && c.a[1] === '--bg'));
  }));
});

test('invariant: opencode child sessions write no session stubs and start no background curate', async () => {
  await withStubEnv('log-stub', async p => {
    const SENTINEL = 'ses_main_sentinel';
    await p.system(SENTINEL);
    p.children.add('ses_child_inv');
    await p.system('ses_child_inv');
    p.emit(ev('session.execution.succeeded', 'ses_child_inv'));
    await p.hooks.compaction({ sessionID: 'ses_child_inv' });
    await withMarker('1', async () => {
      await p.system(REC_SID);
      p.emit(ev('session.execution.succeeded', REC_SID));
      await p.hooks.compaction({ sessionID: REC_SID });
    });
    p.emit(ev('session.execution.succeeded', SENTINEL));
    const got = await p.stubs(1);
    const all = await p.stubs(1);
    assert.ok(got.some(s => s.includes(`session: ${SENTINEL}`)));
    assert.equal(all.some(s => s.includes('ses_child_inv') || s.includes(REC_SID)), false);
  });
  await withMode('allow', async m => {
    await ctxOnce(m, 'ses_child_a');
    await withMarker('1', () => ctxOnce(m, REC_SID));
    await ctxOnce(m, 'ses_main_sent2');
    const curates = await curatesAfter(m, 1);
    assert.equal(curates.length, 1);
  });
});

test('opencode pid file: writes {pid, sessionId, cwd} under .cache/opencode-sessions/<pid>.json, overwrites with latest session, ignores subagents', () => withStubEnv('none', async p => {
  const bank = process.env.MEMORY_BANK;
  const pidFile = join(bank, '.cache', 'opencode-sessions', `${process.pid}.json`);
  await p.system('ses_pid_first');
  assert.equal(existsSync(pidFile), true, 'pid file created on session event');
  assert.equal(readFileSync(join(bank, '.cache', '.gitignore'), 'utf8'), '*\n', '.cache is self-gitignored');
  assert.deepEqual(JSON.parse(readFileSync(pidFile, 'utf8')), { pid: process.pid, sessionId: 'ses_pid_first', cwd: p.r });

  p.children.add('ses_pid_sub');
  await p.system('ses_pid_sub');
  assert.deepEqual(JSON.parse(readFileSync(pidFile, 'utf8')), { pid: process.pid, sessionId: 'ses_pid_first', cwd: p.r });

  await p.system('ses_pid_second');
  assert.deepEqual(JSON.parse(readFileSync(pidFile, 'utf8')), { pid: process.pid, sessionId: 'ses_pid_second', cwd: p.r });

  p.emit(ev('session.created', 'ses_pid_third'));
  await pollUntil(() => JSON.parse(readFileSync(pidFile, 'utf8')).sessionId === 'ses_pid_third');
  assert.deepEqual(JSON.parse(readFileSync(pidFile, 'utf8')), { pid: process.pid, sessionId: 'ses_pid_third', cwd: p.r });
}));

test('opencode pid file: repeated cached session hits and shutdown do not rewrite <pid>.json', () => withMode('allow', async p => {
  const bank = process.env.MEMORY_BANK;
  const pidFile = join(bank, '.cache', 'opencode-sessions', `${process.pid}.json`);
  await ctxOnce(p, 'ses_pid_once');
  const ino1 = statSync(pidFile).ino;

  await p.hooks.compaction({ sessionID: 'ses_pid_once' });
  await ctxOnce(p, 'ses_pid_once');
  assert.equal(statSync(pidFile).ino, ino1, 'cached session hit must not rewrite pid file');

  p.emit(ev('session.execution.succeeded', 'ses_pid_once'));
  p.emit(fx('event.location.shutdown'));
  await pollUntil(() => p.allCalls().some(c => c.a[0] === 'sync'));
  assert.equal(statSync(pidFile).ino, ino1, 'shutdown must not rewrite pid file');
}));

test('opencode subagent session.inbox.enqueued (completed and failed) calls ledger-hook from recorded fixture', () => withMode('allow', async p => {
  const enq = fx('event.session.inbox.enqueued-subagent');
  const findStop = status => p.allCalls().find(c => {
    if (c.a[0] !== 'ledger-hook') return false;
    try { const j = JSON.parse(c.input); return j.hook_event_name === 'SubagentStop' && j.status === status; } catch { return false; }
  });

  p.emit({ ...enq, data: { ...enq.data, sessionID: 'ses_parent_fx' } });
  const doneCall = await pollUntil(() => findStop('completed'));
  assert.ok(doneCall, 'completed subagent inbox event must invoke ledger-hook');
  const donePayload = JSON.parse(doneCall.input);
  assert.equal(donePayload.agent_id, 'ses_ddd750006ffeOPbQnoBMBJAnDD');
  assert.equal(donePayload.session_id, 'ses_parent_fx');
  assert.equal(donePayload.status, 'completed');

  const failedEnq = structuredClone(enq);
  failedEnq.data.sessionID = 'ses_parent_fx';
  failedEnq.data.item.payload.metadata.state = 'failed';
  p.emit(failedEnq);
  const failCall = await pollUntil(() => findStop('failed'));
  assert.ok(failCall, 'failed subagent inbox event must invoke ledger-hook');
  const failPayload = JSON.parse(failCall.input);
  assert.equal(failPayload.agent_id, 'ses_ddd750006ffeOPbQnoBMBJAnDD');
  assert.equal(failPayload.session_id, 'ses_parent_fx');
  assert.equal(failPayload.status, 'failed');
}));

test('opencode reviewer subagent dispatch and inbox completion record APPROVE, CHANGES and REJECT in the real ledger', async () => {
  const bank = t(), repo = mkrepo('oc-review-verdicts');
  await withMode('allow', p => withEnv({ MEMORY_BANK: bank, BANK_STUB_REAL: 'ledger-hook', ORCA_TERMINAL_HANDLE: '' }, async () => {
    const parentSid = 'ses_parent_oc_rev';
    const verdicts = ['APPROVE', 'CHANGES', 'REJECT'];
    for (const verdict of verdicts) {
      const childID = `ses_rev_${verdict.toLowerCase()}`;
      const afterEv = fx('hook.tool.execute.after-subagent');
      afterEv.sessionID = parentSid;
      afterEv.input.prompt = 'Read prompts/agents/reviewer.md and act as that role.';
      afterEv.result.output.sessionID = childID;
      afterEv.result.metadata.sessionID = childID;
      await p.tools['execute.after'](afterEv);

      const enqEv = fx('event.session.inbox.enqueued-subagent');
      enqEv.data.sessionID = parentSid;
      enqEv.data.item.payload.metadata.childID = childID;
      enqEv.data.item.payload.text = `<background-result kind="subagent" sessionID="${childID}" state="completed" description="review">\nVERDICT: ${verdict}\nREVIEWED: 1111111..2222222\n</background-result>`;
      p.emit(enqEv);

      const hit = await pollUntil(() => readActions({ project: 'oc-review-verdicts', bank }).find(r => r.action === 'review' && r.meta?.child_session === childID));
      assert.ok(hit, `expected review row for ${verdict}`);
    }
    const reviews = readActions({ project: 'oc-review-verdicts', bank }).filter(r => r.action === 'review');
    assert.deepEqual(
      reviews.map(r => [r.action, r.meta?.child_session, r.meta?.verdict]),
      verdicts.map(v => ['review', `ses_rev_${v.toLowerCase()}`, v]),
    );
  }), async () => ({ location: { directory: repo } }));
});

test('opencode plugin reload disposes previous event subscriptions and hooks so one subagent completion writes one SubagentStop and one unit:done/review row', async () => {
  await withMode('allow', async p => {
    await p.reload();
    const enq = fx('event.session.inbox.enqueued-subagent');
    p.emit({ ...enq, data: { ...enq.data, sessionID: 'ses_parent_reload' } });
    await p.flush();
    const stops = p.allCalls().filter(c => {
      if (c.a[0] !== 'ledger-hook') return false;
      try { const j = JSON.parse(c.input); return j.hook_event_name === 'SubagentStop' && j.session_id === 'ses_parent_reload'; } catch { return false; }
    });
    assert.equal(stops.length, 1, `expected 1 SubagentStop after reload, got ${stops.length}`);
    assert.ok(p.hookDisposed.includes('session:context'), 'expected previous hook disposers to run on reload');
  });

  const bank = t(), repo = mkrepo('oc-reload-ledger');
  await withMode('allow', p => withEnv({ MEMORY_BANK: bank, BANK_STUB_REAL: 'ledger-hook', ORCA_TERMINAL_HANDLE: '' }, async () => {
    await p.reload();
    const parentSid = 'ses_parent_oc_reload';
    const childID = 'ses_rev_reload_once';
    const afterEv = fx('hook.tool.execute.after-subagent');
    afterEv.sessionID = parentSid;
    afterEv.input.prompt = 'Read prompts/agents/reviewer.md and act as that role.';
    afterEv.result.output.sessionID = childID;
    afterEv.result.metadata.sessionID = childID;
    await p.tools['execute.after'](afterEv);

    const enqEv = fx('event.session.inbox.enqueued-subagent');
    enqEv.data.sessionID = parentSid;
    enqEv.data.item.payload.metadata.childID = childID;
    enqEv.data.item.payload.text = `<background-result kind="subagent" sessionID="${childID}" state="completed" description="review">\nVERDICT: APPROVE\nREVIEWED: 1111111..2222222\n</background-result>`;
    p.emit(enqEv);
    await p.flush();

    const rows = readActions({ project: 'oc-reload-ledger', bank });
    const unitDone = rows.filter(r => r.action === 'unit:done' && r.meta?.child_session === childID);
    const reviews = rows.filter(r => r.action === 'review' && r.meta?.child_session === childID);
    assert.equal(unitDone.length, 1, `expected 1 unit:done row, got ${unitDone.length}`);
    assert.equal(reviews.length, 1, `expected 1 review row, got ${reviews.length}`);
  }), async () => ({ location: { directory: repo } }));
});
