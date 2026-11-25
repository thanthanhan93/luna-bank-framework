import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdirSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkrepo, spawnBank } from '../testkit.mjs';
// Same sanitize rule as context-check.mjs (session id -> marker name).
const markerOf = sid => join(tmpdir(), `bank-ctx-guard-${sid.replace(/\W/g, '')}`);

test('context-check: warns at 185k on main thread only, Stop only in a hook loop once, never fails', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = (tok, side = false) => JSON.stringify({ type: 'assistant', isSidechain: side, message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cg = input => spawnBank(['context-check'], { input });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.match(JSON.parse(guard([a(40000), a(190000)])).hookSpecificOutput.additionalContext, /Context 190k tokens/);
  assert.equal(guard([a(190000), a(40000)]), '');
  assert.equal(guard([a(40000), a(190000, true), '{bad']), '', 'sidechain and junk ignored');
  assert.equal(guard([a(190000)], { hook_event_name: 'Stop' }), '', 'Stop outside a hook loop would force a continue');
  const sid = `loop${process.pid}`;
  assert.equal(JSON.parse(guard([a(190000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid })).hookSpecificOutput.hookEventName, 'Stop');
  assert.equal(guard([a(190000)], { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid }), '', 'Stop warns once per session');
  rmSync(markerOf(sid));
  assert.match(guard([a(190000), a(0)]), /190k/, 'zero-usage synthetic message skipped');
  assert.match(JSON.parse(cg(JSON.stringify({ tokens: 190000 })).stdout).hookSpecificOutput.additionalContext, /Context 190k tokens/);
  assert.equal(cg(JSON.stringify({ tokens: 1000 })).stdout, '');
  assert.equal(cg('{"transcript_path":"/nope"}').status, 0);
});

test('context-check: turn 1 before the transcript file exists prints nothing', () => {
  const r = spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: `t1${process.pid}`, transcript_path: join(tmp(), 'absent.jsonl') }) });
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, '');
});

test('context-check: stops at compact boundary, PreCompact resets Stop-loop marker', () => {
  const d = tmp(), f = join(d, 't.jsonl');
  const a = tok => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cb = postTokens => JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { postTokens } });
  const cg = input => spawnBank(['context-check'], { input: typeof input === 'string' ? input : JSON.stringify(input) });
  const guard = (lines, h = {}) => { writeFileSync(f, lines.join('\n') + '\n'); const r = cg(JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `s${Math.random()}`.replace('.', ''), ...h })); assert.equal(r.status, 0); return r.stdout; };
  assert.equal(guard([a(190000), cb(10000)]), '');
  assert.match(JSON.parse(guard([a(190000), cb(10000), a(186000)])).hookSpecificOutput.additionalContext, /Context 186k tokens/);
  const sid = `loop-compact-${process.pid}`, mark = markerOf(sid);
  rmSync(mark, { force: true });
  const stopH = { hook_event_name: 'Stop', stop_hook_active: true, session_id: sid };
  assert.match(JSON.parse(guard([a(190000)], stopH)).hookSpecificOutput.additionalContext, /Context 190k tokens/);
  assert.equal(guard([a(190000)], stopH), '', 'second Stop is silent');
  const pc = cg({ hook_event_name: 'PreCompact', session_id: sid });
  assert.equal(pc.status, 0);
  assert.match(pc.stdout, /^Leave out of the summary any context size or token count .*\/handoff or \/clear/, 'PreCompact stdout tells the summary to drop the stale warning');
  assert.ok(!pc.stdout.startsWith('{'), 'plain text, not a hook JSON envelope');
  assert.match(JSON.parse(guard([a(190000), cb(10000), a(186000)], stopH)).hookSpecificOutput.additionalContext, /Context 186k tokens/);
  rmSync(mark, { force: true });
  assert.equal(existsSync(mark), false, 'cleanup hits the sanitized marker path');
});

test('context-check: assistant usage older than the last PreCompact is stale, a newer one warns', () => {
  const f = join(tmp(), 't.jsonl'), sid = `stale${process.pid}`;
  const at = (tok, ms) => JSON.stringify({ type: 'assistant', timestamp: new Date(ms).toISOString(), message: { usage: { input_tokens: 10, cache_read_input_tokens: tok - 10, cache_creation_input_tokens: 0 } } });
  const cg = input => spawnBank(['context-check'], { input: JSON.stringify(input) });
  const guard = lines => { writeFileSync(f, lines.join('\n') + '\n'); return cg({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: sid }).stdout; };
  const stamp = join(tmpdir(), `bank-ctx-compact-${sid}`);
  rmSync(stamp, { force: true });
  try {
    const old = at(190000, Date.now() - 60000);
    assert.match(guard([old]), /Context 190k tokens/, 'no compact seen: warns');
    cg({ hook_event_name: 'PreCompact', session_id: sid });
    assert.equal(guard([old]), '', 'prompt during or just after compact, boundary not yet written');
    assert.match(JSON.parse(guard([old, at(186000, Date.now() + 60000)])).hookSpecificOutput.additionalContext, /Context 186k tokens/, 'a post-compact message counts again');
  } finally { rmSync(stamp, { force: true }); }
});

test('context-check: bank log nudge at turn 10/20 with no log, silent when a log newer than session start exists', () => {
  const bank = tmp(), repo = mkrepo('nudge-proj'), logdir = join(bank, 'work', 'nudge-proj', 'log');
  const cg = payload => spawnBank(['context-check'], { input: JSON.stringify(payload), env: { ...process.env, MEMORY_BANK: bank } });
  const turn = sid => { const r = cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: repo }); assert.equal(r.status, 0); return r.stdout; };
  const sid = `nudge${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  try {
    for (let i = 1; i <= 9; i++) assert.equal(turn(sid), '', `turn ${i} silent`);
    const o10 = JSON.parse(turn(sid));
    assert.equal(o10.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(o10.hookSpecificOutput.additionalContext, /10 user turns this session, no bank log written yet/);
    for (let i = 11; i <= 19; i++) assert.equal(turn(sid), '', `turn ${i} silent`);
    assert.match(JSON.parse(turn(sid)).hookSpecificOutput.additionalContext, /10 user turns this session/, 'turn 20 fires again');
  } finally { rmSync(tf, { force: true }); }
  const sid2 = `logged${process.pid}`, tf2 = join(tmpdir(), `bank-turns-${sid2}`);
  rmSync(tf2, { force: true });
  mkdirSync(logdir, { recursive: true });
  const lf = join(logdir, '2026-01-01-0100-a.md'); // future mtime: newer than any session start in this test
  writeFileSync(lf, 'log');
  const fut = new Date(Date.now() + 60000); utimesSync(lf, fut, fut);
  try {
    // Counter seeded at turn 9 (format `<turns> <birth ms>`, owner: turnNudge): turn 10 is the one that would nudge. Counting to 9 is asserted above.
    writeFileSync(tf2, `9 ${Date.now()}`);
    assert.equal(turn(sid2), '', 'turn 10 silent with session-fresh log');
  } finally { rmSync(tf2, { force: true }); }
  rmSync(lf, { force: true });

  // A real log whose slug contains "-stub-" should count as a log and not be ignored as a stub
  const sid3 = `stubslug${process.pid}`, tf3 = join(tmpdir(), `bank-turns-${sid3}`);
  rmSync(tf3, { force: true });
  const lf3 = join(logdir, '2026-10-29-1200-my-stub-notes.md');
  writeFileSync(lf3, 'log');
  utimesSync(lf3, fut, fut);
  try {
    writeFileSync(tf3, `9 ${Date.now()}`); // seeded at turn 9, as above
    assert.equal(turn(sid3), '', 'turn 10 silent with log having -stub- in slug');
  } finally { rmSync(tf3, { force: true }); }
});

test('context-check: turn counter only on UserPromptSubmit; token warn path unchanged alongside it', () => {
  const sid = `stopsid${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  const cg = payload => spawnBank(['context-check'], { input: JSON.stringify(payload) });
  try {
    for (let i = 0; i < 12; i++) cg({ hook_event_name: 'Stop', stop_hook_active: true, session_id: sid, tokens: 1000 });
    cg({ hook_event_name: 'PreCompact', session_id: sid });
    assert.equal(existsSync(tf), false, 'Stop/PreCompact never create the turn counter');
    assert.match(JSON.parse(cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, tokens: 190000 }).stdout).hookSpecificOutput.additionalContext, /Context 190k tokens/);
  } finally { rmSync(tf, { force: true }); }
});

test('context-check: turn 10 nudge plus 185k token warning print one JSON envelope with both texts', () => {
  const bank = tmp(), repo = mkrepo('both-proj'), f = join(tmp(), 't.jsonl');
  writeFileSync(f, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 189990, cache_creation_input_tokens: 0 } } }) + '\n');
  const cg = payload => spawnBank(['context-check'], { input: JSON.stringify(payload), env: { ...process.env, MEMORY_BANK: bank } });
  const sid = `both${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  try {
    for (let i = 1; i <= 9; i++) assert.equal(cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: repo }).stdout, '', `turn ${i} silent`);
    const r = cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: repo, transcript_path: f });
    assert.equal(r.status, 0);
    const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert.match(ctx, /10 user turns this session, no bank log written yet/);
    assert.match(ctx, /Context 190k tokens/);
  } finally { rmSync(tf, { force: true }); }
});

test('context-check: opencode tokens message carries the context-check: prefix, Claude message carries none', () => {
  const cc = h => spawnBank(['context-check'], { input: JSON.stringify({ session_id: `pfx${process.pid}`, tokens: 190000, ...h }) });
  const ctx = r => JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx(cc({ hook_event_name: 'opencode' })), /^context-check: Context 190k tokens\. Write bank log/);
  assert.match(ctx(cc({ hook_event_name: 'UserPromptSubmit' })), /^Context 190k tokens\./);
});

test('context-check: empty, malformed and non-object stdin print nothing and exit 0', () => {
  for (const input of ['', '{bad', 'null', '"é\n"', '[]']) {
    const r = spawnBank(['context-check'], { input });
    assert.equal(r.status, 0, JSON.stringify(input));
    assert.equal(r.stdout, '', JSON.stringify(input));
  }
});

test('context-check: BANK_CTX_WARN_TOKENS=1000 warns on a 10k-token transcript', () => {
  const f = join(tmp(), 't.jsonl');
  writeFileSync(f, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 9990, cache_creation_input_tokens: 0 } } }) + '\n');
  const cg = env => spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: f, session_id: `warnenv${process.pid}${Math.random()}`.replace('.', '') }), env: { ...process.env, ...env } });
  assert.equal(cg({}).stdout, '');
  assert.match(JSON.parse(cg({ BANK_CTX_WARN_TOKENS: '1000' }).stdout).hookSpecificOutput.additionalContext, /Context 10k tokens/);
});

test('context-check: BANK_TURN_NUDGE_TURNS=2 nudges on turn 2 and the message says "2 user turns"', () => {
  const bank = tmp(), repo = mkrepo('nudge2-proj');
  const cg = payload => spawnBank(['context-check'], { input: JSON.stringify(payload), env: { ...process.env, MEMORY_BANK: bank, BANK_TURN_NUDGE_TURNS: '2' } });
  const turn = sid => { const r = cg({ hook_event_name: 'UserPromptSubmit', session_id: sid, cwd: repo }); assert.equal(r.status, 0); return r.stdout; };
  const sid = `nudge2${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  try {
    assert.equal(turn(sid), '', 'turn 1 silent');
    assert.match(JSON.parse(turn(sid)).hookSpecificOutput.additionalContext, /2 user turns this session, no bank log written yet/);
    assert.equal(turn(sid), '', 'turn 3 silent');
    assert.match(JSON.parse(turn(sid)).hookSpecificOutput.additionalContext, /2 user turns this session/, 'turn 4 fires again');
  } finally { rmSync(tf, { force: true }); }
});

test('context-check: the turn nudge counts opencode calls, the bank decides the threshold', () => {
  const bank = tmp(), repo = mkrepo('nudge-cli-proj');
  // Threshold 3 through the config env key (default 10 is asserted in the claude test above): the bank decides it, and three turns prove the cli's event is counted.
  const cg = payload => spawnBank(['context-check'], { input: JSON.stringify(payload), env: { ...process.env, MEMORY_BANK: bank, BANK_TURN_NUDGE_TURNS: '3' } });
  const sid = `nudge-opencode${process.pid}`, tf = join(tmpdir(), `bank-turns-${sid}`);
  rmSync(tf, { force: true });
  try {
    for (let i = 1; i <= 2; i++) assert.equal(cg({ hook_event_name: 'opencode', session_id: sid, cwd: repo, tokens: 1000 }).stdout, '', `opencode turn ${i} silent below the threshold`);
    const ctx = JSON.parse(cg({ hook_event_name: 'opencode', session_id: sid, cwd: repo, tokens: 1000 }).stdout).hookSpecificOutput.additionalContext;
    assert.match(ctx, /3 user turns this session, no bank log written yet/, 'opencode');
    assert.doesNotMatch(ctx, /Context \d+k tokens/, 'below warn_tokens: no token warning');
  } finally { rmSync(tf, { force: true }); }
  const sidNoTok = `nudge-notok${process.pid}`, tfNoTok = join(tmpdir(), `bank-turns-${sidNoTok}`);
  rmSync(tfNoTok, { force: true });
  try {
    for (let i = 1; i <= 2; i++) cg({ hook_event_name: 'opencode', session_id: sidNoTok, cwd: repo });
    assert.match(JSON.parse(cg({ hook_event_name: 'opencode', session_id: sidNoTok, cwd: repo }).stdout).hookSpecificOutput.additionalContext, /3 user turns/, 'opencode without tokens still counts');
  } finally { rmSync(tfNoTok, { force: true }); }
});

test('context-check: unreadable transcript produces no warning and exits 0; later readable transcript warns', () => {
  const dirAsFile = tmp(), good = join(tmp(), 'good.jsonl'), sid = `unread${process.pid}`;
  writeFileSync(good, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 189990, cache_creation_input_tokens: 0 } } }) + '\n');
  const r1 = spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: dirAsFile, session_id: sid }) });
  assert.equal(r1.status, 0);
  assert.equal(r1.stdout, '');
  const r2 = spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: good, session_id: sid }) });
  assert.equal(r2.status, 0);
  assert.match(JSON.parse(r2.stdout).hookSpecificOutput.additionalContext, /Context 190k tokens/);
});

test('context-check: invalid event stdin or invalid transcript lines produce no warning and exit 0; later valid input warns', () => {
  const badTr = join(tmp(), 'bad.jsonl'), goodTr = join(tmp(), 'good.jsonl'), sid = `inval${process.pid}`;
  writeFileSync(badTr, '{not json\n{"type":"assistant"}\n');
  writeFileSync(goodTr, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 189990, cache_creation_input_tokens: 0 } } }) + '\n');
  for (const input of ['{not json', '[]', JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: badTr, session_id: sid })]) {
    const r = spawnBank(['context-check'], { input });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  const ok = spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', transcript_path: goodTr, session_id: sid }) });
  assert.equal(ok.status, 0);
  assert.match(JSON.parse(ok.stdout).hookSpecificOutput.additionalContext, /Context 190k tokens/);
});

test('context-check: worker role skips turn nudge, lead still receives it', () => {
  const bank = tmp(), repo = mkrepo('cc-role');
  assert.equal(spawnBank(['role-register', '--terminal', 'term_w', '--role', 'researcher'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  assert.equal(spawnBank(['role-register', '--terminal', 'term_l', '--role', 'lead'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo }).status, 0);
  const sidW = `ccw${process.pid}`, sidL = `ccl${process.pid}`;
  try {
    for (let i = 0; i < 2; i++) {
      assert.equal(spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sidW, cwd: repo }), env: { ...process.env, MEMORY_BANK: bank, BANK_TURN_NUDGE_TURNS: '2', ORCA_TERMINAL_HANDLE: 'term_w' } }).stdout, '');
    }
    assert.equal(spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sidL, cwd: repo }), env: { ...process.env, MEMORY_BANK: bank, BANK_TURN_NUDGE_TURNS: '2', ORCA_TERMINAL_HANDLE: 'term_l' } }).stdout, '');
    const r = spawnBank(['context-check'], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: sidL, cwd: repo }), env: { ...process.env, MEMORY_BANK: bank, BANK_TURN_NUDGE_TURNS: '2', ORCA_TERMINAL_HANDLE: 'term_l' } });
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /2 user turns this session/);
  } finally {
    rmSync(join(tmpdir(), `bank-turns-${sidW}`), { force: true });
    rmSync(join(tmpdir(), `bank-turns-${sidL}`), { force: true });
  }
});
