import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { DAY_MS } from '../../infra/config.mjs';
import { eligible, indexStubs, readSeen, markSeen, sweep } from './log-sweep.mjs';
import { cfgDefault } from '../../infra/config.mjs';
const SEEN_MAX = cfgDefault('windows.sweep_seen_max_sessions');

const H = 3600e3, NOW = Date.UTC(2026, 0, 2), T = Date.UTC(2026, 0, 1, 0, 10);
/** @template T @param {string} name @param {string} value @param {() => T} fn */
const withEnv = (name, value, fn) => { const old = process.env[name]; process.env[name] = value; try { return fn(); } finally { if (old === undefined) delete process.env[name]; else process.env[name] = old; } };

test('eligible: live window gates both clauses; closed compared with the last record timestamp, never mtime', () => {
  assert.equal(eligible(NOW - 10 * 60e3, T, null, NOW), false, 'live, no record');
  assert.equal(eligible(NOW - 10 * 60e3, T, { closedMs: T - H }, NOW), false, 'live, old record');
  assert.equal(eligible(NOW - 3 * H, T, null, NOW), true, 'idle, no record');
  assert.equal(eligible(NOW - 3 * H, T, { closedMs: T - H }, NOW), true, 'idle, closed before last record');
  assert.equal(eligible(NOW - 3 * H, T, { closedMs: T - 1000 }, NOW), false, 'inside tolerance');
  assert.equal(eligible(NOW - 3 * H, T, { closedMs: T }, NOW), false, 'closed at last record');
  assert.equal(eligible(T + 30 * 60e3, T, { closedMs: T }, T + 4 * H), false, 'mtime 30 min after T (timestamp-less trailing line)');
  assert.equal(eligible(NOW - 3 * H, 0, { closedMs: T }, NOW), false, 'no record timestamp');
});

/** @param {string} bank @param {string} proj @param {string} id @param {string} [closed] */
const stubFile = (bank, proj, id, closed) => {
  const f = join(bank, 'work', proj, 'log', `2026-01-01-0000-stub-${id}.md`);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, `---\nsession: ${id}\n${closed ? `closed: ${closed}\n` : ''}---\nbody\n`);
  return f;
};

test('indexStubs: id -> closedMs over every project; larger closedMs wins; non-stubs ignored', () => {
  const b = tmp();
  stubFile(b, 'a', 'aaaa1111', '2026-01-01T00:10:00.000Z');
  stubFile(b, 'b', 'bbbb2222');
  stubFile(b, 'a', 'cccc3333', '2026-01-01T00:10:00.000Z');
  stubFile(b, 'b', 'cccc3333', '2026-01-01T00:20:00.000Z');
  mkdirSync(join(b, 'work', 'a', 'log'), { recursive: true });
  writeFileSync(join(b, 'work', 'a', 'log', '2026-01-01-0000-real.md'), 'x');
  const m = indexStubs(b);
  assert.deepEqual([...m].sort(), [
    ['aaaa1111', { closedMs: Date.parse('2026-01-01T00:10:00.000Z') }],
    ['bbbb2222', { closedMs: 0 }],
    ['cccc3333', { closedMs: Date.parse('2026-01-01T00:20:00.000Z') }],
  ]);
  assert.equal(indexStubs(join(b, 'missing')).size, 0);
});

test('indexStubs: includes archived stubs in work/<p>/log/archive/', () => {
  const b = tmp();
  stubFile(b, 'a', 'aaaa1111', '2026-01-01T00:10:00.000Z');
  const archDir = join(b, 'work', 'a', 'log', 'archive');
  mkdirSync(archDir, { recursive: true });
  writeFileSync(join(archDir, '2026-01-01-0000-stub-archived.md'), '---\nsession: archived\nclosed: 2026-01-01T00:30:00.000Z\n---\nbody\n');
  const m = indexStubs(b);
  assert.equal(m.get('archived')?.closedMs, Date.parse('2026-01-01T00:30:00.000Z'));
});

test('indexStubs: archived collision uses original session id for each source', () => {
  const b = tmp(), dir = join(b, 'work', 'p', 'log', 'archive');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '2026-01-01-0000-stub-abcd1234-1.md'), '---\nsession: abcd1234-rest\nclosed: 2026-01-01T00:30:00.000Z\n---\n');
  writeFileSync(join(dir, '2026-01-01-0001-stub-12345678-1.md'), '---\nsession: prefix-12345678\nclosed: 2026-01-01T00:30:00.000Z\n---\n');
  const index = indexStubs(b);
  assert.equal(index.get('abcd1234-rest')?.closedMs, Date.parse('2026-01-01T00:30:00.000Z'));
  assert.equal(index.get('prefix-12345678')?.closedMs, Date.parse('2026-01-01T00:30:00.000Z'));
});

test('ledger: markSeen/readSeen roundtrip, last write wins, self-ignored cache, garbage skipped, pruned, unwritable bank does not throw', () => {
  const b = tmp();
  assert.equal(readSeen(b).size, 0);
  markSeen([['s1', 100], ['s2', 200]], b);
  assert.deepEqual([...readSeen(b)], [['s1', 100], ['s2', 200]]);
  markSeen([['s1', 300]], b);
  assert.deepEqual([...readSeen(b)], [['s2', 200], ['s1', 300]]);
  assert.equal(readFileSync(join(b, '.cache', '.gitignore'), 'utf8'), '*\n');
  writeFileSync(join(b, '.cache', 'sweep-seen'), 'garbage line\ns3 5.5\n');
  assert.deepEqual([...readSeen(b)], [['s3', 5.5]]);
  markSeen(Array.from({ length: SEEN_MAX + 100 }, (_, i) => [`n${i}`, i]), b);
  const lines = readFileSync(join(b, '.cache', 'sweep-seen'), 'utf8').trim().split('\n');
  assert.equal(lines.length, SEEN_MAX);
  assert.equal(lines.at(-1), `n${SEEN_MAX + 99} ${SEEN_MAX + 99}`);
  const file = join(tmp(), 'f'); writeFileSync(file, '');
  assert.doesNotThrow(() => markSeen([['x', 1]], join(file, 'bank')));
});

/** @param {Array<{ session_id: string, mtimeMs: number, lastRecordTs: number }>} items */
const fakeSource = items => ({ SWEEP_EVENT: 'fake sweep', idOf: (/** @type {string} */ s) => s.slice(0, 8), since: /** @type {number | null} */ (null), list(/** @type {number} */ since) { this.since = since; return items.map(i => ({ transcript_path: `/t/${i.session_id}.jsonl`, cwd: '/w', ...i })); } });
/** @param {boolean | Error} [result] */
const mkWriter = (result = true) => { const calls = /** @type {Array<Record<string, unknown>>} */ ([]); const w = (/** @type {string} */ input) => { calls.push(JSON.parse(input)); if (result instanceof Error) throw result; return result; }; w.calls = calls; return w; };
const NOW2 = Date.UTC(2026, 0, 10), IDLE = NOW2 - 3 * H;

test('sweep: replays an idle unrecorded session through the writer as the sweep event; window is 7 days', () => {
  const b = tmp(), src = fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1000 }]), w = mkWriter();
  assert.deepEqual(sweep({ bank: b, now: NOW2, writer: w, sources: [src] }), { scanned: 1, wrote: 1, skipped: 0 });
  assert.deepEqual(w.calls, [{ session_id: 'aaaa1111-x', transcript_path: '/t/aaaa1111-x.jsonl', cwd: '/w', hook_event_name: 'fake sweep' }]);
  assert.equal(src.since, NOW2 - 7 * 864e5);
  assert.equal(existsSync(join(b, '.cache', 'sweep', 'bg.lock')), false, 'lock released');
});

test('sweep: live session and already-closed record are left alone', () => {
  const b = tmp(), w = mkWriter();
  stubFile(b, 'p', 'bbbb2222', new Date(IDLE - 1000).toISOString());
  const src = fakeSource([
    { session_id: 'live0000-x', mtimeMs: NOW2 - 5 * 60e3, lastRecordTs: NOW2 - 6 * 60e3 },
    { session_id: 'bbbb2222-x', mtimeMs: NOW2 - 30 * 60e3 - 2 * H, lastRecordTs: IDLE - 1000 },
  ]);
  assert.deepEqual(sweep({ bank: b, now: NOW2, writer: w, sources: [src] }), { scanned: 0, wrote: 0, skipped: 0 });
  assert.equal(w.calls.length, 0);
});

test('sweep: reopened session (record closed before the last transcript record) is rewritten', () => {
  const b = tmp(), w = mkWriter();
  stubFile(b, 'p', 'bbbb2222', new Date(IDLE - H).toISOString());
  const r = sweep({ bank: b, now: NOW2, writer: w, sources: [fakeSource([{ session_id: 'bbbb2222-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1000 }])] });
  assert.equal(r.wrote, 1);
});

test('sweep: a session that yields no record (writer false or throws) is ledgered by mtime and not re-read until the transcript moves', () => {
  const b = tmp(), items = [{ session_id: 'nouser11-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }, { session_id: 'boom2222-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }];
  const w = (/** @type {string} */ input) => { if (JSON.parse(input).session_id.startsWith('boom')) throw new Error('x'); return false; };
  assert.deepEqual(sweep({ bank: b, now: NOW2, writer: w, sources: [fakeSource(items)] }), { scanned: 2, wrote: 0, skipped: 2 });
  assert.deepEqual([...readSeen(b)].map(e => e[0]).sort(), ['boom2222-x', 'nouser11-x']);
  const w2 = mkWriter();
  assert.equal(sweep({ bank: b, now: NOW2, writer: w2, sources: [fakeSource(items)] }).scanned, 0);
  items[0].mtimeMs = IDLE + 1;
  assert.equal(sweep({ bank: b, now: NOW2, writer: w2, sources: [fakeSource(items)] }).scanned, 1);
});

test('sweep: at most SWEEP_CAP sessions per run, oldest first', () => {
  const b = tmp(), w = mkWriter(), items = Array.from({ length: 25 }, (_, i) => ({ session_id: `s${String(i).padStart(7, '0')}`, mtimeMs: IDLE - i * 1000, lastRecordTs: IDLE - i * 1000 - 1 }));
  assert.equal(sweep({ bank: b, now: NOW2, writer: w, sources: [fakeSource(items)] }).scanned, 20);
  assert.deepEqual(w.calls.map(c => c.session_id), items.slice(5).reverse().map(i => i.session_id));
});

test('sweep: lock - a fresh lock returns zeros without writing; a stale lock is replaced; no bank dir returns zeros', () => {
  const b = tmp(), w = mkWriter(), lock = join(b, '.cache', 'sweep', 'bg.lock'), src = () => fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }]);
  mkdirSync(lock, { recursive: true });
  assert.deepEqual(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }), { scanned: 0, wrote: 0, skipped: 0 });
  assert.equal(existsSync(lock), true, 'held lock untouched');
  const old = (Date.now() - 20 * 60e3) / 1000; utimesSync(lock, old, old);
  assert.equal(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }).wrote, 1);
  assert.equal(existsSync(lock), false);
  assert.deepEqual(sweep({ bank: join(b, 'nope'), now: NOW2, writer: w, sources: [src()] }), { scanned: 0, wrote: 0, skipped: 0 });
});

test('eligible: BANK_SESSION_IDLE_MS sets the idle gate', () => {
  assert.equal(eligible(NOW - 3 * H, T, null, NOW), true);
  withEnv('BANK_SESSION_IDLE_MS', String(4 * H), () => assert.equal(eligible(NOW - 3 * H, T, null, NOW), false));
  withEnv('BANK_SESSION_IDLE_MS', String(H / 2), () => assert.equal(eligible(NOW - 40 * 60e3, T, null, NOW), true));
});

test('sweep: BANK_SWEEP_LOCK_STALE_MS sets the stale decision', () => {
  const b = tmp(), w = mkWriter(), lock = join(b, '.cache', 'sweep', 'bg.lock'), src = () => fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }]);
  mkdirSync(lock, { recursive: true });
  const old = (Date.now() - 120e3) / 1000; utimesSync(lock, old, old);
  assert.deepEqual(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }), { scanned: 0, wrote: 0, skipped: 0 });
  assert.equal(existsSync(lock), true, 'default stale limit keeps the lock');
  withEnv('BANK_SWEEP_LOCK_STALE_MS', '60000', () => assert.equal(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }).wrote, 1));
  assert.equal(existsSync(lock), false);
});

test('sweep: BANK_SWEEP_DAYS and BANK_SWEEP_CAP reach the call site', () => {
  const src = fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1000 }]);
  withEnv('BANK_SWEEP_DAYS', '3', () => sweep({ bank: tmp(), now: NOW2, writer: mkWriter(), sources: [src] }));
  assert.equal(src.since, NOW2 - 3 * DAY_MS);
  const items = Array.from({ length: 25 }, (_, i) => ({ session_id: `s${String(i).padStart(7, '0')}`, mtimeMs: IDLE - i * 1000, lastRecordTs: IDLE - i * 1000 - 1 }));
  withEnv('BANK_SWEEP_CAP', '3', () => assert.equal(sweep({ bank: tmp(), now: NOW2, writer: mkWriter(), sources: [fakeSource(items)] }).scanned, 3));
});

import { spawnSync } from 'node:child_process';
import { readdirSync, renameSync, utimesSync as utimes } from 'node:fs';
import { SCRIPT, mkrepo } from '../../testkit.mjs';

const cliEnv = () => {
  const home = tmp(), bank = tmp(), repo = mkrepo('psw'), dir = join(home, '.claude', 'projects', 'p'), tr = join(dir, 'sess1234-aaaa.jsonl');
  mkdirSync(dir, { recursive: true });
  /** @param {string} type @param {string} ts @param {string} text */
  const rec = (type, ts, text) => JSON.stringify({ type, sessionId: 'sess1234-aaaa', cwd: repo, gitBranch: 'smoke', timestamp: ts, message: { content: text } }) + '\n';
  writeFileSync(tr, rec('user', '2026-01-01T00:00:00Z', 'first') + rec('assistant', '2026-01-01T00:05:00Z', 'ok') + rec('user', '2026-01-01T00:10:00Z', 'second'));
  const old = (Date.now() - 3 * H) / 1000; utimes(tr, old, old);
  /** @param {...string} a */
  const sweepRun = (...a) => sweepEnv({}, ...a);
  /** @param {Record<string, string>} extra @param {...string} a */
  const sweepEnv = (extra, ...a) => { const env = /** @type {NodeJS.ProcessEnv} */ ({ ...process.env, HOME: home, MEMORY_BANK: bank, ...extra }); if (!extra.CLAUDE_CONFIG_DIR) delete env.CLAUDE_CONFIG_DIR; return spawnSync('node', [SCRIPT, 'log-sweep', ...a], { env, cwd: tmp(), encoding: 'utf8' }); };
  const stubs = () => { const d = join(bank, 'work', 'psw', 'log'); return existsSync(d) ? readdirSync(d).filter(f => f.includes('-stub-')) : []; };
  return { home, bank, repo, tr, sweepRun, sweepEnv, stubs, text: () => readFileSync(join(bank, 'work', 'psw', 'log', stubs()[0]), 'utf8') };
};

test('log-sweep CLI: exit 0, empty stdout, stub closed at the last record; second run writes nothing', () => {
  const e = cliEnv(), r = e.sweepRun();
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, '');
  assert.equal(e.stubs().length, 1);
  assert.match(e.text(), /^closed: 2026-01-01T00:10:00.000Z$/m);
  const before = statSync(join(e.bank, 'work', 'psw', 'log', e.stubs()[0])).mtimeMs;
  const r2 = e.sweepRun();
  assert.equal(r2.status, 0); assert.equal(r2.stdout, '');
  assert.equal(statSync(join(e.bank, 'work', 'psw', 'log', e.stubs()[0])).mtimeMs, before, 'second run leaves the stub alone');
});

test('log-sweep CLI: held lock exits 0 without writing; no bank exits 0', () => {
  const e = cliEnv();
  mkdirSync(join(e.bank, '.cache', 'sweep', 'bg.lock'), { recursive: true });
  const r = e.sweepRun();
  assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(e.stubs().length, 0);
  const nb = spawnSync('node', [SCRIPT, 'log-sweep'], { env: { ...process.env, HOME: e.home, MEMORY_BANK: join(e.bank, 'missing') }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(nb.status, 0); assert.equal(nb.stdout, '');
});

test('log-sweep CLI: --bg returns at once with empty stdout and the stub appears', async () => {
  const e = cliEnv(), r = e.sweepRun('--bg');
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
  for (let i = 0; i < 100 && !e.stubs().length; i++) await new Promise(f => setTimeout(f, 50));
  assert.equal(e.stubs().length, 1);
});

test('log-sweep CLI: CLAUDE_CONFIG_DIR set -> reads <dir>/projects, never ~/.claude/projects', () => {
  const e = cliEnv(), cfgDir = tmp();
  assert.equal(e.sweepEnv({ CLAUDE_CONFIG_DIR: cfgDir }).status, 0);
  assert.equal(e.stubs().length, 0, 'a transcript under ~/.claude is ignored when CLAUDE_CONFIG_DIR points elsewhere');
  renameSync(join(e.home, '.claude', 'projects'), join(cfgDir, 'projects'));
  assert.equal(e.sweepEnv({ CLAUDE_CONFIG_DIR: cfgDir }).status, 0);
  assert.equal(e.stubs().length, 1, 'the transcript under CLAUDE_CONFIG_DIR is swept');
  assert.match(e.text(), new RegExp(cfgDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('log-sweep CLI session-end gate: live pid idle >2h skipped; dead pid idle 10s swept at once; no-pid falls back to 2h', () => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const home = tmp(), bank = tmp(), repo = mkrepo('psg'), pdir = join(home, '.claude', 'projects', 'p'), sdir = join(home, '.claude', 'sessions');
  mkdirSync(pdir, { recursive: true });
  mkdirSync(sdir, { recursive: true });
  /** @param {string} sid @param {string} ts */
  const rec = (sid, ts) => JSON.stringify({ type: 'user', sessionId: sid, cwd: repo, gitBranch: 'main', timestamp: ts, message: { content: 'hi' } }) + '\n';
  /** @param {string} sid @param {number} ageSec */
  const addTr = (sid, ageSec) => {
    const f = join(pdir, `${sid}.jsonl`), t = (Date.now() / 1000) - ageSec;
    writeFileSync(f, rec(sid, '2026-01-01T00:00:00Z') + rec(sid, '2026-01-01T00:10:00Z'));
    utimes(f, t, t);
  };
  addTr('live1111-aaaa', 3 * 3600);
  writeFileSync(join(sdir, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'live1111-aaaa', cwd: repo }));
  addTr('dead2222-bbbb', 10);
  writeFileSync(join(sdir, `${dead}.json`), JSON.stringify({ pid: dead, sessionId: 'dead2222-bbbb', cwd: repo }));
  addTr('nopd3333-cccc', 90 * 60);
  addTr('nopd4444-dddd', 3 * 3600);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: home, MEMORY_BANK: bank };
  delete env.CLAUDE_CONFIG_DIR;
  const r = spawnSync(process.execPath, [SCRIPT, 'log-sweep'], { env, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const stubs = readdirSync(join(bank, 'work', 'psg', 'log')).filter(f => f.includes('-stub-')).sort();
  assert.equal(stubs.some(f => f.includes('dead2222')), true, 'dead pid swept at once');
  assert.equal(stubs.some(f => f.includes('nopd4444')), true, 'no-pid >=2h swept');
  assert.equal(stubs.some(f => f.includes('live1111')), false, 'live pid idle >2h skipped');
  assert.equal(stubs.some(f => f.includes('nopd3333')), false, 'no-pid <2h skipped');
});

test('sweep: opencode pid file gates opencode sessions (live idle >2h skipped; dead idle 10s swept at once)', () => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const b = tmp(), ocDir = join(b, '.cache', 'opencode-sessions'), w = mkWriter();
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(join(ocDir, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'ses_live_idle', cwd: '/w' }));
  writeFileSync(join(ocDir, `${dead}.json`), JSON.stringify({ pid: dead, sessionId: 'ses_dead_new', cwd: '/w' }));
  const src = fakeSource([
    { session_id: 'ses_live_idle', mtimeMs: NOW2 - 5 * H, lastRecordTs: NOW2 - 5 * H },
    { session_id: 'ses_dead_new', mtimeMs: NOW2 - 10e3, lastRecordTs: NOW2 - 10e3 },
  ]);
  const r = sweep({ bank: b, now: NOW2, writer: w, sources: [src] });
  assert.deepEqual(r, { scanned: 1, wrote: 1, skipped: 0 });
  assert.deepEqual(w.calls.map(c => c.session_id), ['ses_dead_new']);
});

test('log-sweep CLI: sweeps idle/dead agy sessions from BANK_AGY_DIR and skips live agy pids and child conversations', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { pathToFileURL } = await import('node:url');
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const home = tmp(), bank = tmp(), repo = mkrepo('agy-swp'), agyDir = tmp('agy-dir-'), agyPidDir = join(bank, '.cache', 'agy-sessions');
  mkdirSync(join(agyDir, 'brain'), { recursive: true });
  mkdirSync(agyPidDir, { recursive: true });
  const db = new DatabaseSync(join(agyDir, 'conversation_summaries.db'));
  db.exec('create table conversation_summaries (conversation_id text primary key, workspace_uris text, parent_conversation_id text)');
  const ins = db.prepare('insert into conversation_summaries values (?,?,?)');
  ins.run('agylive1-0000', JSON.stringify([pathToFileURL(repo).href]), '');
  ins.run('agydead2-0000', JSON.stringify([pathToFileURL(repo).href]), '');
  ins.run('agychld3-0000', JSON.stringify([pathToFileURL(repo).href]), 'agylive1-0000');
  db.close();
  const p1 = JSON.parse(readFileSync(new URL('../../../adapters/agy/fixtures/transcript-p1-records.json', import.meta.url), 'utf8'));
  /** @param {string} id @param {unknown[]} rows @param {number} ageSec */
  const putTr = (id, rows, ageSec) => {
    const d = join(agyDir, 'brain', id, '.system_generated', 'logs');
    mkdirSync(d, { recursive: true });
    const f = join(d, 'transcript.jsonl');
    writeFileSync(f, rows.map(x => JSON.stringify(x)).join('\n') + '\n');
    const t = Date.now() / 1000 - ageSec;
    utimes(f, t, t);
  };
  putTr('agylive1-0000', p1, 3 * 3600);
  putTr('agydead2-0000', p1, 10);
  putTr('agychld3-0000', p1.slice(1), 3 * 3600);
  writeFileSync(join(agyPidDir, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 'agylive1-0000', cwd: repo }));
  writeFileSync(join(agyPidDir, `${dead}.json`), JSON.stringify({ pid: dead, sessionId: 'agydead2-0000', cwd: repo }));
  const r = spawnSync(process.execPath, [SCRIPT, 'log-sweep'], {
    env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: join(home, '.claude'), BANK_OPENCODE_DB: join(home, 'none.db'), MEMORY_BANK: bank, BANK_AGY_DIR: agyDir },
    cwd: tmp(),
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const logDir = join(bank, 'work', 'agy-swp', 'log');
  const stubs = readdirSync(logDir).filter(f => f.includes('-stub-'));
  assert.equal(stubs.some(f => f.includes('agydead2')), true, 'dead agy pid swept at once');
  assert.equal(stubs.some(f => f.includes('agylive1')), false, 'live agy pid idle >2h skipped');
  assert.equal(stubs.some(f => f.includes('agychld3')), false, 'child conversation skipped');
  const agyStub = stubs.find(f => f.includes('agydead2'));
  assert.ok(agyStub);
  const stubBody = readFileSync(join(logDir, agyStub), 'utf8');
  assert.match(stubBody, /^closed: 2026-11-27T08:03:33\.000Z$/m);
});

test('log-sweep CLI: BANK_BG=1 exits 0 without touching sweep-seen or writing stubs; without BANK_BG sweeps normally', () => {
  const e = cliEnv();
  const rBg = e.sweepEnv({ BANK_BG: '1' });
  assert.equal(rBg.status, 0, rBg.stderr);
  assert.equal(rBg.stdout, '');
  assert.equal(e.stubs().length, 0);
  assert.equal(existsSync(join(e.bank, '.cache', 'sweep-seen')), false);
  const rBgFlag = e.sweepEnv({ BANK_BG: '1' }, '--bg');
  assert.equal(rBgFlag.status, 0, rBgFlag.stderr);
  assert.equal(rBgFlag.stdout, '');
  assert.equal(e.stubs().length, 0);
  const rFg = e.sweepEnv({ BANK_BG: '' });
  assert.equal(rFg.status, 0, rFg.stderr);
  assert.equal(e.stubs().length, 1);
});
