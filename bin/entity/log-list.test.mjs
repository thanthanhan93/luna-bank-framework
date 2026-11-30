import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, utimesSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmp, mkput, mkrepo } from '../testkit.mjs';
import { logState, sessionEnded, readSessionPids, pidAlive } from './log-list.mjs';
import { stubName } from './stub.mjs';

const MIN = 60 * 1000, H = 60 * MIN;
/** @template T @param {string} name @param {string} value @param {() => T} fn @returns {T} */
const withEnv = (name, value, fn) => {
  const prev = process.env[name];
  process.env[name] = value;
  try { return fn(); } finally { if (prev === undefined) delete process.env[name]; else process.env[name] = prev; }
};

test('sessionEnded: closed wins; live pid holds even idle >2h; dead pid ends at once; no-pid falls back to 2h', () => {
  const pids = { bySession: new Map([['live-s', 'live'], ['dead-s', 'dead']]) };
  assert.equal(sessionEnded({ session: 'live-s', isClosed: true, ageMs: 0, pids }), true, 'closed marker wins');
  assert.equal(sessionEnded({ session: 'live-s', isClosed: false, ageMs: 5 * H, pids }), false, 'live pid idle >2h stays open');
  assert.equal(sessionEnded({ session: 'dead-s', isClosed: false, ageMs: 1000, pids }), true, 'dead pid ends at once');
  assert.equal(sessionEnded({ session: 'nopid-s', isClosed: false, ageMs: 90 * MIN, pids }), false, 'no-pid <2h stays open');
  assert.equal(sessionEnded({ session: 'nopid-s', isClosed: false, ageMs: 2 * H, pids }), true, 'no-pid >=2h ends');
  assert.equal(sessionEnded({ session: '', isClosed: false, ageMs: 5 * H, pids }), true, 'sessionless log idle >=2h ends even with other live pids');
  assert.equal(sessionEnded({ session: '', isClosed: false, ageMs: 30 * MIN, pids }), false, 'sessionless log <2h stays open');
});

test('readSessionPids: combines Claude and opencode pid dirs, ignores non-json/corrupt, live beats dead for resumed session', () => {
  const claudeDir = tmp(), bank = tmp(), repo = mkrepo('myproj');
  const ocDir = join(bank, '.cache', 'opencode-sessions');
  mkdirSync(ocDir, { recursive: true });
  writeFileSync(join(claudeDir, '101.json'), JSON.stringify({ pid: 101, sessionId: 'c-resumed', cwd: repo }));
  writeFileSync(join(claudeDir, '102.json'), JSON.stringify({ pid: 102, sessionId: 'c-resumed', cwd: repo }));
  writeFileSync(join(claudeDir, '103.json'), JSON.stringify({ pid: 103, sessionId: 'c-dead', cwd: repo }));
  writeFileSync(join(claudeDir, '101.key'), 'not json key file');
  writeFileSync(join(claudeDir, 'bad.json'), '{broken');
  writeFileSync(join(ocDir, '201.json'), JSON.stringify({ pid: 201, sessionId: 'ses_live', cwd: repo }));
  writeFileSync(join(ocDir, '202.json'), JSON.stringify({ pid: 202, sessionId: 'ses_dead', cwd: repo }));
  const aliveSet = new Set([102, 201]);
  const pids = readSessionPids({ bank, claudeDir, alive: p => aliveSet.has(p) });
  assert.equal(pids.bySession.get('c-resumed'), 'live', 'live pid wins over dead pid for same sessionId');
  assert.equal(pids.bySession.get('c-dead'), 'dead');
  assert.equal(pids.bySession.get('ses_live'), 'live');
  assert.equal(pids.bySession.get('ses_dead'), 'dead');
});

test('readSessionPids: prunes dead opencode pid files, keeps live opencode and dead Claude pid files', () => {
  const claudeDir = tmp(), bank = tmp(), repo = mkrepo('myproj');
  const ocDir = join(bank, '.cache', 'opencode-sessions');
  mkdirSync(ocDir, { recursive: true });
  const claudeDead = join(claudeDir, '103.json');
  const ocLive = join(ocDir, '201.json');
  const ocDead = join(ocDir, '202.json');
  writeFileSync(claudeDead, JSON.stringify({ pid: 103, sessionId: 'c-dead', cwd: repo }));
  writeFileSync(ocLive, JSON.stringify({ pid: 201, sessionId: 'ses_live', cwd: repo }));
  writeFileSync(ocDead, JSON.stringify({ pid: 202, sessionId: 'ses_dead', cwd: repo }));
  const aliveSet = new Set([201]);
  const pids = readSessionPids({ bank, claudeDir, alive: p => aliveSet.has(p) });
  assert.equal(pids.bySession.get('ses_dead'), 'dead');
  assert.equal(existsSync(ocDead), false, 'dead opencode pid file pruned');
  assert.equal(existsSync(ocLive), true, 'live opencode pid file kept');
  assert.equal(existsSync(claudeDead), true, 'dead Claude pid file untouched');
});

test('readSessionPids + sessionEnded: agy-sessions pid files gate agy sessions and prune dead pids', () => {
  const claudeDir = tmp(), bank = tmp(), repo = mkrepo('agyproj');
  const agyDir = join(bank, '.cache', 'agy-sessions');
  mkdirSync(agyDir, { recursive: true });
  const agyLive = join(agyDir, '301.json');
  const agyDead = join(agyDir, '302.json');
  writeFileSync(agyLive, JSON.stringify({ pid: 301, sessionId: '51fc8b84-live', cwd: repo }));
  writeFileSync(agyDead, JSON.stringify({ pid: 302, sessionId: '51fc8b84-dead', cwd: repo }));
  const pids = readSessionPids({ bank, claudeDir, alive: p => p === 301 });
  assert.equal(pids.bySession.get('51fc8b84-live'), 'live');
  assert.equal(pids.bySession.get('51fc8b84-dead'), 'dead');
  assert.equal(existsSync(agyDead), false, 'dead agy pid file pruned');
  assert.equal(existsSync(agyLive), true, 'live agy pid file kept');
  assert.equal(sessionEnded({ session: '51fc8b84-live', isClosed: false, ageMs: 5 * H, pids }), false);
  assert.equal(sessionEnded({ session: '51fc8b84-dead', isClosed: false, ageMs: 1000, pids }), true);
});

test('pidAlive: current process is alive, exited child process is dead (ESRCH)', () => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  assert.equal(pidAlive(process.pid), true);
  assert.equal(pidAlive(dead), false);
  assert.equal(pidAlive(0), false);
  assert.equal(pidAlive(-1), false);
});

test('logState: closed within tolerance ends at once; edited >5s after closed is not closed; BANK_SESSION_IDLE_MS sets no-pid idle fallback', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-test-')), now = Date.now();
  const f = '2026-01-01-1000-test.md', fullPath = join(dir, f);
  writeFileSync(fullPath, '---\nsession: s1\n---\nFacts:\n- x\n');
  const mtime = new Date(now - 10 * MIN);
  utimesSync(fullPath, mtime, mtime);
  const closedOk = { fm: { session: 's1', closed: new Date(now - 10 * MIN - 2000).toISOString() }, raw: 'session: s1\n' };
  const closedLate = { fm: { session: 's1', closed: new Date(now - 10 * MIN - 10000).toISOString() }, raw: 'session: s1\n' };
  const open = { fm: { session: 's1' }, raw: 'session: s1\n' };
  const sOk = logState(fullPath, f, closedOk, now);
  const sLate = logState(fullPath, f, closedLate, now);
  const sOpen = logState(fullPath, f, open, now);
  assert.ok(sOk && sLate && sOpen);
  assert.equal(sOk.ended, true);
  assert.equal(sLate.isClosed, false);
  assert.equal(sLate.ended, false);
  assert.equal(sOpen.ended, false);
  assert.equal(withEnv('BANK_SESSION_IDLE_MS', String(5 * MIN), () => {
    const s = logState(fullPath, f, open, now);
    assert.ok(s);
    return s.ended;
  }), true);
});

test('logs(): stubs counts only non-noise uncurated stubs', () => {
  const b = tmp(), put = mkput(0);
  /** @param {string} n */
  const L = n => `work/p/log/2026-10-20-09${n}-stub-abcd12${n}.md`;
  put(b, L('00'), '# Log stub (SessionEnd): session wrote a log; transcript for signals only\n\nsession: a\n');
  put(b, L('01'), '# Log stub (SessionEnd): session left no log\n\nsession: b\nuser turns: 3\ntool uses: 2\n');
  put(b, L('02'), '# Log stub (SessionEnd): session left no log\n\nsession: c\nsignals:\n- tool errors: 1\n');
  put(b, L('03').replace('/log/', '/log/archive/'), '# Log stub (SessionEnd): session left no log\n\nsession: d\nuser turns: 3\ntool uses: 2\n');
  const mod = fileURLToPath(new URL('./log-list.mjs', import.meta.url));
  const r = spawnSync('node', ['--input-type=module', '-e', `import { logs } from ${JSON.stringify(mod)}; console.log(JSON.stringify(logs('p')))`], { env: { ...process.env, MEMORY_BANK: b }, encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).stubs, 2);
});

/** @param {string} bank @param {string} proj */
const settledIn = (bank, proj) => Number(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(settledLogDates(${JSON.stringify(proj)}).length)`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates length: counts settled uncurated logs; ignores a fresh log, a stub and a curated log', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = (x = '') => `---\nsession: s\n${x}---\nDone:\nx\n`;
  for (let i = 1; i <= 5; i++) put(bank, `work/p/log/2026-01-0${i}-1000-l${i}.md`, body());
  put(bank, 'work/p/log/2026-01-06-1000-fresh.md', body(), 600);
  put(bank, `work/p/log/${stubName(new Date(), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  put(bank, 'work/p/log/archive/2026-01-07-1000-done.md', body(''));
  assert.equal(settledIn(bank, 'p'), 5);
  assert.equal(settledIn(bank, 'none'), 0);
});

/** @param {string} bank @param {string} proj @param {string[]} held */
const heldIn = (bank, proj, held) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(JSON.stringify(settledLogDates(${JSON.stringify(proj)}, Date.now(), new Set(${JSON.stringify(held)}))))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates: files named in `held` are dropped', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = `---\nsession: s\n---\nDone:\nx\n`;
  put(bank, 'work/p/log/2026-02-01-1000-a.md', body);
  put(bank, 'work/p/log/2026-02-09-1000-b.md', body);
  put(bank, 'work/p/log/2026-03-05-1000-c.md', body);
  assert.deepEqual(heldIn(bank, 'p', ['2026-02-01-1000-a.md', 'nope.md']), ['2026-02-09', '2026-03-05']);
  assert.deepEqual(heldIn(bank, 'p', []), ['2026-02-01', '2026-02-09', '2026-03-05']);
});

/** @param {string} bank @param {string} proj */
const datesIn = (bank, proj) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `import { settledLogDates } from ${JSON.stringify(new URL('./log-list.mjs', import.meta.url).href)}; console.log(JSON.stringify(settledLogDates(${JSON.stringify(proj)})))`], { cwd: tmp(), env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' }).stdout);

test('settledLogDates: dates of settled uncurated logs, oldest first; none for a stub-only project or a project without log/', () => {
  const bank = tmp(), put = mkput(2 * 3600), body = (x = '') => `---\nsession: s\n${x}---\nDone:\nx\n`;
  put(bank, 'work/p/log/2026-03-05-1000-c.md', body());
  put(bank, 'work/p/log/2026-02-01-1000-a.md', body());
  put(bank, 'work/p/log/2026-02-09-1000-b.md', body());
  put(bank, 'work/p/log/archive/2026-01-01-1000-old-curated.md', body(''));
  put(bank, 'work/p/log/2026-01-02-1000-fresh.md', body(), 600);
  put(bank, `work/p/log/${stubName(new Date(2026, 0, 3), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  put(bank, `work/stubby/log/${stubName(new Date(2026, 0, 3), 'abcdef12')}`, '# Log stub\n\nsession: abcdef12\nuser turns: 3\ntool uses: 2\n');
  mkdirSync(join(bank, 'work/nolog'), { recursive: true });
  assert.deepEqual(datesIn(bank, 'p'), ['2026-02-01', '2026-02-09', '2026-03-05']);
  assert.deepEqual(datesIn(bank, 'stubby'), []);
  assert.deepEqual(datesIn(bank, 'nolog'), []);
});
