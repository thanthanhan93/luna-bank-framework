import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, rmSync, readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, put, mkbank, SCRIPT } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';

const bank = mkbank();
process.env.MEMORY_BANK = bank;
process.env.HOME = tmp();
delete process.env.BANK_BG;
for (let i = 0; i < 8; i++) put(bank, `work/demo/log/2026-01-${String(i + 1).padStart(2, '0')}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`);
const { curateBg } = await import('./bg.mjs');
const { gate } = await import('./bg.mjs');
const { curateDir } = await import('../../entity/cache.mjs');
const { lockToken, lockPid, takeLock } = await import('../../infra/lock.mjs');

const cache = curateDir(bank), skipFile = join(cache, 'bg-skip.json'), lockDir = join(cache, 'bg.lock');
const reset = () => { rmSync(cache, { recursive: true, force: true }); delete process.env.BANK_BG; };
const env = { NINEROUTER_KEY: 'k', NINEROUTER_URL: 'http://r' };
const okGate = (ping = async () => true) => (/** @type {Parameters<typeof gate>[0]} */ o) => gate({ ...o, which: () => true, env, ping });
const refuse = (/** @type {string} */ reason) => async () => ({ ok: false, reason });
/** @returns {typeof import('node:child_process').spawn & { calls: { cmd: string, argv: string[], opts: { detached?: boolean, env: Record<string, string | undefined> } }[] }} */
const fakeSpawn = () => {
  /** @type {{ cmd: string, argv: string[], opts: { detached?: boolean, env: Record<string, string | undefined> } }[]} */
  const calls = [];
  const f = /** @type {typeof import('node:child_process').spawn & { calls: typeof calls }} */ (/** @type {unknown} */ (Object.assign(
    /** @param {string} cmd @param {string[]} argv @param {{ detached?: boolean, env: Record<string, string | undefined> }} opts */
    (cmd, argv, opts) => {
      calls.push({ cmd, argv, opts });
      const c = /** @type {import('node:child_process').ChildProcess} */ (/** @type {unknown} */ (Object.assign(new EventEmitter(), { unref: () => {} })));
      setImmediate(() => c.emit('spawn'));
      return c;
    },
    { calls },
  )));
  return f;
};
const capture = async (/** @type {() => Promise<number>} */ fn) => {
  /** @type {string[]} */
  const out = [];
  const e = console.error, l = console.log;
  console.error = (...a) => out.push(a.join(' ')); console.log = (...a) => out.push(a.join(' '));
  try { return { code: await fn(), out }; } finally { console.error = e; console.log = l; }
};
const withSpawnCap = async (/** @type {number} */ ms, /** @type {() => Promise<void>} */ fn) => {
  const prev = process.env.BANK_BG_SPAWN_MS;
  process.env.BANK_BG_SPAWN_MS = String(ms);
  try { await fn(); } finally {
    if (prev === undefined) delete process.env.BANK_BG_SPAWN_MS; else process.env.BANK_BG_SPAWN_MS = prev;
  }
};

test('gate refusal with --quiet: exit 0, prints nothing', async () => {
  reset();
  const { code, out } = await capture(() => curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('below-threshold') }));
  assert.equal(code, 0);
  assert.deepEqual(out, []);
});

test('gate refusal without --quiet: exit 1, one line "bank: curate-bg: <reason>: <text>"', async () => {
  reset();
  const { code, out } = await capture(() => curateBg(['--bg', '--project', 'demo'], { gateImpl: refuse('below-threshold') }));
  assert.equal(code, 1);
  assert.equal(out.length, 1);
  assert.match(out[0], /^bank: curate-bg: below-threshold: .+/);
});

test('isBg() true: no-op returning 0, gate not called', async () => {
  reset();
  process.env.BANK_BG = '1';
  let called = false;
  const { code, out } = await capture(() => curateBg(['--bg', '--project', 'demo'], { gateImpl: async () => { called = true; return { ok: true }; } }));
  delete process.env.BANK_BG;
  assert.equal(code, 0);
  assert.equal(called, false);
  assert.deepEqual(out, []);
});

test('passing gate spawns bg-run detached with log stdio and BANK_BG_LOCK=<lockToken>', async () => {
  reset();
  const sp = fakeSpawn();
  const code = await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(), spawnImpl: sp });
  assert.equal(code, 0);
  assert.equal(sp.calls.length, 1);
  const { argv, opts } = sp.calls[0];
  assert.deepEqual(argv.slice(1), ['curate-bg', '--bg-run', '--project', 'demo', '--once']);
  assert.match(argv[0], /bin\/bank\.mjs$/);
  assert.equal(opts.detached, true);
  assert.equal(opts.env.BANK_BG, '1');
  assert.ok(opts.env.BANK_BG_LOCK && opts.env.BANK_BG_LOCK === lockToken(cache));
  assert.ok(existsSync(join(cache, 'bg.log')));
});

test('--bg-run with the right token runs the driver; wrong or missing token exits 0 and leaves the lock', async () => {
  reset();
  assert.ok(takeLock(cache));
  const tok = lockToken(cache);
  assert.ok(tok);
  /** @type {Record<string, unknown>[]} */
  const calls = [];
  const driver = async (/** @type {Record<string, unknown>} */ o) => { calls.push(o); return 0; };
  process.env.BANK_BG_LOCK = 'wrong';
  assert.equal(await curateBg(['--bg-run', '--project', 'demo'], { driver }), 0);
  delete process.env.BANK_BG_LOCK;
  assert.equal(await curateBg(['--bg-run', '--project', 'demo'], { driver }), 0);
  assert.equal(calls.length, 0);
  assert.ok(existsSync(lockDir));
  process.env.BANK_BG_LOCK = tok;
  process.env.BANK_BG = '1';
  try { assert.equal(await curateBg(['--bg-run', '--project', 'demo'], { driver }), 0); } finally { delete process.env.BANK_BG_LOCK; delete process.env.BANK_BG; }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].project, 'demo');
  assert.equal(calls[0].mode, 'bg');
});

test('spawn error within the cap releases the lock; quiet exit 0, otherwise exit 1 with the message', async () => {
  reset();
  const bad = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (() => {
    const c = /** @type {import('node:child_process').ChildProcess} */ (/** @type {unknown} */ (Object.assign(new EventEmitter(), { unref: () => {} })));
    setImmediate(() => c.emit('error', new Error('ENOENT boom')));
    return c;
  }));
  await withSpawnCap(5000, async () => {
    const q = await capture(() => curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(), spawnImpl: bad }));
    assert.equal(q.code, 0);
    assert.deepEqual(q.out, []);
    assert.ok(!existsSync(lockDir));
    const m = await capture(() => curateBg(['--bg', '--project', 'demo'], { gateImpl: okGate(), spawnImpl: bad }));
    assert.equal(m.code, 1);
    assert.match(m.out.join('\n'), /ENOENT boom/);
    assert.ok(!existsSync(lockDir));
  });
});

/** @returns {{ child: import('node:child_process').ChildProcess, spawnImpl: typeof import('node:child_process').spawn }} */
const silentSpawn = (emitSpawn = false) => {
  const child = /** @type {import('node:child_process').ChildProcess} */ (/** @type {unknown} */ (Object.assign(new EventEmitter(), { unref: () => {} })));
  const spawnImpl = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (() => {
    if (emitSpawn) setImmediate(() => child.emit('spawn'));
    return child;
  }));
  return { child, spawnImpl };
};

test('a spawn error after the cap still releases the lock', async () => {
  reset();
  const { child, spawnImpl } = silentSpawn();
  await withSpawnCap(10, async () => {
    const code = await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(), spawnImpl });
    assert.equal(code, 0);
    assert.ok(existsSync(lockDir), 'the child has neither spawned nor failed yet');
    assert.doesNotThrow(() => child.emit('error', new Error('ENOENT late')));
    assert.ok(!existsSync(lockDir));
  });
});

test('an error after a successful spawn keeps the lock of the running child', async () => {
  reset();
  const { child, spawnImpl } = silentSpawn(true);
  await withSpawnCap(5000, async () => {
    const code = await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(), spawnImpl });
    assert.equal(code, 0);
    assert.doesNotThrow(() => child.emit('error', new Error('kill failed')));
    assert.ok(existsSync(lockDir));
  });
});

test('burst: two parallel curateBg calls spawn once, the loser returns before the winner finishes spawning', async () => {
  reset();
  await withSpawnCap(5000, async () => {
    /** @type {() => void} */
    let release = () => {};
    const latch = new Promise(r => { release = () => r(undefined); });
    /** @type {unknown[]} */
    const calls = [];
    const spawnImpl = /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ ((/** @type {unknown} */ cmd) => {
      calls.push(cmd);
      const c = Object.assign(new EventEmitter(), { unref: () => {} });
      latch.then(() => c.emit('spawn'));
      return c;
    }));
    const slowPing = async () => { await new Promise(r => setTimeout(r, 30)); return true; };
    /** @type {number[]} */
    const finished = [];
    const run = async () => { await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(slowPing), spawnImpl }); finished.push(Date.now()); release(); };
    const t0 = Date.now();
    await Promise.all([run(), run()]);
    assert.equal(calls.length, 1);
    assert.ok(finished[1] - t0 < 4000, 'the winner waited for its spawn cap, so the loser was held behind it');
    assert.ok(existsSync(lockDir), 'the winner keeps the lock for its child');
  });
});

test('skip record: no-key refusal writes bg-skip.json {project, reason, at}; below-threshold writes none', async () => {
  reset();
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('below-threshold') });
  assert.ok(!existsSync(skipFile));
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-key') });
  const s = JSON.parse(readFileSync(skipFile, 'utf8'));
  assert.equal(s.project, 'demo');
  assert.equal(s.reason, 'no-key');
  assert.equal(typeof s.at, 'number');
});

test('skip record is deleted by a passing gate and by an unreviewed (ready) refusal', async () => {
  reset();
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-router') });
  assert.ok(existsSync(skipFile));
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('unreviewed') });
  assert.ok(!existsSync(skipFile));
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-claude') });
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: okGate(), spawnImpl: fakeSpawn() });
  assert.ok(!existsSync(skipFile));
});

test('CLI: --bg --quiet with MEMORY_BANK at a missing dir exits 0 and prints nothing', () => {
  const missing = join(tmp(), 'nope');
  const r = spawnSync(process.execPath, [SCRIPT, 'curate-bg', '--quiet'], { env: { ...process.env, MEMORY_BANK: missing }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
  assert.ok(!existsSync(missing));
});

test('CLI: --bg-run with a wrong token exits 0 and leaves the lock', () => {
  reset();
  mkdirSync(lockDir, { recursive: true });
  writeFileSync(join(lockDir, 'owner'), 'mine');
  const r = spawnSync(process.execPath, [SCRIPT, 'curate-bg', '--bg-run', '--project', 'demo'], { env: { ...process.env, MEMORY_BANK: bank, BANK_BG: '1', BANK_BG_LOCK: 'wrong' }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(lockDir));
});

test('CLI: curate without a subcommand and no bank still exits 2 (needsBank kept for other subcommands)', () => {
  const r = spawnSync(process.execPath, [SCRIPT, 'curate', 'prep'], { env: { ...process.env, MEMORY_BANK: join(tmp(), 'nope') }, cwd: tmp(), encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('no --project, non-git cwd: gate gets no project; the child spawns with the picked project', async () => {
  reset();
  const sp = fakeSpawn(), cwd = process.cwd();
  /** @type {(string | undefined)[]} */
  const seen = [];
  process.chdir(tmp());
  try {
    const code = await curateBg(['--bg', '--quiet'], { gateImpl: async (/** @type {{ project?: string }} */ o) => { seen.push(o.project); return { ok: true, project: 'we ird.name' }; }, spawnImpl: sp });
    assert.equal(code, 0);
  } finally { process.chdir(cwd); }
  assert.deepEqual(seen, [undefined]);
  assert.deepEqual(sp.calls[0].argv.slice(1), ['curate-bg', '--bg-run', '--project', 'we ird.name']);
});

test('no --project: a machine-wide refusal writes bg-skip.json with project null; --project keeps its name', async () => {
  reset();
  await curateBg(['--bg', '--quiet'], { gateImpl: refuse('no-claude') });
  assert.equal(JSON.parse(readFileSync(skipFile, 'utf8')).project, null);
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-claude') });
  assert.equal(JSON.parse(readFileSync(skipFile, 'utf8')).project, 'demo');
});

test('no --project with the real gate picks the project with the oldest settled log', async () => {
  reset();
  const sp = fakeSpawn();
  assert.equal(await curateBg(['--bg', '--quiet'], { gateImpl: okGate(), spawnImpl: sp }), 0);
  assert.equal(sp.calls[0].argv.at(-1), 'demo');
});

test('gate R1: an unclosed log whose session pid is live (even idle >2h) is held; a dead pid counts at once', async () => {
  reset();
  const home = tmp(), prevHome = process.env.HOME, prevClaudeDir = process.env.CLAUDE_CONFIG_DIR;
  const lockOf = (/** @type {Parameters<typeof gate>[0]} */ o) => gate({ ...o, which: () => true, env, ping: async () => true });
  try {
    process.env.HOME = home;
    delete process.env.CLAUDE_CONFIG_DIR;
    const idle = await lockOf({ project: 'demo', cacheDir: cache });
    assert.equal(idle.ok, true, 'no live session: the eight settled logs qualify');
    releaseLock(cache, lockToken(cache));
    reset();
    put(home, `.claude/sessions/${process.pid}.json`, JSON.stringify({ pid: process.pid, sessionId: 's0', cwd: tmp() }), 0);
    const live = await lockOf({ project: 'demo', cacheDir: cache });
    assert.deepEqual([live.ok, live.reason], [false, 'below-threshold'], 'session s0 pid is live: only seven logs are curatable');
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    put(bank, 'work/demo/log/2026-01-09-1000-dead.md', '---\nsession: s-dead\n---\nDone:\nx\n', 10);
    put(bank, `.cache/opencode-sessions/${dead}.json`, JSON.stringify({ pid: dead, sessionId: 's-dead', cwd: tmp() }), 0);
    const withDead = await lockOf({ project: 'demo', cacheDir: cache });
    assert.equal(withDead.ok, true, 'dead opencode pid counts at once despite 10s mtime');
    releaseLock(cache, lockToken(cache));
  } finally {
    rmSync(join(bank, 'work/demo/log/2026-01-09-1000-dead.md'), { force: true });
    rmSync(join(bank, '.cache/opencode-sessions'), { recursive: true, force: true });
    process.env.HOME = prevHome;
    if (prevClaudeDir !== undefined) process.env.CLAUDE_CONFIG_DIR = prevClaudeDir;
    reset();
  }
});

test('--bg-run without --project prints bg-run: no --project and exits 1', async () => {
  const e = console.error;
  /** @type {string[]} */
  const out = [];
  console.error = (...a) => out.push(a.join(' '));
  try { assert.equal(await curateBg(['--bg-run'], { driver: async () => 0 }), 1); } finally { console.error = e; }
  assert.deepEqual(out, ['bg-run: no --project']);
});

const { runChain } = await import('./bg.mjs');
const { writeJson } = await import('../../infra/util.mjs');
const mkready = (/** @type {string} */ id, /** @type {string} */ project, state = 'ready', files = ['a.md']) => {
  const d = join(cache, id); mkdirSync(d, { recursive: true });
  writeJson(join(d, 'units.json'), { project, units: files.map(f => ({ log: f, stub: null })), noise: [] });
  writeJson(runFiles(d).status, { project, state, at: Date.now() });
};
const { releaseLock } = await import('../../infra/lock.mjs');
const chainFx = (/** @type {string[]} */ outcomes, /** @type {string[]} */ picks) => {
  reset();
  /** @type {string[]} */
  const ran = [];
  const driver = async (/** @type {{ project: string }} */ { project }) => { releaseLock(cache, lockToken(cache)); ran.push(project); const o = outcomes.shift() ?? 'ready'; if (o === 'ready') mkready(`r${ran.length}`, project); else if (o === 'failed') mkready(`r${ran.length}`, project, 'failed'); return o === 'failed' ? 1 : 0; };
  const gateImpl = async (/** @type {{ cacheDir: string }} */ { cacheDir }) => { const p = picks.shift(); if (!p) return { ok: false, reason: 'below-threshold' }; return takeLock(cacheDir) ? { ok: true, project: p } : { ok: false, reason: 'locked' }; };
  return { ran, driver, gateImpl };
};

test('chain: run 1 ready, run 2 picked, none left -> stops', async () => {
  const f = chainFx([], ['b']);
  assert.equal(await runChain({ project: 'a', cacheDir: cache, run: f.driver, gateImpl: f.gateImpl }), 0);
  assert.deepEqual(f.ran, ['a', 'b']);
});

test('chain: run 2 fails -> stops, run 3 not started', async () => {
  const f = chainFx(['ready', 'failed'], ['b', 'c']);
  assert.equal(await runChain({ project: 'a', cacheDir: cache, run: f.driver, gateImpl: f.gateImpl }), 1);
  assert.deepEqual(f.ran, ['a', 'b']);
});

test('chain: a run that made nothing (nothing to curate) stops the chain', async () => {
  const f = chainFx(['none'], ['b']);
  assert.equal(await runChain({ project: 'a', cacheDir: cache, run: f.driver, gateImpl: f.gateImpl }), 0);
  assert.deepEqual(f.ran, ['a']);
});

test('chain with the real gate: stops when a ready run exists; a cooling project is skipped; hyphenated names run', async () => {
  reset();
  for (const p of ['a-1', 'b-2', 'c-3']) for (let i = 0; i < 8; i++) put(bank, `work/${p}/log/2025-0${'abc'.indexOf(p[0]) + 1}-${String(i + 1).padStart(2, '0')}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx\n`);
  mkready('old', 'b-2', 'failed');
  assert.ok(takeLock(cache));
  /** @type {string[]} */
  const ran = [];
  const driver = async (/** @type {{ project: string }} */ { project }) => { releaseLock(cache, lockToken(cache)); ran.push(project); mkready(`r${ran.length}`, project, 'ready', readdirSync(join(bank, 'work', project, 'log'))); return 0; };
  const gateImpl = (/** @type {Parameters<typeof gate>[0]} */ o) => gate({ ...o, which: () => true, env, ping: async () => true });
  await runChain({ project: 'a-1', cacheDir: cache, run: driver, gateImpl });
  assert.deepEqual(ran, ['a-1']);
  reset(); rmSync(join(bank, 'work'), { recursive: true, force: true });
  for (let i = 0; i < 8; i++) put(bank, `work/demo/log/2026-01-${String(i + 1).padStart(2, '0')}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`);
});

test('chain: the first run in a chain is taken with the lock of the gate; a lock taken by another owner between runs survives and the chain stops (locked)', async () => {
  const f = chainFx([], ['b']);
  assert.ok(takeLock(cache));
  const driver = async (/** @type {{ project: string }} */ o) => { const c = await f.driver(o); assert.ok(takeLock(cache)); return c; };
  assert.equal(await runChain({ project: 'a', cacheDir: cache, run: driver, gateImpl: f.gateImpl }), 0);
  assert.deepEqual(f.ran, ['a']);
  assert.ok(existsSync(lockDir));
  assert.equal(existsSync(skipFile), false);
});

test('chain: once stops after the explicit project even when it ends ready', async () => {
  const f = chainFx([], ['b', 'c']);
  assert.equal(await runChain({ project: 'aa', cacheDir: cache, run: f.driver, gateImpl: f.gateImpl, once: true }), 0);
  assert.deepEqual(f.ran, ['aa']);
});

test('chain: a machine-wide gate refusal mid-chain writes bg-skip.json (no-router); unreviewed, below-threshold and running write none', async () => {
  for (const reason of ['no-claude', 'no-key', 'no-router']) {
    const f = chainFx([], ['b']);
    await runChain({ project: 'a', cacheDir: cache, run: f.driver, gateImpl: refuse(reason) });
    assert.equal(JSON.parse(readFileSync(skipFile, 'utf8')).reason, reason);
  }
  for (const reason of ['unreviewed', 'below-threshold', 'running']) {
    const f = chainFx([], ['b']);
    await runChain({ project: 'a', cacheDir: cache, run: f.driver, gateImpl: refuse(reason) });
    assert.equal(existsSync(skipFile), false);
  }
});

test('curateBg: --once is added to the child argv only for an explicit --project', async () => {
  reset();
  const a = fakeSpawn();
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: async () => ({ ok: true, project: 'demo' }), spawnImpl: a });
  assert.deepEqual(a.calls[0].argv.slice(1), ['curate-bg', '--bg-run', '--project', 'demo', '--once']);
  reset();
  const b = fakeSpawn();
  await curateBg(['--bg', '--quiet'], { gateImpl: async () => ({ ok: true, project: 'demo' }), spawnImpl: b });
  assert.equal(b.calls[0].argv.includes('--once'), false);
});

test('curateBg --bg-run --once: only the explicit project runs although others qualify', async () => {
  const f = chainFx([], ['bb', 'cc']);
  assert.ok(takeLock(cache));
  const tok = lockToken(cache);
  assert.ok(tok);
  process.env.BANK_BG_LOCK = tok;
  /** @type {string[]} */
  const ran = [];
  /** @type {(opts: Record<string, unknown>) => Promise<number>} */
  const driver = async ({ project }) => { const p = /** @type {string} */ (project); releaseLock(cache, lockToken(cache)); ran.push(p); mkready(`r${ran.length}`, p); return 0; };
  try { assert.equal(await curateBg(['--bg-run', '--project', 'aa', '--once'], { driver, gateImpl: f.gateImpl }), 0); } finally { delete process.env.BANK_BG_LOCK; delete process.env.BANK_BG; }
  assert.deepEqual(ran, ['aa']);
});

test('curateBg --bg-run: refreshes lock pid from exited parent to live child pid', async () => {
  reset();
  const dead = spawnSync('node', ['-e', ''], { stdio: 'ignore' }).pid;
  assert.ok(takeLock(cache, Date.now(), dead));
  const tok = lockToken(cache);
  assert.ok(tok);
  process.env.BANK_BG_LOCK = tok;
  let seenPid = null;
  const driver = async () => { seenPid = lockPid(cache); releaseLock(cache, lockToken(cache)); return 0; };
  try { assert.equal(await curateBg(['--bg-run', '--project', 'demo', '--once'], { driver }), 0); } finally { delete process.env.BANK_BG_LOCK; delete process.env.BANK_BG; }
  assert.equal(seenPid, process.pid);
});

test('skip record: a later refusal that needs no notice removes an earlier notice (N1)', async () => {
  reset();
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-key') });
  assert.ok(existsSync(skipFile));
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('below-threshold') });
  assert.ok(!existsSync(skipFile), 'stale no-key notice must not outlive a newer refusal');
});

test('skip record: a later notice replaces the earlier reason (N1)', async () => {
  reset();
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-key') });
  await curateBg(['--bg', '--quiet', '--project', 'demo'], { gateImpl: refuse('no-router') });
  assert.equal(JSON.parse(readFileSync(skipFile, 'utf8')).reason, 'no-router');
});

test('gate: backend=agy skips claude binary and 9router key/ping checks; claude still requires them', async () => {
  reset();
  const agyOk = await gate({ project: 'demo', cacheDir: cache, which: () => false, env: { BANK_CURATE_BACKEND: 'agy' }, ping: async () => false });
  assert.deepEqual(agyOk, { ok: true, project: 'demo' });
  releaseLock(cache, lockToken(cache));

  const claudeFail = await gate({ project: 'demo', cacheDir: cache, which: () => false, env, ping: async () => true });
  assert.deepEqual(claudeFail, { ok: false, reason: 'no-claude' });
});

test('curateBg: reviewer bot home skips gate without handle; dispatcher bot home runs gate', async () => {
  reset();
  const home = tmp(), revCwd = join(home, '.orca', 'bots', 'reviewer'), dispCwd = join(home, '.orca', 'bots', 'dispatcher');
  mkdirSync(revCwd, { recursive: true });
  mkdirSync(dispCwd, { recursive: true });
  const prevHome = process.env.HOME, prevHandle = process.env.ORCA_TERMINAL_HANDLE, prevCwd = process.cwd();
  let gateCalls = 0;
  const gateImpl = async () => { gateCalls++; return { ok: false, reason: 'below-threshold' }; };
  process.env.HOME = home;
  delete process.env.ORCA_TERMINAL_HANDLE;
  try {
    process.chdir(revCwd);
    assert.equal(await curateBg(['--bg', '--quiet'], { gateImpl }), 0);
    assert.equal(gateCalls, 0);

    process.chdir(dispCwd);
    assert.equal(await curateBg(['--bg', '--quiet'], { gateImpl }), 0);
    assert.equal(gateCalls, 1);
  } finally {
    process.chdir(prevCwd);
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevHandle === undefined) delete process.env.ORCA_TERMINAL_HANDLE; else process.env.ORCA_TERMINAL_HANDLE = prevHandle;
  }
});
