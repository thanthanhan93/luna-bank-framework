import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as logList from '../entity/log-list.mjs';
import * as log from '../entity/log.mjs';
import { mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../testkit.mjs';
import { DAY_MS } from '../infra/config.mjs';
import { eligible, SWEEP_DAYS, SWEEP_CAP, SEEN_MAX, LOCK_STALE_MS, indexStubs, readSeen, markSeen, sweep } from './log-sweep.mjs';

const H = 3600e3, NOW = Date.UTC(2026, 0, 2), T = Date.UTC(2026, 0, 1, 0, 10); // T = last record timestamp
const withEnv = (name, value, fn) => { const old = process.env[name]; process.env[name] = value; try { return fn(); } finally { if (old === undefined) delete process.env[name]; else process.env[name] = old; } };

test('log-list exports the sweep thresholds, log exports closedMs', () => {
  assert.equal(logList.TRANSCRIPT_FRESH, 2 * 60 * 60 * 1000);
  assert.equal(logList.CLOSED_TOLERANCE, 5000);
  assert.equal(log.closedMs('---\nclosed: 2026-01-01T00:10:00.000Z\n---\n'), T);
});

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

// ---- ledger, lock, sweep() ----
const stubFile = (bank, proj, id, closed) => {
  const f = join(bank, 'work', proj, 'log', `2026-01-01-0000-stub-${id}.md`);
  mkdirSync(join(f, '..'), { recursive: true });
  writeFileSync(f, `---\nsession: ${id}\n${closed ? `closed: ${closed}\n` : ''}---\nbody\n`);
  return f;
};

test('sweep constants: 7 days, cap 20', () => { assert.equal(SWEEP_DAYS, 7); assert.equal(SWEEP_CAP, 20); assert.equal(SEEN_MAX, 2000); });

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

// fake source: `items` are { session_id, mtimeMs, lastRecordTs }; records the `since` it was asked for
const fakeSource = items => ({ SWEEP_EVENT: 'fake sweep', idOf: s => s.slice(0, 8), since: null, list(since) { this.since = since; return items.map(i => ({ transcript_path: `/t/${i.session_id}.jsonl`, cwd: '/w', ...i })); } });
const mkWriter = (result = true) => { const calls = []; const w = input => { calls.push(JSON.parse(input)); if (result instanceof Error) throw result; return result; }; w.calls = calls; return w; };
const NOW2 = Date.UTC(2026, 0, 10), IDLE = NOW2 - 3 * H;

test('sweep: replays an idle unrecorded session through the writer as the sweep event; window is 7 days', () => {
  const b = tmp(), src = fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1000 }]), w = mkWriter();
  assert.deepEqual(sweep({ bank: b, now: NOW2, writer: w, sources: [src] }), { scanned: 1, wrote: 1, skipped: 0 });
  assert.deepEqual(w.calls, [{ session_id: 'aaaa1111-x', transcript_path: '/t/aaaa1111-x.jsonl', cwd: '/w', hook_event_name: 'fake sweep' }]);
  assert.equal(src.since, NOW2 - 7 * 864e5);
  assert.equal(existsSync(join(b, '.cache', 'sweep.lock')), false, 'lock released');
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
  const w = input => { if (JSON.parse(input).session_id.startsWith('boom')) throw new Error('x'); return false; };
  assert.deepEqual(sweep({ bank: b, now: NOW2, writer: w, sources: [fakeSource(items)] }), { scanned: 2, wrote: 0, skipped: 2 });
  assert.deepEqual([...readSeen(b)].map(e => e[0]).sort(), ['boom2222-x', 'nouser11-x']);
  const w2 = mkWriter();
  assert.equal(sweep({ bank: b, now: NOW2, writer: w2, sources: [fakeSource(items)] }).scanned, 0);
  items[0].mtimeMs = IDLE + 1; // transcript moved
  assert.equal(sweep({ bank: b, now: NOW2, writer: w2, sources: [fakeSource(items)] }).scanned, 1);
});

test('sweep: at most SWEEP_CAP sessions per run, oldest first', () => {
  const b = tmp(), w = mkWriter(), items = Array.from({ length: 25 }, (_, i) => ({ session_id: `s${String(i).padStart(7, '0')}`, mtimeMs: IDLE - i * 1000, lastRecordTs: IDLE - i * 1000 - 1 }));
  assert.equal(sweep({ bank: b, now: NOW2, writer: w, sources: [fakeSource(items)] }).scanned, 20);
  assert.deepEqual(w.calls.map(c => c.session_id), items.slice(5).reverse().map(i => i.session_id));
});

test('sweep: lock - a fresh lock returns zeros without writing; a stale lock is replaced; no bank dir returns zeros', () => {
  const b = tmp(), w = mkWriter(), lock = join(b, '.cache', 'sweep.lock'), src = () => fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }]);
  mkdirSync(join(b, '.cache'), { recursive: true });
  writeFileSync(lock, '1');
  assert.deepEqual(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }), { scanned: 0, wrote: 0, skipped: 0 });
  assert.equal(existsSync(lock), true, 'held lock untouched');
  const old = (Date.now() - 20 * 60e3) / 1000; utimesSync(lock, old, old);
  assert.equal(sweep({ bank: b, now: Date.now(), writer: w, sources: [src()] }).wrote, 1);
  assert.equal(existsSync(lock), false);
  assert.deepEqual(sweep({ bank: join(b, 'nope'), now: NOW2, writer: w, sources: [src()] }), { scanned: 0, wrote: 0, skipped: 0 });
});

test('eligible: BANK_TRANSCRIPT_FRESH_MS sets the idle gate', () => {
  assert.equal(eligible(NOW - 3 * H, T, null, NOW), true);
  withEnv('BANK_TRANSCRIPT_FRESH_MS', String(4 * H), () => assert.equal(eligible(NOW - 3 * H, T, null, NOW), false));
  withEnv('BANK_TRANSCRIPT_FRESH_MS', String(H / 2), () => assert.equal(eligible(NOW - 40 * 60e3, T, null, NOW), true));
});

test('sweep: BANK_SWEEP_LOCK_STALE_MS sets the stale decision', () => {
  const b = tmp(), w = mkWriter(), lock = join(b, '.cache', 'sweep.lock'), src = () => fakeSource([{ session_id: 'aaaa1111-x', mtimeMs: IDLE, lastRecordTs: IDLE - 1 }]);
  mkdirSync(join(b, '.cache'), { recursive: true });
  writeFileSync(lock, '1');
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

test('sweep pins ignore env: SWEEP_DAYS, SWEEP_CAP, LOCK_STALE_MS keep the file default', () => {
  const href = new URL('./log-sweep.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import('${href}').then(m => console.log(JSON.stringify([m.SWEEP_DAYS, m.SWEEP_CAP, m.LOCK_STALE_MS])))`], { env: { ...process.env, BANK_SWEEP_DAYS: '3', BANK_SWEEP_CAP: '3', BANK_SWEEP_LOCK_STALE_MS: '1000' }, encoding: 'utf8' });
  assert.equal(r.stdout, '[7,20,600000]\n', r.stderr);
  assert.equal(LOCK_STALE_MS, 600000);
});

// ---- CLI: bank.mjs log-sweep ----
import { spawnSync } from 'node:child_process';
import { readdirSync, renameSync, utimesSync as utimes } from 'node:fs';
import { SCRIPT, mkrepo } from '../testkit.mjs';

// tmp HOME holding one idle Claude Code transcript (2 user turns, cwd = repo); returns the pieces a CLI run needs.
const cliEnv = () => {
  const home = tmp(), bank = tmp(), repo = mkrepo('psw'), dir = join(home, '.claude', 'projects', 'p'), tr = join(dir, 'sess1234-aaaa.jsonl');
  mkdirSync(dir, { recursive: true });
  const rec = (type, ts, text) => JSON.stringify({ type, sessionId: 'sess1234-aaaa', cwd: repo, gitBranch: 'smoke', timestamp: ts, message: { content: text } }) + '\n';
  writeFileSync(tr, rec('user', '2026-01-01T00:00:00Z', 'first') + rec('assistant', '2026-01-01T00:05:00Z', 'ok') + rec('user', '2026-01-01T00:10:00Z', 'second'));
  const old = (Date.now() - 3 * H) / 1000; utimes(tr, old, old);
  const sweepRun = (...a) => sweepEnv({}, ...a);
  const sweepEnv = (extra, ...a) => { const env = { ...process.env, HOME: home, MEMORY_BANK: bank, ...extra }; if (!extra.CLAUDE_CONFIG_DIR) delete env.CLAUDE_CONFIG_DIR; return spawnSync('node', [SCRIPT, 'log-sweep', ...a], { env, cwd: tmp(), encoding: 'utf8' }); };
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
  mkdirSync(join(e.bank, '.cache'), { recursive: true }); writeFileSync(join(e.bank, '.cache', 'sweep.lock'), '1');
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
