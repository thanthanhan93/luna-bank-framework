import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPT, tmp, mkbank, mkput, mkrepo, stubIn } from '../testkit.mjs';
import { applies, read } from './opencode.mjs';

const put = mkput(0);

const fakeOpencode = () => {
  const fakeBin = tmp(), fixPath = join(fakeBin, 'fix.json');
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  return { fixPath, withPath: (fn, path = `${fakeBin}:${process.env.PATH}`) => {
    const old = process.env.PATH;
    process.env.PATH = path;
    try { return fn(); } finally { process.env.PATH = old; }
  } };
};

test('opencode source: export -> normalized records with _l; read() fields exact', () => {
  const oc = fakeOpencode();
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'log it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't1', name: 'shell', state: { status: 'completed', input: { command: 'ls' } }, time: { completed: 1200 } }] },
  ] }));
  const r = oc.withPath(() => read({}, 'ses_aaaaaaaa11111111'));
  assert.deepEqual(r.records.map(o => [o.type, o._l]), [['user', 1], ['assistant', 2], ['assistant', 3]]);
  assert.deepEqual(r.records[0].message, { content: [{ type: 'text', text: 'log it' }] });
  assert.deepEqual(r.records[1].message.content[0], { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } });
  assert.equal(r.records[0].timestamp, '1970-01-01T00:00:01.000Z');
  assert.equal(r.id8, '11111111');
  assert.equal(r.pointer, 'opencode session export ses_aaaaaaaa11111111');
  assert.equal(r.signalEveryRun, true);
});

test('opencode source: missing binary or failed export -> records null; zero messages -> [] not null', () => {
  const oc = fakeOpencode();
  let r = oc.withPath(() => read({}, 'ses_aaaaaaaa22222222'), '/nonexistent');
  assert.equal(r.records, null);
  assert.equal(r.signalEveryRun, true);
  const failBin = tmp();
  writeFileSync(join(failBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  r = oc.withPath(() => read({}, 'ses_aaaaaaaa33333333'), `${failBin}:${process.env.PATH}`);
  assert.equal(r.records, null);
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [] }));
  r = oc.withPath(() => read({}, 'ses_aaaaaaaa44444444'));
  assert.deepEqual(r.records, []);
});

test('opencode source: BANK_OPENCODE_TIMEOUT_MS bounds the export', () => {
  const fakeBin = tmp(), fixPath = join(fakeBin, 'fix.json');
  writeFileSync(fixPath, JSON.stringify({ messages: [] }));
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\nsleep 2\ncat "${fixPath}"\n`, { mode: 0o755 });
  const oldPath = process.env.PATH, oldMs = process.env.BANK_OPENCODE_TIMEOUT_MS;
  process.env.PATH = `${fakeBin}:${oldPath}`;
  try {
    process.env.BANK_OPENCODE_TIMEOUT_MS = '100';
    assert.equal(read({}, 'ses_aaaaaaaa11111111').records, null);
    delete process.env.BANK_OPENCODE_TIMEOUT_MS;
    assert.deepEqual(read({}, 'ses_aaaaaaaa11111111').records, []);
  } finally {
    process.env.PATH = oldPath;
    if (oldMs === undefined) delete process.env.BANK_OPENCODE_TIMEOUT_MS; else process.env.BANK_OPENCODE_TIMEOUT_MS = oldMs;
  }
});

test('opencode source: applies truth table; boundary sid 8 chars after ses_', () => {
  assert.equal(applies({}, 'ses_abc'), true);
  assert.equal(applies({ transcript_path: '/x' }, 'ses_abc'), false);
  assert.equal(applies({}, 'uuid'), false);
  const r = read({}, 'ses_1234');
  assert.equal(r.id8, 'ses_1234');
  assert.equal(r.pointer, 'opencode session export ses_1234');
  assert.equal(r.signalEveryRun, true);
  assert.equal(r.records, null);
});

test('ses_ id: stub name uses the last 8 chars, transcript is the export command', () => {
  const bank = tmp(), repo = mkrepo('p10s'), dir = join(bank, 'work/p10s/log');
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];
  const sesId = 'ses_123456789012abcdefgh';
  stubIn(bank, repo, { session_id: sesId, hook_event_name: 'opencode' });
  const sesStub = ls().find(f => f.endsWith('-stub-abcdefgh.md'));
  assert.ok(sesStub);
  assert.match(readFileSync(join(dir, sesStub), 'utf8'), new RegExp(`transcript: opencode session export ${sesId}`));
});

test('K1 stub: opencode export gives user text and bank writes in the same shape', () => {
  const bank = tmp(), repo = mkrepo('k1oc'), dir = join(bank, 'work/k1oc/log'), bin = tmp();
  const json = { messages: [{ type: 'user', text: 'oc first', time: { created: 1 } }, { type: 'assistant', content: [{ type: 'tool', id: 'c1', name: 'shell', time: { created: 2, completed: 3 }, state: { input: { command: `echo x > ${bank}/knowledge/k1oc/a.md` }, status: 'completed' } }] }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012ocococ12', cwd: repo, hook_event_name: 'opencode' }), encoding: 'utf8' });
  const t = readFileSync(join(dir, readdirSync(dir).find(n => /-stub-ocococ12\.md$/.test(n))), 'utf8');
  assert.match(t, /user turns: 1\ntool uses: 1\nuser:\n- L1: oc first\nbank writes:\n- knowledge\/k1oc\/a\.md\n/);
});

test('B6 stub: opencode aborted arms after-interrupt capture', () => {
  const bank2 = tmp(), repo2 = mkrepo('b6o'), bin = tmp();
  const json = { messages: [{ type: 'user', text: 'oc start', time: { created: 1 } }, { type: 'assistant', content: [{ type: 'tool', id: 'c1', name: 'shell', time: { created: 2, completed: 3 }, state: { input: { command: 'sleep 9' }, status: 'error', error: { type: 'aborted' } } }] }, { type: 'user', text: 'oc redirect', time: { created: 4 } }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank2, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012b6b6b612', cwd: repo2, hook_event_name: 'opencode' }), encoding: 'utf8' });
  const d2 = join(bank2, 'work/b6o/log');
  assert.match(readFileSync(join(d2, readdirSync(d2)[0]), 'utf8'), /after interrupt: oc redirect\n/);
});

test('log-stub opencode export: no truncation, write/patch detection, signals, fallback, user text check', () => {
  const bank = tmp(), repo = mkrepo('p11'), dir = join(bank, 'work/p11/log');
  const fakeBin = tmp(), fixPath = join(fakeBin, 'fix.json');
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  const pad = 'x'.repeat(1200000);
  const setFix = obj => writeFileSync(fixPath, JSON.stringify({ ...obj, pad }));
  const stub = (h, env = { PATH: `${fakeBin}:${process.env.PATH}` }) =>
    spawnSync(process.execPath, [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, ...env }, cwd: repo, input: JSON.stringify(h), encoding: 'utf8' });
  const ls = () => existsSync(dir) ? readdirSync(dir) : [];

  const sidA = 'ses_aaaaaaaa11111111';
  put(bank, 'work/p11/log/2026-01-01-0000-stub-11111111.md', 'stub\n');
  assert.ok(ls().some(f => f.includes('11111111')));
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'log it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't1', name: 'write', state: { status: 'completed', input: { path: join(dir, '2026-01-01-0000-real.md') } } }] }
  ] });
  stub({ session_id: sidA, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.match(readFileSync(join(dir, ls().find(f => f.includes('11111111'))), 'utf8'), /session wrote a log; transcript for signals only/);

  const sidB = 'ses_aaaaaaaa22222222';
  const relPath = relative(repo, join(dir, '2026-01-01-0000-patch.md'));
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'patch it' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 't2', name: 'apply_patch', state: { status: 'completed', input: { patchText: `*** Add File: ${relPath}\n+ # heading\n` } } }] }
  ] });
  stub({ session_id: sidB, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.match(readFileSync(join(dir, ls().find(f => f.includes('22222222'))), 'utf8'), /session wrote a log; transcript for signals only/);

  const sidC = 'ses_aaaaaaaa33333333';
  const sh = (id, error, time) => ({ type: 'tool', id, name: 'shell', time, state: { status: 'error', input: { command: 'make x' }, error: { type: error } } });
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'try commands' },
    { type: 'assistant', time: { created: 1100 }, content: /** @type {Record<string, unknown>[]} */ ([1, 2, 3].map(i => sh(`t${i}`, 'permission.rejected'))).concat([4, 5, 6].map(i => sh(`t${i}`, 'aborted')),
      { type: 'tool', id: 'w', name: 'shell', time: { created: 2000, ran: 199000, completed: 202000 }, state: { status: 'completed', input: { command: 'sleep' } } }) }
  ] });
  stub({ session_id: sidC, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s3 = ls().find(f => f.includes('33333333'));
  assert.ok(s3);
  const s3Body = readFileSync(join(dir, s3), 'utf8');
  assert.doesNotMatch(s3Body, /signals:|repeated|denials:|interrupts:|longest tool wait/);
  assert.match(s3Body, /denied:\n- Bash: make x\n/);
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'try commands' },
    { type: 'assistant', time: { created: 1100 }, content: [{ type: 'tool', id: 'e1', name: 'shell', time: { created: 2000, completed: 2100 }, state: { status: 'error', input: { command: 'make y' }, error: 'ExitPlanMode disabled' } }] }
  ] });
  stub({ session_id: sidC, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.match(readFileSync(join(dir, ls().find(f => f.includes('33333333'))), 'utf8'), /signals:\n- tool errors: 1\n {2}- ExitPlanMode disabled\n/);

  const sidD = 'ses_aaaaaaaa44444444';
  stub({ session_id: sidD, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' }, { PATH: '/usr/bin:/bin' });
  const s4 = ls().find(f => f.includes('44444444'));
  assert.ok(s4);
  const s4Body = readFileSync(join(dir, s4), 'utf8');
  assert.match(s4Body, /session left no log/);
  assert.doesNotMatch(s4Body, /signals:/);
  assert.match(s4Body, new RegExp(`transcript: opencode session export ${sidD}`));

  const sidE = 'ses_aaaaaaaa55555555';
  setFix({ messages: [
    { type: 'assistant', time: { created: 1000 }, content: [{ type: 'tool', id: 't5', name: 'shell', state: { status: 'completed', input: { command: 'echo hi' } } }] }
  ] });
  stub({ session_id: sidE, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  assert.equal(ls().some(f => f.includes('55555555')), false);

  const sidD2 = 'ses_aaaaaaaa44444445';
  writeFileSync(join(fakeBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  stub({ session_id: sidD2, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s42 = ls().find(f => f.includes('44444445'));
  assert.ok(s42);
  assert.match(readFileSync(join(dir, s42), 'utf8'), /session left no log/);

  const sidF = 'ses_aaaaaaaa66666666';
  writeFileSync(join(fakeBin, 'opencode'), `#!/bin/sh\ncat "${fixPath}"\n`, { mode: 0o755 });
  setFix({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'what is the verdict' },
    { type: 'assistant', time: { created: 1100 }, text: 'verdict: keep engram, adopt 3 ideas', content: [{ type: 'tool', id: 't6', name: 'shell', state: { status: 'completed', input: { command: 'echo done' } } }] }
  ] });
  stub({ session_id: sidF, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' });
  const s6 = ls().find(f => f.includes('66666666'));
  assert.ok(s6);
  assert.doesNotMatch(readFileSync(join(dir, s6), 'utf8'), /assistant final:|verdict: keep engram/);
});

test('opencode source: read tool maps to Read with absolute file_path; no path emits only the tool_result', () => {
  const oc = fakeOpencode();
  const tool = (id, input) => ({ type: 'tool', id, name: 'read', state: { status: 'completed', input }, time: { completed: 1200 } });
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [
    { type: 'assistant', time: { created: 1100 }, content: [tool('t9', { filePath: '/abs/x.ts' }), tool('t10', {})] },
  ] }));
  const r = oc.withPath(() => read({}, 'ses_aaaaaaaa55555555'));
  const uses = r.records.flatMap(o => o.message.content).filter(x => x.type === 'tool_use');
  assert.deepEqual(uses, [{ type: 'tool_use', id: 't9', name: 'Read', input: { file_path: '/abs/x.ts' } }]);
  assert.equal(r.records.filter(o => o.message.content[0].type === 'tool_result').length, 2);
});

test('opencode: relative write path resolves against h.cwd, not the spawn cwd', () => {
  const bank = tmp(), repo = mkrepo('pocrel'), dir = join(bank, 'work/pocrel/log'), bin = tmp();
  const rel = relative(repo, join(dir, '2026-01-01-0000-rel.md'));
  const json = { messages: [
    { type: 'user', time: { created: 1000 }, text: 'write it' },
    { type: 'assistant', time: { created: 1100 }, content: [
      { type: 'tool', id: 'w1', name: 'write', state: { status: 'completed', input: { path: rel } } },
      { type: 'tool', id: 'e1', name: 'shell', time: { created: 1200, completed: 1300 }, state: { status: 'error', input: { command: 'make z' }, error: 'boom happened' } }] },
  ] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012relrel12', cwd: repo, hook_event_name: 'opencode' }), encoding: 'utf8' });
  const f = readdirSync(dir).find(n => /-stub-relrel12\.md$/.test(n));
  assert.ok(f);
  assert.match(readFileSync(join(dir, f), 'utf8'), /session wrote a log/);
});

test('opencode turn end stamps session: and cwd: on the log the session wrote, without closed:; an unchanged log keeps its mtime', () => {
  const bank = tmp(), repo = mkrepo('ocst'), dir = join(bank, 'work/ocst/log'), bin = tmp(), sid = 'ses_123456789012stampst1';
  const log = join(dir, '2026-11-14-0900-oc-log.md'), other = join(dir, '2026-11-14-0901-other.md');
  put(bank, 'work/ocst/log/2026-11-14-0900-oc-log.md', '# oc log\n\nDone:\n- x\n');
  put(bank, 'work/ocst/log/2026-11-14-0901-other.md', '# other session log\n');
  const json = { messages: [{ type: 'user', text: 'log it', time: { created: 1000 } }, { type: 'assistant', content: [{ type: 'tool', id: 'w1', name: 'write', time: { created: 1100, completed: 1200 }, state: { status: 'completed', input: { path: log } } }] }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  const run = () => spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: sid, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' }), encoding: 'utf8' });
  run();
  const t = readFileSync(log, 'utf8');
  assert.match(t, new RegExp(`^session: ${sid}$`, 'm'));
  assert.match(t, new RegExp(`^cwd: ${repo}$`, 'm'));
  assert.doesNotMatch(t, /^closed:/m);
  assert.doesNotMatch(readFileSync(other, 'utf8'), /^session:/m);
  const m = statSync(log).mtimeMs;
  run();
  assert.equal(statSync(log).mtimeMs, m);
});

test('opencode turn end keeps a closed log closed and never stamps a log the session only read', () => {
  const bank = tmp(), repo = mkrepo('ocst2'), dir = join(bank, 'work/ocst2/log'), bin = tmp(), sid = 'ses_123456789012stampst2';
  const mine = join(dir, '2026-11-14-0900-mine.md'), theirs = join(dir, '2026-11-14-0901-theirs.md');
  put(bank, 'work/ocst2/log/2026-11-14-0900-mine.md', '---\nclosed: 2026-11-14T09:30:00.000Z\n---\n# mine closed log\n\nDone:\n- x\n');
  put(bank, 'work/ocst2/log/2026-11-14-0901-theirs.md', '---\nsession: ses_other00000000000000a\n---\n# another session heading line\n\nDone:\n- y\n');
  const closedAt = Date.parse('2026-11-14T09:30:00.000Z');
  utimesSync(mine, closedAt / 1000, closedAt / 1000);
  const json = { messages: [{ type: 'user', text: 'x', time: { created: 1000 } }, { type: 'assistant', content: [
    { type: 'tool', id: 'w1', name: 'write', time: { created: 1100, completed: 1200 }, state: { status: 'completed', input: { path: mine } } },
    { type: 'tool', id: 'b1', name: 'bash', time: { created: 1300, completed: 1400 }, state: { status: 'completed', input: { command: 'grep -rn "# another session heading line" .' } } }] }] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: sid, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' }), encoding: 'utf8' });
  assert.match(readFileSync(mine, 'utf8'), new RegExp(`^session: ${sid}$`, 'm'));
  assert.equal(statSync(mine).mtimeMs, closedAt, 'stamping a closed log keeps its mtime so it stays closed');
  assert.match(readFileSync(theirs, 'utf8'), /^session: ses_other00000000000000a$/m, 'a log the session only read keeps its own session');
});

const OC_COLS = {
  session: 'id project_id workspace_id parent_id slug directory path title version share_url summary_additions summary_deletions summary_files summary_diffs metadata cost tokens_input tokens_output tokens_reasoning tokens_cache_read tokens_cache_write revert permission agent model time_created time_updated time_compacting time_archived',
  session_message: 'id session_id type seq time_created time_updated data',
  message: 'id session_id time_created time_updated data',
  session_v2: 'id project_id workspace_id parent_id fork_session_id fork_boundary slug directory path title version share_url summary_additions summary_deletions summary_files summary_diffs metadata cost tokens_input tokens_output tokens_reasoning tokens_cache_read tokens_cache_write revert permission agent model time_created time_updated time_compacting time_archived time_suspended resume_attempts time_idle time_viewed idle_outcome time_busy',
};
async function ocStore(tables) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = join(tmp(), 'opencode.db'), d = new DatabaseSync(db);
  for (const [t, rows] of Object.entries(tables)) {
    d.exec(`CREATE TABLE ${t} (${OC_COLS[t].split(' ').map(c => c === 'id' ? 'id text PRIMARY KEY' : c).join(', ')})`);
    if (!rows.length) continue;
    const ins = d.prepare(`INSERT INTO ${t} (id, parent_id, directory, time_updated, version) VALUES (?, ?, ?, ?, ?)`);
    for (const r of rows) ins.run(...r, t === 'session_v2' ? '2.2.6' : '1.0.0');
  }
  d.close();
  return db;
}

test('opencode recentSessions(): top-level sessions updated since the window, from session_v2 (2.2.6) and the legacy session table, deduped by id; missing store -> []', async () => {
  const { recentSessions } = await import('./opencode.mjs');
  const row = (id, cwd, t) => ({ session_id: id, cwd, mtimeMs: t, lastRecordTs: t });
  const v2only = await ocStore({ session_v2: [['ses_old0000000001', null, '/w/a', 100], ['ses_new0000000002', null, '/w/b', 300], ['ses_kid0000000003', 'ses_new0000000002', '/w/b', 400]] });
  assert.deepEqual(recentSessions(200, v2only), [row('ses_new0000000002', '/w/b', 300)]);
  const legacyOnly = await ocStore({ session: [['ses_leg0000000001', null, '/w/l', 500]] });
  assert.deepEqual(recentSessions(200, legacyOnly), [row('ses_leg0000000001', '/w/l', 500)]);
  const both = await ocStore({ session: [['ses_dup0000000001', null, '/w/d', 250], ['ses_leg0000000002', null, '/w/l', 260]], session_v2: [['ses_dup0000000001', null, '/w/d', 600], ['ses_new0000000003', null, '/w/n', 700]] });
  assert.deepEqual(recentSessions(200, both), [row('ses_new0000000003', '/w/n', 700), row('ses_dup0000000001', '/w/d', 600), row('ses_leg0000000002', '/w/l', 260)]);
  assert.deepEqual(recentSessions(0, join(tmp(), 'missing.db')), []);
});

test('log-sweep CLI: an idle opencode session with no stub gets one, closed by the sweep', () => {
  const bank = tmp(), repo = mkrepo('psw-oc'), fake = fakeOpencode(), sid = 'ses_sweep000000000001', old = Date.now() - 3 * 3600e3;
  writeFileSync(fake.fixPath, JSON.stringify({ messages: [{ type: 'user', time: { created: old }, text: 'hello' }] }));
  return ocStore({ session: [], session_v2: [[sid, null, repo, old]] }).then(db => {
    const r = fake.withPath(() => spawnSync(process.execPath, [SCRIPT, 'log-sweep'], { env: { ...process.env, HOME: tmp(), MEMORY_BANK: bank, BANK_OPENCODE_DB: db }, cwd: tmp(), encoding: 'utf8' }));
    assert.equal(r.status, 0, r.stderr);
    const dir = join(bank, 'work/psw-oc/log'), f = existsSync(dir) ? readdirSync(dir).filter(x => x.includes('-stub-')) : [];
    assert.equal(f.length, 1);
    const text = readFileSync(join(dir, f[0]), 'utf8');
    assert.match(text, /opencode sweep/); assert.match(text, /^closed: /m); assert.match(text, new RegExp(`session: ${sid}`));
  });
});

test('opencode recentSessions(): lastRecordTs = newest user/assistant message time_created, not session time_updated; no messages -> time_updated', async () => {
  const { recentSessions } = await import('./opencode.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const db = await ocStore({ session_v2: [['ses_lag0000000001', null, '/w/a', 60000], ['ses_nom0000000002', null, '/w/b', 70000]], session_message: [] });
  const d = new DatabaseSync(db), ins = d.prepare('INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)');
  ins.run('m1', 'ses_lag0000000001', 'user', 1, 1000, 1000);
  ins.run('m2', 'ses_lag0000000001', 'assistant', 2, 2000, 9000);
  ins.run('m3', 'ses_lag0000000001', 'idle', 3, 50000, 60000);
  d.close();
  assert.deepEqual(recentSessions(0, db).map(r => [r.session_id, r.mtimeMs, r.lastRecordTs]), [['ses_nom0000000002', 70000, 70000], ['ses_lag0000000001', 60000, 2000]]);
});

test('log-sweep CLI: an opencode stub closed at its last record is not rewritten when time_updated trails it by more than 5 s', () => {
  const bank = tmp(), repo = mkrepo('psw-lag'), fake = fakeOpencode(), sid = 'ses_lagsweep00000001', old = Date.now() - 3 * 3600e3;
  writeFileSync(fake.fixPath, JSON.stringify({ messages: [{ type: 'user', time: { created: old }, text: 'hello' }] }));
  return ocStore({ session_v2: [[sid, null, repo, old + 60e3]], session_message: [] }).then(async db => {
    const { DatabaseSync } = await import('node:sqlite');
    const d = new DatabaseSync(db); d.prepare('INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?)').run('m1', sid, 'user', 1, old, old); d.close();
    const run = () => fake.withPath(() => spawnSync(process.execPath, [SCRIPT, 'log-sweep'], { env: { ...process.env, HOME: tmp(), MEMORY_BANK: bank, BANK_OPENCODE_DB: db }, cwd: tmp(), encoding: 'utf8' }));
    assert.equal(run().status, 0);
    const dir = join(bank, 'work/psw-lag/log'), f = join(dir, readdirSync(dir).find(x => x.includes('-stub-')));
    assert.match(readFileSync(f, 'utf8'), new RegExp(`^closed: ${new Date(old).toISOString()}$`, 'm'));
    const past = (old + 1000) / 1000; utimesSync(f, past, past);
    assert.equal(run().status, 0);
    assert.equal(statSync(f).mtimeMs, old + 1000, 'second sweep leaves the closed stub alone');
  });
});

test('opencode v2ToolSessions(): missing store or v2 tables -> []; a store that cannot be read throws', async () => {
  const { v2ToolSessions } = await import('./opencode.mjs');
  assert.deepEqual(v2ToolSessions(0, join(tmp(), 'missing.db')), []);
  assert.deepEqual(v2ToolSessions(0, await ocStore({ session: [] })), []);
  const bad = join(tmp(), 'bad.db'); writeFileSync(bad, 'not a sqlite file');
  assert.throws(() => v2ToolSessions(0, bad));
});

test('opencode v2ToolSessions(): tool calls come from session_part (2026-11-27 layout) and from message content (older rows); a child session folds into its root as subCalls', async () => {
  const { v2ToolSessions } = await import('./opencode.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  const db = join(tmp(), 'oc-parts.db'), d = new DatabaseSync(db);
  d.exec(`CREATE TABLE session_v2 (id text PRIMARY KEY, parent_id text, directory text, time_updated integer);
    CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text);
    CREATE TABLE session_part (message_id text, session_id text, ordinal integer, type text, call_id text, time_created integer, time_updated integer, data text)`);
  d.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)').run('ses_root', null, '/w/r', 1000);
  d.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)').run('ses_kid', 'ses_root', '/w/r', 1000);
  d.prepare('INSERT INTO session_v2 VALUES (?, ?, ?, ?)').run('ses_old', null, '/w/o', 1000);
  const msg = d.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)'), part = d.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const tool = (name, input, created) => JSON.stringify({ type: 'tool', id: `t-${name}`, name, state: { status: 'completed', input }, time: { created } });
  msg.run('m1', 'ses_root', 'assistant', 3, 5000, 5000, JSON.stringify({ type: 'assistant', content: [] }));
  part.run('m1', 'ses_root', 0, 'text', null, 5000, 5000, JSON.stringify({ type: 'text', text: 'hi' }));
  part.run('m1', 'ses_root', 1, 'tool', null, 5001, 5001, tool('skill', { id: 'pstack-poteto-mode' }, 5001));
  part.run('m1', 'ses_root', 2, 'tool', null, 5002, 5002, tool('shell', { command: 'git status' }, 5002));
  msg.run('m2', 'ses_kid', 'assistant', 1, 6000, 6000, JSON.stringify({ type: 'assistant', content: [] }));
  part.run('m2', 'ses_kid', 0, 'tool', null, 6000, 6000, tool('read', { path: '/w/r/x/SKILL.md' }, 6000));
  msg.run('m3', 'ses_old', 'assistant', 1, 7000, 7000, JSON.stringify({ type: 'assistant', content: [JSON.parse(tool('shell', { command: 'ls' }, 7000))] }));
  msg.run('m4', 'ses_old', 'assistant', 2, 7500, 7500, JSON.stringify({ type: 'assistant', content: [] }));
  part.run('m4', 'ses_old', 0, 'tool', null, 7500, 7500, tool('skill', { id: 'x' }, 7500));
  d.close();
  const got = v2ToolSessions(0, db).sort((a, b) => a.session.localeCompare(b.session));
  assert.deepEqual(got.map(s => [s.session, s.cwd, s.calls.map(c => [c.name, c.line]), s.subCalls.map(c => c.name)]), [
    ['ses_old', '/w/o', [['Bash', 1], ['Skill', 2]], []],
    ['ses_root', '/w/r', [['Skill', 3], ['Bash', 3]], ['Read']],
  ]);
  assert.deepEqual(got[1].calls[0].input, { skill: 'pstack-poteto-mode' });
  assert.equal(got[1].start, new Date(5001).toISOString());
});

test('opencode export failure: writes pointer-only stub that curate prep treats as noise', () => {
  const bank = mkbank(), repo = mkrepo('oc-fail'), logDir = join(bank, 'work/oc-fail/log'), failBin = tmp();
  writeFileSync(join(failBin, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const sid = 'ses_fail000000000001';
  const r = spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${failBin}:${process.env.PATH}` }, cwd: repo, input: JSON.stringify({ session_id: sid, cwd: repo, hook_event_name: 'opencode session.execution.succeeded' }), encoding: 'utf8' });
  assert.equal(r.status, 0);
  const files = readdirSync(logDir).filter(f => f.includes('-stub-'));
  assert.equal(files.length, 1);
  assert.match(readFileSync(join(logDir, files[0]), 'utf8'), new RegExp(`transcript: opencode session export ${sid}`));
  const old = (Date.now() - 3 * 3600e3) / 1000;
  utimesSync(join(logDir, files[0]), old, old);
  const prep = spawnSync('node', [SCRIPT, 'curate', 'prep', '--project', 'oc-fail'], { env: { ...process.env, MEMORY_BANK: bank }, cwd: repo, encoding: 'utf8' });
  assert.equal(prep.status, 0, prep.stderr);
  assert.match(prep.stdout, /0 units in 0 batches, 1 noise/);
});

test('opencode source: skill tool call maps to Skill and log-stub records bank skill in bank items used', () => {
  const bank = mkbank(), repo = mkrepo('oc-sk'), dir = join(bank, 'work/oc-sk/log'), bin = tmp();
  put(bank, 'skills/global/my-oc-skill/SKILL.md', '---\nname: my-oc-skill\ndescription: d\n---\nbody\n');
  const json = { messages: [
    { type: 'user', text: 'use skill', time: { created: 1000 } },
    { type: 'assistant', content: [{ type: 'tool', id: 's1', name: 'skill', time: { created: 2000, completed: 3000 }, state: { input: { name: 'my-oc-skill' }, status: 'completed' } }] },
  ] };
  writeFileSync(join(bin, 'opencode'), `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(json)}\nEOF\n`, { mode: 0o755 });
  const r = spawnSync('node', [SCRIPT, 'log-stub'], { env: { ...process.env, MEMORY_BANK: bank, PATH: `${bin}:${process.env.PATH}` }, cwd: tmp(), input: JSON.stringify({ session_id: 'ses_123456789012sk123456', cwd: repo, hook_event_name: 'opencode' }), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const t = readFileSync(join(dir, readdirSync(dir).find(n => /-stub-sk123456\.md$/.test(n))), 'utf8');
  assert.match(t, /bank items used:\n- skills\/global\/my-oc-skill: skill\n/);
});

test('opencode source: assistant content text blocks emit assistant text records; reasoning is skipped', () => {
  const oc = fakeOpencode();
  writeFileSync(oc.fixPath, JSON.stringify({ messages: [
    { type: 'user', time: { created: 1000 }, text: 'ask' },
    { type: 'assistant', time: { created: 1100 }, content: [
      { type: 'reasoning', text: 'internal thought' },
      { type: 'text', text: 'first reply' },
      { type: 'tool', id: 't1', name: 'shell', state: { status: 'completed', input: { command: 'ls' } }, time: { completed: 1200 } },
      { type: 'text', text: 'final reply' },
    ] },
  ] }));
  const r = oc.withPath(() => read({}, 'ses_aaaaaaaa77777777'));
  assert.deepEqual(
    r.records.map(o => [o.type, o.message.content[0]]),
    [
      ['user', { type: 'text', text: 'ask' }],
      ['assistant', { type: 'text', text: 'first reply' }],
      ['assistant', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }],
      ['assistant', { type: 'tool_result', tool_use_id: 't1', is_error: false, content: '' }],
      ['assistant', { type: 'text', text: 'final reply' }],
    ],
  );
});

test('opencode readDb preserves tool state.content text in tool_result.content', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readDb } = await import('./opencode.mjs');
  const sid = 'ses_readdb00000001';
  const dbPath = join(tmp(), 'opencode-readdb.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session_v2 (id TEXT PRIMARY KEY);
    CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, time_created INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL, type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
  `);
  db.prepare('INSERT INTO session_v2 (id) VALUES (?)').run(sid);
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?)').run('m1', sid, 1, 'assistant', 1100, JSON.stringify({ time: { created: 1100 } }));
  db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('m1', sid, 1, 'tool', 'c1', 1100, 1150, JSON.stringify({ type: 'tool', id: 'c1', name: 'shell', state: { status: 'completed', input: { command: 'orca orchestration check' }, content: [{ type: 'text', text: 'msg_1 worker_done PR #10' }] } }));
  db.close();
  const got = readDb(sid, dbPath);
  assert.ok(got.records);
  const res = got.records.find(r => r.message?.content?.[0]?.type === 'tool_result');
  assert.equal(res?.message?.content?.[0]?.content, 'msg_1 worker_done PR #10');
});
