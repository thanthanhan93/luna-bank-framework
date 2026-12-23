import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkrepo, spawnBank, tmp } from '../../bin/testkit.mjs';
import { readActions } from '../../bin/entity/action-ledger.mjs';
import { readToolEvents } from '../../bin/entity/tool-event.mjs';
import { writeSpawningMarker } from '../../bin/entity/role-map.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const ms = Number(process.env.BANK_ADAPTER_TIMEOUT_MS) || 30000;
const fresh = () => tmp('agy-adapter-');
const home = tmp('agy-home-');
const fakeBin = tmp('agy-bin-');
writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
const baseEnv = {
  ...process.env,
  HOME: home,
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  BANK_OPENCODE_DB: join(home, 'none.db'),
  BANK_AGY_DIR: join(home, 'none-agy'),
  PATH: `${fakeBin}:${process.env.PATH}`,
  BANK_ADAPTER_TIMEOUT_MS: String(ms),
};
const fxCache = new Map();
const fixture = (name, cwd) => {
  let raw = fxCache.get(name);
  if (!raw) { raw = JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8')); fxCache.set(name, raw); }
  return { ...structuredClone(raw), cwd };
};

function invoke(bank, event, extraEnv = {}) {
  return new Promise((ok, no) => {
    const env = { ...baseEnv, MEMORY_BANK: bank, ...extraEnv };
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
    const c = execFile(process.execPath, [join(here, 'bank.mjs')], { encoding: 'utf8', env, timeout: ms * 3 }, (err, stdout, stderr) => {
      if (err) return no(new Error(`exit ${err.code}: ${stderr || err.message}`));
      ok(stdout);
    });
    c.stdin.on('error', () => {});
    c.stdin.end(JSON.stringify(event));
  });
}
function guard(bank, id, fm, check) {
  const d = join(bank, 'guards/global', id); mkdirSync(d, { recursive: true });
  const head = Object.entries({ id, behaviour: 'b', fact: 'f', parent: 'user order', source: 'user order', created: '2026-11-25', ...fm }).map(([k, v]) => `${k}: ${v}`).join('\n');
  writeFileSync(join(d, 'GUARD.md'), `---\n${head}\n---\n${id} says no\n`);
  if (check) writeFileSync(join(d, 'check.mjs'), check);
}

test('SessionStart: bank context comes back as injectSteps system messages', async () => {
  const out = JSON.parse(await invoke(fresh(), fixture('SessionStart', fresh())));
  const texts = out.injectSteps.map(s => s.systemMessage.systemMessage);
  assert.ok(texts.some(t => t.includes('# Memory bank protocol')), texts.join('\n---\n').slice(0, 300));
});

test('SessionStart: a main session gets glossary, protocol, rules and skills but no knowledge INDEX, as on the other CLIs', async () => {
  const bank = fresh();
  mkdirSync(join(bank, 'knowledge/global'), { recursive: true });
  writeFileSync(join(bank, 'knowledge/global/n.md'), '---\nsource: x\ncreated: 2026-01-01\nsummary: AGY INDEX NOTE\n---\nbody\n');
  const out = JSON.parse(await invoke(bank, fixture('SessionStart', fresh())));
  const texts = out.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(texts, /# Memory bank protocol/);
  assert.doesNotMatch(texts, /# INDEX:|AGY INDEX NOTE/);
});

test('PreToolUse run_command: a matching before-tool guard denies; a non-matching call gets no reply, so agy proceeds', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-probe', { event: 'before-tool', effect: 'block', 'match-tool': 'Bash', 'match-command': 'adapter_probe' });
  const ok = fixture('PreToolUse-run_command', cwd); ok.toolCall.args.CommandLine = 'printf harmless';
  const [denied, allowed] = await Promise.all([invoke(bank, fixture('PreToolUse-run_command', cwd)), invoke(bank, ok)]);
  assert.deepEqual(JSON.parse(denied), { decision: 'deny', reason: 'no-probe: no-probe says no' });
  assert.equal(allowed, '');
});

test('PreToolUse write_file and edit_file map to Write and Edit with file_path, so match-tool and match-path guards fire', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-write', { event: 'before-tool', effect: 'block', 'match-tool': 'Write', 'match-path': '**/notes.txt' });
  guard(bank, 'no-edit', { event: 'before-tool', effect: 'block', 'match-tool': 'Edit', 'match-content': '^beta$' });
  const [wOut, eOut, emptyOut] = await Promise.all([
    invoke(bank, fixture('PreToolUse-write_file', cwd)),
    invoke(bank, fixture('PreToolUse-edit_file', cwd)),
    invoke(fresh(), fixture('PreToolUse-write_file', cwd)),
  ]);
  assert.match(JSON.parse(wOut).reason, /^no-write:/);
  assert.match(JSON.parse(eOut).reason, /^no-edit:/);
  assert.equal(emptyOut, '');
});

test('PreInvocation: a prompt-submit block terminates invocation 0; later invocations run no prompt guard', async () => {
  const bank = fresh(), cwd = fresh();
  guard(bank, 'no-prompt', { event: 'prompt-submit', effect: 'block', 'match-content': 'write_file' });
  const [r0, r1] = await Promise.all([invoke(bank, fixture('PreInvocation-0', cwd)), invoke(bank, fixture('PreInvocation-1', cwd))]);
  assert.deepEqual(JSON.parse(r0), { terminationBehavior: 'terminate', injectSteps: [{ errorMessage: { userMessage: 'no-prompt: no-prompt says no' } }] });
  assert.equal(r1, '');
});

test('PostToolUse: runs the after-tool guard and replies {} (agy has no inject channel there)', async () => {
  const bank = fresh(), cwd = fresh(), mark = join(fresh(), 'ran');
  guard(bank, 'after', { event: 'after-tool', effect: 'inject' }, `import { writeFileSync } from 'node:fs';\nexport default () => { writeFileSync(${JSON.stringify(mark)}, 'x'); return { fire: false }; };\n`);
  assert.equal(await invoke(bank, fixture('PostToolUse-edit_file', cwd)), '{}');
  assert.ok(existsSync(mark), 'after-tool guard check did not run');
});

test('PostToolUse: tool-event records both success and error (unrecorded input.error fixture) while error skips guards', async () => {
  const bank = fresh(), cwd = fresh(), mark = join(fresh(), 'ran');
  guard(bank, 'after', { event: 'after-tool', effect: 'inject' }, `import { writeFileSync } from 'node:fs';\nexport default () => { writeFileSync(${JSON.stringify(mark)}, 'x'); return { fire: false }; };\n`);
  assert.equal(await invoke(bank, { ...fixture('PostToolUse-edit_file', cwd), error: 'ENOENT: no such file' }), '{}');
  assert.equal(existsSync(mark), false, 'error PostToolUse must skip guards');
  assert.equal(await invoke(bank, fixture('PostToolUse-edit_file', cwd)), '{}');
  const events = readToolEvents(bank);
  assert.equal(events.length, 2);
  assert.equal(events[0].cli, 'agy');
  assert.equal(events[0].ok, false);
  assert.equal(events[0].error, 'ENOENT: no such file');
  assert.equal(events[1].ok, true);
});

test('Stop: no reply and exit 0', async () => {
  assert.equal(await invoke(fresh(), fixture('Stop', fresh())), '');
});

test('PreInvocation invocationNum > 0: lead crossing 220k in PLANNER_RESPONSE transcript gets injectSteps without turn nudge', async () => {
  const bank = fresh(), repo = mkrepo('agy-lead-ctx');
  const sid = `agy-lead-mid-${process.pid}`;
  const tr = writeTranscript([
    { step_index: 1, type: 'USER_INPUT', content: '/lead lbf-327' },
    { step_index: 2, type: 'PLANNER_RESPONSE', created_at: new Date().toISOString(), input_tokens: 1000, cache_read_tokens: 224000 },
  ]);
  const env = { ORCA_TERMINAL_HANDLE: 'term_agy_ctx_lead', BANK_TURN_NUDGE_TURNS: '1' };
  assert.equal(spawnBank(['role-register', '--terminal', env.ORCA_TERMINAL_HANDLE, '--role', 'lead'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const { rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  try {
    const ev = { ...fixture('PreInvocation-1', repo), conversationId: sid, transcriptPath: tr };
    const out = JSON.parse(await invoke(bank, ev, env));
    const msg = out.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
    assert.match(msg, /Context 225k tokens/);
    assert.match(msg, /Handoff at context limit/);
    assert.doesNotMatch(msg, /user turns this session/);
    assert.equal(await invoke(bank, ev, env), '', 'once per compaction window');
  } finally {
    rmSync(join(tmpdir(), `bank-ctx-guard-${sid.replace(/\W/g, '')}`), { force: true });
    rmSync(join(tmpdir(), `bank-turns-${sid.replace(/\W/g, '')}`), { force: true });
  }
});

test('PreInvocation invocationNum > 0: agy child subagent sharing lead handle does not receive lead handoff warning', async () => {
  const bank = fresh(), repo = mkrepo('agy-child-ctx');
  const sid = `agy-child-mid-${process.pid}`;
  const tr = writeTranscript([
    { step_index: 1, type: 'PLANNER_RESPONSE', created_at: new Date().toISOString(), input_tokens: 1000, cache_read_tokens: 224000 },
  ]);
  const env = { ORCA_TERMINAL_HANDLE: 'term_agy_child_ctx_lead' };
  assert.equal(spawnBank(['role-register', '--terminal', env.ORCA_TERMINAL_HANDLE, '--role', 'lead'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const { rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  try {
    const ev = { ...fixture('PreInvocation-1', repo), conversationId: sid, transcriptPath: tr, lastUserInput: '', parentConversationId: 'parent-lead-id' };
    const out = await invoke(bank, ev, env);
    assert.equal(out, '');
    const ev0 = { ...fixture('PreInvocation-0', repo), conversationId: sid, transcriptPath: tr, lastUserInput: '', parentConversationId: 'parent-lead-id' };
    const out0 = await invoke(bank, ev0, env);
    assert.equal(out0, '');
  } finally {
    rmSync(join(tmpdir(), `bank-ctx-guard-${sid.replace(/\W/g, '')}`), { force: true });
    rmSync(join(tmpdir(), `bank-turns-${sid.replace(/\W/g, '')}`), { force: true });
  }
});

test('Stop: translates lead context-check block to continue and forwards continuationActive as stop_hook_active', async () => {
  const bank = fresh(), repo = mkrepo('agy-lead-stop');
  const sid = `agy-lead-stop-${process.pid}`;
  const tr = writeTranscript([
    { step_index: 1, type: 'USER_INPUT', content: '/lead lbf-327' },
    { step_index: 2, type: 'PLANNER_RESPONSE', created_at: new Date().toISOString(), input_tokens: 1000, cache_read_tokens: 224000 },
  ]);
  const env = { ORCA_TERMINAL_HANDLE: 'term_agy_stop_lead' };
  assert.equal(spawnBank(['role-register', '--terminal', env.ORCA_TERMINAL_HANDLE, '--role', 'lead'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const { rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  try {
    const stop0 = JSON.parse(await invoke(bank, { ...fixture('Stop', repo), conversationId: sid, transcriptPath: tr, continuationActive: false }, env));
    assert.equal(stop0.decision, 'continue');
    assert.match(stop0.reason, /Handoff at context limit/);
    assert.equal(await invoke(bank, { ...fixture('Stop', repo), conversationId: sid, transcriptPath: tr, continuationActive: true }, env), '');

    const sidLoop = `agy-loop-stop-${process.pid}`;
    const loopMark = join(tmpdir(), `bank-ctx-guard-${sidLoop.replace(/\W/g, '')}`);
    const nonLeadEnv = { ORCA_TERMINAL_HANDLE: '' };
    const noLoop = await invoke(bank, { ...fixture('Stop', repo), conversationId: sidLoop, transcriptPath: tr, continuationActive: false }, nonLeadEnv);
    assert.equal(noLoop, '');
    assert.equal(existsSync(loopMark), false, 'continuationActive false leaves stop_hook_active false');
    const withLoop = await invoke(bank, { ...fixture('Stop', repo), conversationId: sidLoop, transcriptPath: tr, continuationActive: true }, nonLeadEnv);
    assert.equal(withLoop, '', 'non-lead warning is additionalContext, not a Stop block');
    assert.equal(existsSync(loopMark), true, 'continuationActive true forwards stop_hook_active true to context-check');
    rmSync(loopMark, { force: true });
  } finally {
    rmSync(join(tmpdir(), `bank-ctx-guard-${sid.replace(/\W/g, '')}`), { force: true });
  }
});

const p1Records = JSON.parse(readFileSync(join(here, 'fixtures', 'transcript-p1-records.json'), 'utf8'));
const writeTranscript = rows => {
  const dir = tmp('agy-tr-');
  const p = join(dir, 'transcript_full.jsonl');
  writeFileSync(p, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  return p;
};

test('Stop (main): writes open log stub from transcript and records live agy pid', async () => {
  const bank = fresh(), repo = mkrepo('agy-main-stop'), tr = writeTranscript(p1Records);
  const ev = { ...fixture('Stop-p4-parent', repo), transcriptPath: tr };
  assert.equal(await invoke(bank, ev), '');
  const logDir = join(bank, 'work', 'agy-main-stop', 'log');
  const stubs = readdirSync(logDir).filter(f => f.includes('-stub-'));
  assert.equal(stubs.length, 1);
  const body = readFileSync(join(logDir, stubs[0]), 'utf8');
  assert.match(body, new RegExp(`session: ${ev.conversationId}`));
  assert.match(body, /user turns: 1/);
  assert.doesNotMatch(body, /^closed:/m);

  const pidDir = join(bank, '.cache', 'agy-sessions');
  const pidFiles = readdirSync(pidDir).filter(f => f.endsWith('.json'));
  assert.equal(pidFiles.length, 1);
  const pidRec = JSON.parse(readFileSync(join(pidDir, pidFiles[0]), 'utf8'));
  assert.equal(pidRec.sessionId, ev.conversationId);
  assert.equal(pidRec.cwd, repo);
  assert.equal(Number.isInteger(pidRec.pid) && pidRec.pid > 0, true);

  const turnEv = { ...fixture('Stop-p2-turn1', repo), transcriptPath: tr };
  assert.equal(await invoke(bank, turnEv), '');
  assert.equal(readdirSync(logDir).filter(f => f.includes(`-stub-${turnEv.conversationId.slice(0, 8)}`)).length, 1);
});

test('invoke_subagent child (SessionStart-p4-child / Stop-p4-child): gets subagent context (global rules, project rules, project skills) with no stub, no pid file, and no bg side effects', async () => {
  const bank = fresh(), repo = mkrepo('agy-child'), tr = writeTranscript(p1Records.slice(1));
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  writeFileSync(join(bank, 'rules/global/g.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nCHILD GLOBAL RULE\n');
  mkdirSync(join(bank, 'rules/agy-child'), { recursive: true });
  writeFileSync(join(bank, 'rules/agy-child/p.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nCHILD PROJ RULE\n');
  mkdirSync(join(bank, 'skills/agy-child/sk'), { recursive: true });
  writeFileSync(join(bank, 'skills/agy-child/sk/SKILL.md'), '---\nname: sk\ndescription: child skill\n---\nbody\n');

  const startRaw = await invoke(bank, { ...fixture('SessionStart-p4-child', repo), transcriptPath: tr });
  assert.notEqual(startRaw, '', 'child SessionStart should inject subagent context');
  const texts = JSON.parse(startRaw).injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.doesNotMatch(texts, /# Bank glossary|# Memory bank protocol|# INDEX:|# Bank works/);
  assert.match(texts, /CHILD GLOBAL RULE/);
  assert.match(texts, /CHILD PROJ RULE/);
  assert.match(texts, /child skill/);

  const emptyOut = await invoke(fresh(), { ...fixture('SessionStart-p4-child', repo), transcriptPath: tr });
  assert.equal(emptyOut, '');

  const stopOut = await invoke(bank, { ...fixture('Stop-p4-child', repo), transcriptPath: tr });
  assert.equal(stopOut, '');
  assert.equal(existsSync(join(bank, 'work', 'agy-child', 'log')), false);
  assert.equal(existsSync(join(bank, '.cache', 'agy-sessions')), false);
  assert.equal(existsSync(join(bank, '.cache', 'curate')), false);
});

test('Orca launch timeout + worker detection: SessionStart context finishes under ORCA_AGENT_LAUNCH, registered worker gets subagent group and writes no stub', async () => {
  const bank = fresh(), repo = mkrepo('agy-orca'), tr = writeTranscript(p1Records);
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  writeFileSync(join(bank, 'rules/global/g.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nAGY GLOBAL RULE\n');
  mkdirSync(join(bank, 'rules/agy-orca'), { recursive: true });
  writeFileSync(join(bank, 'rules/agy-orca/p.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nAGY PROJ RULE\n');
  mkdirSync(join(bank, 'skills/agy-orca/sk'), { recursive: true });
  writeFileSync(join(bank, 'skills/agy-orca/sk/SKILL.md'), '---\nname: sk\ndescription: agy skill\n---\nbody\n');

  const missOut = JSON.parse(await invoke(bank, { ...fixture('SessionStart-p3-worker', repo), transcriptPath: tr }, {
    ORCA_TERMINAL_HANDLE: 'term_agy_miss',
    ORCA_AGENT_LAUNCH: 'launch-1',
  }));
  const missTexts = missOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(missTexts, /# Memory bank protocol/);

  assert.equal(spawnBank(['role-register', '--terminal', 'term_agy_imp', '--role', 'implementer'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const startEv = { ...fixture('SessionStart-p3-worker', repo), transcriptPath: tr };
  const workerOut = JSON.parse(await invoke(bank, startEv, {
    ORCA_TERMINAL_HANDLE: 'term_agy_imp',
    ORCA_AGENT_LAUNCH: 'launch-2',
  }));
  const workerTexts = workerOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.doesNotMatch(workerTexts, /# Bank glossary|# Memory bank protocol|# INDEX:|# Bank works/);
  assert.match(workerTexts, /AGY GLOBAL RULE/);
  assert.match(workerTexts, /AGY PROJ RULE/);
  assert.match(workerTexts, /agy skill/);
  assert.equal(existsSync(join(bank, '.cache', 'agy-sessions')), true);
  assert.match(readFileSync(join(bank, '.cache', 'role-map-worker-sessions'), 'utf8'), new RegExp(`^${startEv.conversationId}\\timplementer$`, 'm'));

  const stopEv = { ...fixture('Stop-p3-worker', repo), transcriptPath: tr };
  assert.equal(await invoke(bank, stopEv, { ORCA_TERMINAL_HANDLE: 'term_agy_imp', ORCA_AGENT_LAUNCH: 'launch-2' }), '');
  assert.equal(await invoke(bank, stopEv), '');
  assert.equal(existsSync(join(bank, 'work', 'agy-orca', 'log')), false);

  assert.equal(spawnBank(['role-register', '--terminal', 'term_agy_lead', '--role', 'lead'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const leadOut = JSON.parse(await invoke(bank, { ...fixture('SessionStart-p3-worker', repo), transcriptPath: tr }, {
    ORCA_TERMINAL_HANDLE: 'term_agy_lead',
    ORCA_AGENT_LAUNCH: 'launch-3',
  }));
  const leadTexts = leadOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(leadTexts, /# Bank glossary/);
  assert.match(leadTexts, /# Memory bank protocol/);
});

test('group memory SessionStart: agy worker gets full me.md and full guide.md; agy child subagent gets guide without Replies/Decisions', async () => {
  const base = fresh();
  const groupHome = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('agy-group-mem');
  mkdirSync(join(groupHome, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(groupHome, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  mkdirSync(join(bank, 'groups/cds'), { recursive: true });
  writeFileSync(join(bank, 'me.md'), '## Replies\n- REPLY_MARK\n\n## Decisions\n- DECISION_MARK\n\n## Before acting\n- WORK_MARK\n');
  writeFileSync(join(bank, 'groups/cds/group.json'), JSON.stringify({ repos: [repo], bots: [] }));
  writeFileSync(join(bank, 'groups/cds/guide.md'), '## Guide\n- GUIDE_MARK\n');
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_MARK' }) + '\n');
  const groupEnv = { HOME: groupHome };
  assert.equal(spawnBank(['role-register', '--terminal', 'term_agy_group', '--role', 'implementer'], { env: { ...process.env, HOME: groupHome, MEMORY_BANK: bank }, cwd: repo }).status, 0);

  const workerOut = JSON.parse(await invoke(bank, { ...fixture('SessionStart-p3-worker', repo), transcriptPath: writeTranscript(p1Records) }, {
    ...groupEnv,
    ORCA_TERMINAL_HANDLE: 'term_agy_group',
    ORCA_AGENT_LAUNCH: 'launch-group',
  }));
  const workerTexts = workerOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(workerTexts, /# How I work \(me\.md\)/);
  assert.match(workerTexts, /## Replies/);
  assert.match(workerTexts, /REPLY_MARK/);
  assert.match(workerTexts, /## Decisions/);
  assert.match(workerTexts, /DECISION_MARK/);
  assert.match(workerTexts, /WORK_MARK/);
  assert.match(workerTexts, /# Group cds guide/);
  assert.match(workerTexts, /GUIDE_MARK/);

  const childOut = JSON.parse(await invoke(bank, { ...fixture('SessionStart-p4-child', repo), transcriptPath: writeTranscript(p1Records.slice(1)) }, groupEnv));
  const childTexts = childOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(childTexts, /# How I work \(me\.md\)/);
  assert.match(childTexts, /WORK_MARK/);
  assert.doesNotMatch(childTexts, /## Replies|REPLY_MARK|## Decisions|DECISION_MARK/);
  assert.match(childTexts, /# Group cds guide/);
  assert.match(childTexts, /GUIDE_MARK/);

  const mainOut = JSON.parse(await invoke(bank, fixture('SessionStart', repo), groupEnv));
  const mainTexts = mainOut.injectSteps.map(s => s.systemMessage.systemMessage);
  const mainAll = mainTexts.join('\n');
  assert.match(mainAll, /# How I work \(me\.md\)/);
  assert.match(mainAll, /REPLY_MARK/);
  assert.match(mainAll, /INBOX_MARK/);
  assert.match(mainAll, /GUIDE_MARK/);
  const mainMe = mainTexts.find(t => t.includes('# How I work (me.md)'));
  assert.ok(mainMe && !mainMe.includes('Said today'), 'main gets me.md without the inbox mixed in');
  const inboxStep = mainTexts.find(t => t.includes('Said today'));
  assert.ok(inboxStep && /INBOX_MARK/.test(inboxStep), 'main gets the inbox in its own context block');
  assert.ok(!inboxStep.includes('# How I work') && !inboxStep.includes('GUIDE_MARK'));
});

test('group memory bot SessionStart: project bot receives me.md, guide and inbox', async () => {
  const base = fresh();
  const groupHome = join(base, 'home'), bank = join(base, 'bank'), repo = mkrepo('agy-group-bot');
  mkdirSync(join(groupHome, '.config', 'luna-bank', 'group-memory'), { recursive: true });
  writeFileSync(join(groupHome, '.config', 'luna-bank', 'group-memory', 'state.json'), JSON.stringify({ on: true, worktree: '/tmp/worktree', startedAt: '2026-12-23T00:00:00.000Z', backups: [], createdDirs: [] }));
  const botCwd = join(groupHome, '.orca', 'bots', 'Orcafy');
  mkdirSync(botCwd, { recursive: true });
  writeFileSync(join(botCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));
  mkdirSync(join(bank, 'groups/cds'), { recursive: true });
  writeFileSync(join(bank, 'me.md'), 'ME_AGY_BOT\n');
  writeFileSync(join(bank, 'groups/cds/group.json'), JSON.stringify({ repos: [repo], bots: [botCwd] }));
  writeFileSync(join(bank, 'groups/cds/guide.md'), 'GUIDE_AGY_BOT\n');
  writeFileSync(join(bank, 'groups/cds/inbox.jsonl'), JSON.stringify({ at: '2026-12-23T00:00:00.000Z', text: 'INBOX_AGY_BOT' }) + '\n');
  const out = JSON.parse(await invoke(bank, fixture('SessionStart', botCwd), {
    HOME: groupHome,
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: 'bot_agy_group_1',
  }));
  const texts = out.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(texts, /ME_AGY_BOT/);
  assert.match(texts, /GUIDE_AGY_BOT/);
  assert.match(texts, /INBOX_AGY_BOT/);
});

test('role-wait budget extends the adapter timeout under an Orca launch: an unregistered worker polls past the adapter timeout and still fails open to main context', async () => {
  const bank = fresh(), repo = mkrepo('agy-role-wait'), tr = writeTranscript(p1Records);
  const adapterMs = 4000, roleWaitMs = 4500;
  writeSpawningMarker({ bank });
  const out = await invoke(bank, { ...fixture('SessionStart-p3-worker', repo), transcriptPath: tr }, {
    ORCA_TERMINAL_HANDLE: 'term_agy_wait',
    ORCA_AGENT_LAUNCH: 'launch-wait',
    BANK_ADAPTER_TIMEOUT_MS: String(adapterMs),
    BANK_ROLE_MAP_WAIT_MS: String(roleWaitMs),
    BANK_ROLE_MAP_POLL_MS: '20',
  });
  assert.match(out, /# Memory bank protocol/);
  const missLog = join(bank, '.cache', 'role-map-misses.jsonl');
  const misses = existsSync(missLog) ? readFileSync(missLog, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.handle === 'term_agy_wait') : [];
  assert.ok(misses.some(r => r.waitedMs >= roleWaitMs), `no miss row waited >= ${roleWaitMs}ms: ${JSON.stringify(misses)}`);
});

test('PostToolUse invoke_subagent and child Stop record dispatch and unit:done ledger rows from recorded fixtures', async () => {
  const bank = fresh(), repo = mkrepo('agy-ledger'), tr = writeTranscript(p1Records.slice(1));
  const afterOut = await invoke(bank, { ...fixture('PostToolUse-invoke_subagent', repo) });
  assert.equal(afterOut, '{}');
  const stopOut = await invoke(bank, { ...fixture('Stop-p4-child', repo), transcriptPath: tr });
  assert.equal(stopOut, '');
  const led = spawnBank(['ledger', '--project', 'agy-ledger'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo });
  assert.equal(led.status, 0, led.stderr);
  assert.match(led.stdout, /agy\s+d603e46f\s+\?\s+subagent\s+-\s+dispatch\s+via=subagent role=subagent model=flash_lite/);
  assert.match(led.stdout, /agy\s+f11d454f\s+\?\s+\?\s+-\s+unit:done\s+child=f11d454f/);
});

test('bot home SessionStart: Reviewer bot gets subagent group and writes no stub; project bot gets context: list; checkout keeps main set', async () => {
  const bank = fresh(), tr = writeTranscript(p1Records);
  const revCwd = join(home, '.orca', 'bots', 'Reviewer');
  const projBotCwd = join(home, '.orca', 'bots', 'Orcafy');
  const repo = mkrepo('agy-bot-checkout');
  mkdirSync(revCwd, { recursive: true });
  mkdirSync(projBotCwd, { recursive: true });
  writeFileSync(join(projBotCwd, 'bank-bot.json'), JSON.stringify({ name: 'Orcafy', repos: [repo], preset: 'cheap' }));
  mkdirSync(join(bank, 'rules/global'), { recursive: true });
  writeFileSync(join(bank, 'rules/global/g.md'), '---\nsource: x\ncreated: 2026-01-01\n---\nAGY BOT GLOBAL\n');

  const revEv = { ...fixture('SessionStart-p3-worker', revCwd), transcriptPath: tr };
  const revOut = JSON.parse(await invoke(bank, revEv, {
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: 'bot_agy_rev_1',
    ORCA_AGENT_LAUNCH: 'launch-bot-1',
  }));
  const revTexts = revOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.doesNotMatch(revTexts, /# Bank glossary|# Memory bank protocol|# INDEX:/);
  assert.match(revTexts, /AGY BOT GLOBAL/);
  assert.match(readFileSync(join(bank, '.cache', 'role-map-worker-sessions'), 'utf8'), new RegExp(`^${revEv.conversationId}\\treviewer$`, 'm'));

  const stopEv = { ...fixture('Stop-p3-worker', revCwd), transcriptPath: tr };
  assert.equal(await invoke(bank, stopEv, { ORCA_TERMINAL_HANDLE: undefined, ORCA_AGENT_SESSION_ID: 'bot_agy_rev_1' }), '');
  assert.equal(existsSync(join(bank, 'work')), false);

  const projEv = { ...fixture('SessionStart-p3-worker', projBotCwd), transcriptPath: tr };
  const projOut = JSON.parse(await invoke(bank, projEv, {
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: 'bot_agy_proj_1',
  }));
  const projTexts = projOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(projTexts, /# Bank glossary/);
  assert.match(projTexts, /# Memory bank protocol/);
  assert.match(projTexts, /AGY BOT GLOBAL/);
  assert.doesNotMatch(projTexts, /# INDEX:/);

  const repoEv = { ...fixture('SessionStart-p3-worker', repo), transcriptPath: tr };
  const repoOut = JSON.parse(await invoke(bank, repoEv, {
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: 'bot_agy_repo_1',
  }));
  const repoTexts = repoOut.injectSteps.map(s => s.systemMessage.systemMessage).join('\n');
  assert.match(repoTexts, /# Bank glossary/);
  assert.match(repoTexts, /# Memory bank protocol/);
  assert.match(repoTexts, /AGY BOT GLOBAL/);
});

test('agy child Stop resolves parent conversation_id and agent_name from conversation_summaries.db', async () => {
  const bank = fresh(), repo = mkrepo('agy-parent-link'), tr = writeTranscript(p1Records.slice(1));
  const agyDir = tmp('agy-db-');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, parent_conversation_id TEXT, agent_name TEXT)');
  const stopEv = { ...fixture('Stop-p4-child', repo), transcriptPath: tr };
  db.prepare('INSERT INTO conversation_summaries (conversation_id, parent_conversation_id, agent_name) VALUES (?, ?, ?)').run(stopEv.conversationId, 'd603e46f-6907-4515-8114-09732b5a9394', 'research');
  db.close();

  assert.equal(await invoke(bank, { ...fixture('PostToolUse-invoke_subagent', repo) }, { BANK_AGY_DIR: agyDir }), '{}');
  assert.equal(await invoke(bank, stopEv, { BANK_AGY_DIR: agyDir }), '');

  const led = spawnBank(['ledger', '--project', 'agy-parent-link'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo });
  assert.equal(led.status, 0, led.stderr);
  assert.match(led.stdout, /agy\s+d603e46f\s+\?\s+subagent\s+-\s+dispatch\s+via=subagent role=subagent/);
  assert.match(led.stdout, /agy\s+d603e46f\s+\?\s+subagent\s+-\s+unit:done\s+child=f11d454f/);
});

test('guard events of an invoke_subagent child carry agent_id and agent_type from conversation_summaries.db, so tool-cap-block caps self and research and never the parent', async () => {
  const bank = fresh(), cwd = fresh(), agyDir = tmp('agy-db-'), seen = join(fresh(), 'seen.jsonl');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, parent_conversation_id TEXT NOT NULL DEFAULT '', agent_name TEXT NOT NULL DEFAULT '')");
  const parentId = fixture('PreToolUse-run_command', cwd).conversationId;
  const children = [{ id: 'child-self', type: 'self', cap: 2 }, { id: 'child-research', type: 'research', cap: 3 }];
  const insert = db.prepare('INSERT INTO conversation_summaries (conversation_id, parent_conversation_id, agent_name) VALUES (?, ?, ?)');
  insert.run(parentId, '', '');
  for (const c of children) insert.run(c.id, parentId, c.type);
  db.close();

  cpSync(join(here, '../../guards/global/tool-cap-block'), join(bank, 'guards/global/tool-cap-block'), { recursive: true });
  const record = `import { appendFileSync } from 'node:fs';\nexport default e => { appendFileSync(${JSON.stringify(seen)}, JSON.stringify([e.hook_event_name, e.session_id, e.agent_id ?? null, e.agent_type ?? null]) + '\\n'); return { fire: false }; };\n`;
  guard(bank, 'probe-block', { event: '[before-tool, prompt-submit]', effect: 'block' }, record);
  guard(bank, 'probe-inject', { event: 'after-tool', effect: 'inject' }, record);
  const env = {
    BANK_AGY_DIR: agyDir,
    BANK_TOOL_CAP_TABLE: JSON.stringify(Object.fromEntries(children.map(c => [c.type, c.cap]))),
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: undefined,
  };
  const send = (name, conversationId, over = {}) => invoke(bank, { ...fixture(name, cwd), conversationId, ...over }, env);
  const read = (conversationId, over) => {
    const ev = fixture('PreToolUse-run_command', cwd);
    ev.toolCall.args.CommandLine = 'cat notes.txt';
    return invoke(bank, { ...ev, conversationId, ...over }, env);
  };

  for (const c of children) {
    for (let n = 1; n < c.cap; n++) assert.equal(await read(c.id, { lastUserInput: '' }), '', `${c.type} read ${n} is under the cap`);
    assert.match(await read(c.id, { lastUserInput: '' }), new RegExp(`^{"decision":"deny","reason":"tool-cap-block: .*attempt ${c.cap} of ${c.cap}`), `${c.type} read ${c.cap} reaches the cap`);
    await send('PostToolUse-edit_file', c.id, { lastUserInput: '' });
    await send('PreInvocation-0', c.id, { lastUserInput: '' });
  }
  for (let n = 1; n <= 4; n++) assert.equal(await read(parentId), '', `parent read ${n} is never capped`);
  await send('PostToolUse-edit_file', parentId);
  await send('PreInvocation-0', parentId);

  const rows = readFileSync(seen, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const identities = id => [...new Set(rows.filter(r => r[1] === id).map(r => JSON.stringify([r[0], r[2], r[3]])))].map(r => JSON.parse(r));
  const moments = ['PreToolUse', 'PostToolUse', 'UserPromptSubmit'];
  for (const c of children) assert.deepEqual(identities(c.id), moments.map(m => [m, c.id, c.type]));
  assert.deepEqual(identities(parentId), moments.map(m => [m, null, null]));
});

test('agy folder comes from the payload transcriptPath when BANK_AGY_DIR is unset, so an Orca-hosted research child is capped and its parent is not', async () => {
  const bank = fresh(), cwd = fresh(), folder = tmp('agy-orca-folder-');
  const childId = 'child-research-orca';
  const parentId = fixture('PreToolUse-run_command', cwd).conversationId;
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(join(folder, 'conversation_summaries.db'));
  db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, parent_conversation_id TEXT NOT NULL DEFAULT '', agent_name TEXT NOT NULL DEFAULT '')");
  const insert = db.prepare('INSERT INTO conversation_summaries (conversation_id, parent_conversation_id, agent_name) VALUES (?, ?, ?)');
  insert.run(parentId, '', '');
  insert.run(childId, parentId, 'research');
  db.close();

  cpSync(join(here, '../../guards/global/tool-cap-block'), join(bank, 'guards/global/tool-cap-block'), { recursive: true });
  const transcriptPath = join(folder, 'brain', childId, '.system_generated', 'logs', 'transcript.jsonl');
  const env = {
    BANK_AGY_DIR: undefined,
    BANK_TOOL_CAP_TABLE: JSON.stringify({ research: 1 }),
    ORCA_TERMINAL_HANDLE: undefined,
    ORCA_AGENT_SESSION_ID: undefined,
  };
  const read = (conversationId, over = {}) => {
    const ev = fixture('PreToolUse-run_command', cwd);
    ev.toolCall.args.CommandLine = 'cat notes.txt';
    return invoke(bank, { ...ev, conversationId, transcriptPath, lastUserInput: '', ...over }, env);
  };
  assert.match(await read(childId), /^{"decision":"deny","reason":"tool-cap-block: .*attempt 1 of 1/, 'research child read is capped via the folder in transcriptPath');
  for (let n = 1; n <= 3; n++) assert.equal(await read(parentId), '', `parent read ${n} is never capped`);
});

test('agy reviewer subagent Stop records APPROVE, CHANGES and REJECT verdicts from send_message (full and compact transcript) and PLANNER_RESPONSE content', async () => {
  const bank = fresh(), repo = mkrepo('agy-review-verdicts'), agyDir = tmp('agy-rev-db-');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, parent_conversation_id TEXT, agent_name TEXT)');
  const parentId = 'd603e46f-6907-4515-8114-09732b5a9394';
  const insertChild = db.prepare('INSERT INTO conversation_summaries (conversation_id, parent_conversation_id, agent_name) VALUES (?, ?, ?)');

  const makeChildTranscript = (name, rows, { compactOnly = false, withCompactSibling = false } = {}) => {
    const dir = tmp(`agy-rev-tr-${name}-`);
    const logs = join(dir, '.system_generated', 'logs');
    mkdirSync(logs, { recursive: true });
    const fullPath = join(logs, 'transcript_full.jsonl');
    const compactPath = join(logs, 'transcript.jsonl');
    const body = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
    if (compactOnly) {
      writeFileSync(compactPath, body);
      return { dir, transcriptPath: compactPath };
    }
    writeFileSync(fullPath, body);
    if (withCompactSibling) {
      writeFileSync(compactPath, JSON.stringify({ step_index: 1, type: 'PLANNER_RESPONSE', content: 'truncated compact' }) + '\n');
      return { dir, transcriptPath: compactPath };
    }
    return { dir, transcriptPath: fullPath };
  };

  const cases = [
    {
      id: 'rev-approve-full',
      expected: 'APPROVE',
      tr: makeChildTranscript('approve', [
        { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: parentId, Message: 'VERDICT: APPROVE\nREVIEWED: 1111111..2222222' } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Review complete and sent to the caller.' },
      ], { withCompactSibling: true }),
    },
    {
      id: 'rev-changes-full',
      expected: 'CHANGES',
      tr: makeChildTranscript('changes', [
        { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: parentId, Message: 'VERDICT: CHANGES\nREVIEWED: 1111111..3333333\n- [high][bug] broken check - a.mjs:1 - fix' } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Review complete and sent to the caller.' },
      ]),
    },
    {
      id: 'rev-reject-full',
      expected: 'REJECT',
      tr: makeChildTranscript('reject', [
        { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: parentId, Message: 'VERDICT: REJECT\nREVIEWED: 1111111..4444444\n- [critical][spec] wrong approach' } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Review complete and sent to the caller.' },
      ]),
    },
    {
      id: 'rev-compact-quoted',
      expected: 'APPROVE',
      tr: makeChildTranscript('compact', [
        { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: JSON.stringify(parentId), Message: JSON.stringify('VERDICT: APPROVE\nREVIEWED: 1111111..5555555') } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Done.' },
      ], { compactOnly: true }),
    },
    {
      id: 'rev-compact-truncated',
      expected: 'APPROVE',
      tr: makeChildTranscript('compact-truncated', [
        { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: JSON.stringify(parentId), Message: '"VERDICT: APPROVE\\nREVIEWED: 1111111..7777777\\nNotes: \\"truncated' } }] },
        { step_index: 2, type: 'PLANNER_RESPONSE', content: 'Done.' },
      ], { compactOnly: true }),
    },
    {
      id: 'rev-content-fallback',
      expected: 'CHANGES',
      tr: makeChildTranscript('content', [
        { step_index: 1, type: 'PLANNER_RESPONSE', content: 'VERDICT: CHANGES\nREVIEWED: 1111111..6666666\n- [medium][test] add case' },
      ]),
    },
  ];

  for (const c of cases) insertChild.run(c.id, parentId, 'self');
  db.close();

  for (const c of cases) {
    const postEv = fixture('PostToolUse-invoke_subagent', repo);
    postEv.conversationId = parentId;
    postEv.toolCall.args = { TypeName: 'self', Role: 'Reviewer', Prompt: 'Read prompts/agents/reviewer.md and act as that role.' };
    assert.equal(await invoke(bank, postEv, { BANK_AGY_DIR: agyDir }), '{}');

    const stopEv = {
      ...fixture('Stop-p4-child', repo),
      conversationId: c.id,
      artifactDirectoryPath: c.tr.dir,
      transcriptPath: c.tr.transcriptPath,
    };
    assert.equal(await invoke(bank, stopEv, { BANK_AGY_DIR: agyDir }), '');
  }

  const led = spawnBank(['ledger', '--project', 'agy-review-verdicts'], { env: { ...baseEnv, MEMORY_BANK: bank }, cwd: repo });
  assert.equal(led.status, 0, led.stderr);
  assert.match(led.stdout, /review\s+child=rev-approve-full verdict=APPROVE/);
  assert.match(led.stdout, /review\s+child=rev-changes-full verdict=CHANGES/);
  assert.match(led.stdout, /review\s+child=rev-reject-full verdict=REJECT/);
  assert.match(led.stdout, /review\s+child=rev-compact-truncated verdict=APPROVE/);

  const reviews = readActions({ project: 'agy-review-verdicts', bank }).filter(r => r.action === 'review');
  assert.deepEqual(
    reviews.map(r => [r.action, r.meta?.child_session, r.meta?.verdict]),
    cases.map(c => ['review', c.id, c.expected]),
  );
});

test('agy reviewer subagent Stop does not double-count findings when send_message and PLANNER_RESPONSE content echo the same report', async () => {
  const bank = fresh(), repo = mkrepo('agy-review-dedupe'), agyDir = tmp('agy-dedupe-db-');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, parent_conversation_id TEXT, agent_name TEXT)');
  const parentId = 'd603e46f-6907-4515-8114-09732b5a9394';
  const childId = 'rev-echoed-report';
  db.prepare('INSERT INTO conversation_summaries (conversation_id, parent_conversation_id, agent_name) VALUES (?, ?, ?)').run(childId, parentId, 'self');
  db.close();

  const report = 'VERDICT: CHANGES\nREVIEWED: 1111111..8888888\n- [high][bug] duplicated report - a.mjs:1 - pick one';
  const dir = tmp('agy-dedupe-tr-');
  const logs = join(dir, '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const trPath = join(logs, 'transcript_full.jsonl');
  writeFileSync(trPath, [
    { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'send_message', args: { Recipient: parentId, Message: report } }] },
    { step_index: 2, type: 'PLANNER_RESPONSE', content: report },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');

  const postEv = fixture('PostToolUse-invoke_subagent', repo);
  postEv.conversationId = parentId;
  postEv.toolCall.args = { TypeName: 'self', Role: 'Reviewer', Prompt: 'Read prompts/agents/reviewer.md and act as that role.' };
  assert.equal(await invoke(bank, postEv, { BANK_AGY_DIR: agyDir }), '{}');

  const stopEv = {
    ...fixture('Stop-p4-child', repo),
    conversationId: childId,
    artifactDirectoryPath: dir,
    transcriptPath: trPath,
  };
  assert.equal(await invoke(bank, stopEv, { BANK_AGY_DIR: agyDir }), '');

  const reviews = readActions({ project: 'agy-review-dedupe', bank }).filter(r => r.action === 'review');
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].meta?.verdict, 'CHANGES');
  assert.deepEqual(reviews[0].meta?.findings, { high: 1 });
});

test('PreToolUse run_command spawns ledger-hook and writes spawning marker for worker-start; write_file does not', async () => {
  const bank = fresh(), bank2 = fresh(), cwd = fresh();
  const wsEv = fixture('PreToolUse-run_command', cwd);
  wsEv.toolCall.args.CommandLine = 'orca orchestration worker-start --agent claude --worktree current --spec "Read prompts/agents/implementer.md"';
  const [wsOut, wfOut] = await Promise.all([
    invoke(bank, wsEv),
    invoke(bank2, fixture('PreToolUse-write_file', cwd)),
  ]);
  assert.equal(wsOut, '');
  assert.equal(wfOut, '');
  assert.equal(existsSync(join(bank, '.cache', 'role-map-spawning')), true);
  assert.equal(existsSync(join(bank2, '.cache', 'role-map-spawning')), false);
});

test('reportError: missing cwd still records agy error signal in MEMORY_BANK', async () => {
  const bank = fresh();
  const gone = join(fresh(), 'missing-cwd');
  await invoke(bank, fixture('PreToolUse-run_command', gone));
  const { readSignals } = await import('../../bin/entity/guard-signal.mjs');
  const deadline = Date.now() + ms;
  let errs = [];
  while (Date.now() < deadline) {
    errs = readSignals(bank).filter(r => r.cli === 'agy' && r.kind === 'error' && r.guard === '-');
    if (errs.length > 0) break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.ok(errs.length >= 1, 'expected agy error signal to land despite missing cwd');
  assert.equal(errs[0].event, 'PreToolUse');
});

test('latency: each handled hook event writes one agy latency signal with ms > 0', async () => {
  const bank = fresh();
  const cwd = fresh();
  await invoke(bank, fixture('PreToolUse-run_command', cwd));
  const { readSignals } = await import('../../bin/entity/guard-signal.mjs');
  const deadline = Date.now() + ms;
  let rows = [];
  while (Date.now() < deadline) {
    rows = readSignals(bank).filter(r => r.cli === 'agy' && r.kind === 'latency');
    if (rows.length > 0) break;
    await new Promise(r => setTimeout(r, 25));
  }
  assert.equal(rows.length, 1);
  assert.equal(rows[0].event, 'PreToolUse');
  assert.ok(rows[0].ms > 0);
});
