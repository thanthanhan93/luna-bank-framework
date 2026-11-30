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

test('pidAlive, readSessionPids, sessionEnded, logState edge cases', () => {
  assert.equal(pidAlive(1), true);

  const claudeDir = tmp(), bank = tmp(), repo = mkrepo('myproj');
  writeFileSync(join(claudeDir, '100.json'), JSON.stringify({ pid: 100, sessionId: 's-live-first', cwd: repo }));
  writeFileSync(join(claudeDir, '101.json'), JSON.stringify({ pid: 101, sessionId: 's-live-first', cwd: repo }));
  writeFileSync(join(claudeDir, '1.json'), JSON.stringify({ pid: 1, sessionId: 's-pid1', cwd: repo }));
  writeFileSync(join(claudeDir, 'bad0.json'), JSON.stringify({ pid: 0, sessionId: 'bad0' }));
  writeFileSync(join(claudeDir, 'badstr.json'), JSON.stringify({ pid: '1', sessionId: 'badstr' }));
  writeFileSync(join(claudeDir, 'badtype.json'), JSON.stringify({ pid: 102, sessionId: 123 }));
  writeFileSync(join(claudeDir, 'badempty.json'), JSON.stringify({ pid: 103, sessionId: '' }));
  const pids = readSessionPids({ bank, claudeDir, alive: p => p === 100 || p === 1 });
  assert.equal(pids.bySession.get('s-live-first'), 'live');
  assert.equal(pids.bySession.get('s-pid1'), 'live');
  assert.equal(pids.bySession.has('bad0'), false);
  assert.equal(pids.bySession.has('badstr'), false);
  assert.equal(pids.bySession.has('badtype'), false);
  assert.equal(pids.bySession.has('badempty'), false);
  assert.equal(pids.bySession.has(''), false);

  const fakeHome = tmp();
  mkdirSync(join(fakeHome, '.claude', 'sessions'), { recursive: true });
  writeFileSync(join(fakeHome, '.claude', 'sessions', '200.json'), JSON.stringify({ pid: 200, sessionId: 'home-sess' }));
  const homePids = withEnv('HOME', fakeHome, () => withEnv('CLAUDE_CONFIG_DIR', '', () => readSessionPids({ bank, alive: p => p === 200 })));
  assert.equal(homePids.bySession.get('home-sess'), 'live');

  assert.equal(sessionEnded({}), false);
  assert.equal(sessionEnded({ isClosed: false, ageMs: 0, pids: { bySession: new Map([['x', 'dead']]) } }), false);
  assert.equal(withEnv('BANK_SESSION_IDLE_MS', '1', () => sessionEnded({})), false);

  const dir = mkdtempSync(join(tmpdir(), 'logs-edge-')), now = Date.now();
  const f = '2026-01-01-1000-edge.md', fullPath = join(dir, f);
  writeFileSync(fullPath, '---\nsession: s-fm\n---\n');
  const mtime = new Date(now - 10 * MIN);
  utimesSync(fullPath, mtime, mtime);
  const exactClosed = { fm: { session: 's-fm', closed: new Date(mtime.getTime() - 5000).toISOString() }, raw: '' };
  assert.equal(/** @type {NonNullable<ReturnType<typeof logState>>} */ (logState(fullPath, f, exactClosed, now)).isClosed, true);
  const livePids = { bySession: new Map([['s-fm', 'live'], ['s-raw', 'live']]) };
  assert.equal(/** @type {NonNullable<ReturnType<typeof logState>>} */ (logState(fullPath, f, { fm: { session: 's-fm' }, raw: '' }, now + 5 * H, { pids: livePids })).ended, false);
  assert.equal(/** @type {NonNullable<ReturnType<typeof logState>>} */ (logState(fullPath, f, { fm: {}, raw: 'session: s-raw\n' }, now + 5 * H, { pids: livePids })).ended, false);
});

test('recentData and recentLines: sorts projects (current first) and entries, formats closed/archived/open and clipped intent', () => {
  const bank = tmp(), repo = mkrepo('proj-me');
  const now = Date.now(), h1 = 3600 * 1000, d1 = 24 * h1;
  const openDt = new Date(now - 2 * h1), closedSame = new Date(now - h1);
  const prevDayOpen = new Date(now - 2 * d1), closedNext = new Date(now - d1);
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const tag = (/** @type {Date} */ dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}-${pad(dt.getHours())}${pad(dt.getMinutes())}`;
  const put = mkput(0);

  // proj-me (current repo): open log, closed same-day log with long-intent backlog item, archived log without close time, stub with started only
  const longIntent = 'A'.repeat(105);
  put(bank, `work/proj-me/backlog/bk-1.md`, `# bk-1\n\nIntent: ${longIntent}\n`);
  put(bank, `work/proj-me/log/${tag(openDt)}-open-slug.md`, `---\nsession: s1\n---\nuser turns: 1\ntool uses: 0\nDone:\nx\n`, 1800);
  put(bank, `work/proj-me/log/${tag(openDt)}-closed-same.md`, `---\nsession: s2\nclosed: ${closedSame.toISOString()}\n---\nDone:\n- did work (backlog bk-1)\n`, 3600);
  put(bank, `work/proj-me/log/archive/${tag(prevDayOpen)}-arch-noclose.md`, `---\nsession: s3\n---\nDone:\nx\n`, 7200);
  put(bank, `work/proj-me/log/${stubName(openDt, 'st111111')}`, `---\nstarted: ${openDt.toISOString()}\n---\n# Log stub\n\nsession: st111111\nuser turns: 2\ntool uses: 1\n`, 30 * d1 / 1000);

  // alpha & zeta: alpha has cross-day closed log, zeta has old log outside 7-day window
  put(bank, `work/zeta/log/${tag(new Date(now - 30 * d1))}-too-old.md`, `---\nsession: s4\nclosed: ${new Date(now - 30 * d1).toISOString()}\n---\n`, 30 * d1 / 1000);
  put(bank, `work/alpha/log/${tag(prevDayOpen)}-cross-day.md`, `---\nsession: s5\nclosed: ${closedNext.toISOString()}\n---\n`, 3600);

  const mod = new URL('./log-list.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, [
    '--input-type=module', '-e',
    `import { recentData, recentLines } from ${JSON.stringify(mod)}; console.log(JSON.stringify({ data: recentData(7), lines: recentLines(7, ${now}).lines }));`,
  ], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { data, lines } = /** @type {{ data: Array<{ proj: string, entries: Array<{ f: string, stub?: boolean, noise?: boolean, item?: string, run?: string }> }>, lines: string[] }} */ (JSON.parse(r.stdout));

  assert.deepEqual(data.map(d => d.proj), ['proj-me', 'alpha']);
  const meEntries = data[0].entries;
  assert.equal(meEntries.length, 4);
  assert.equal(meEntries[0].stub, true);
  assert.equal(meEntries[1].f.endsWith('-open-slug.md'), true);
  assert.equal(meEntries[1].noise, false);
  assert.equal(meEntries[2].f.endsWith('-closed-same.md'), true);
  assert.equal(meEntries[2].item, 'bk-1');
  assert.equal(meEntries[3].run, 'archived');

  const out = lines.join('\n');
  assert.equal(lines[0], 'proj-me:');
  assert.match(out, /open-slug/);
  assert.match(out, /open 30m/);
  assert.match(out, /closed\s+closed-same/);
  assert.match(out, new RegExp(`intent: ${'A'.repeat(99)}… \\(backlog bk-1\\)`));
  assert.match(out, /curated, no close time\s+arch-noclose/);
  assert.match(out, /alpha:/);
  assert.match(out, /\d{2}-\d{2} \d{2}:\d{2} closed\s+cross-day/);

  // exact boundary t === since is included (>= since, not > since)
  const boundary = spawnSync(process.execPath, [
    '--input-type=module', '-e',
    `Date.now = () => ${now}; const { recentData } = await import(${JSON.stringify(mod)}); console.log(JSON.stringify(recentData(7)));`,
  ], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(boundary.status, 0, boundary.stderr);
  const boundaryData = /** @type {Array<{ proj: string }>} */ (JSON.parse(boundary.stdout));
  assert.equal(boundaryData.some(d => d.proj === 'proj-me'), true);

  // Add a log whose closed === now - 7 * DAY_MS (exact since boundary)
  const exactSince = now - 7 * d1;
  put(bank, `work/proj-me/log/${tag(new Date(exactSince))}-exact-since.md`, `---\nsession: s-edge\nclosed: ${new Date(exactSince).toISOString()}\n---\n`, 3600);
  const boundary2 = spawnSync(process.execPath, [
    '--input-type=module', '-e',
    `Date.now = () => ${now}; const { recentData } = await import(${JSON.stringify(mod)}); console.log(JSON.stringify(recentData(7)));`,
  ], { cwd: repo, env: { ...process.env, MEMORY_BANK: bank }, encoding: 'utf8' });
  assert.equal(boundary2.status, 0, boundary2.stderr);
  const meEdge = /** @type {Array<{ proj: string, entries: Array<{ f: string }> }>} */ (JSON.parse(boundary2.stdout)).find(d => d.proj === 'proj-me');
  assert.equal(/** @type {NonNullable<typeof meEdge>} */ (meEdge).entries.some(e => e.f.endsWith('-exact-since.md')), true);
});
