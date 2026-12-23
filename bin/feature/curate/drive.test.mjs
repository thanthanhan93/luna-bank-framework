import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { put, mkbank, putIn } from '../../testkit.mjs';
import { runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';

const bank = mkbank();
process.env.MEMORY_BANK = bank;
delete process.env.BANK_BG;
for (const p of ['demo', 'other']) for (let i = 0; i < 2; i++) put(bank, `work/${p}/log/2026-01-0${i + 1}-1000-l${i}.md`, `---\nsession: s${i}\n---\nDone:\nx${i}\n`);
const { drive, driveRun, status, ready, runs, startWindowMs } = await import('./drive.mjs');
const { curateDir } = await import('../../entity/cache.mjs');
const { appendRunEnd } = await import('../../entity/run-state.mjs');
const { takeLock, lockPid } = await import('../../infra/lock.mjs');
const { preflightWorstMs } = await import('./preflight.mjs');
const { cfg } = await import('../../infra/config.mjs');

const cache = curateDir(bank);
const reset = () => rmSync(cache, { recursive: true, force: true });
/**
 * @param {string} id
 * @param {string} project
 * @param {string} state
 * @param {Record<string, unknown>} [extra]
 */
const mkRun = (id, project, state, extra = {}) => {
  const d = join(cache, id);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'units.json'), JSON.stringify({ project, units: [], noise: [] }));
  putIn(runFiles(d).status, JSON.stringify({ state, project, at: Date.now(), ...extra }));
};
/** @param {{ onSpawn?: (n: number) => void, exit?: number }} [opts] @returns {typeof import('node:child_process').spawn & { calls: { cmd: string, argv: string[], opts: { detached?: boolean } }[] }} */
const fakeSpawn = ({ onSpawn, exit } = {}) => {
  /** @type {{ cmd: string, argv: string[], opts: { detached?: boolean } }[]} */
  const calls = [];
  const f = /** @type {typeof import('node:child_process').spawn & { calls: typeof calls }} */ (/** @type {unknown} */ (Object.assign(
    /** @param {string} cmd @param {string[]} argv @param {{ detached?: boolean }} opts */
    (cmd, argv, opts) => {
      calls.push({ cmd, argv, opts });
      const c = /** @type {import('node:child_process').ChildProcess} */ (/** @type {unknown} */ (Object.assign(new EventEmitter(), { unref: () => {}, pid: 4242 })));
      setImmediate(() => { onSpawn?.(calls.length); if (exit !== undefined) c.emit('exit', exit); });
      return c;
    },
    { calls },
  )));
  return f;
};
/** @param {() => Promise<number> | number} fn */
const capture = async fn => {
  /** @type {string[]} */
  const out = [];
  const e = console.error, l = console.log;
  console.error = (...a) => out.push(a.join(' ')); console.log = (...a) => out.push(a.join(' '));
  try { return { code: await fn(), out }; } finally { console.error = e; console.log = l; }
};
/** @param {typeof import('node:child_process').spawn} spawnImpl */
const opts = spawnImpl => ({ spawnImpl, cacheDir: cache, startMs: 30000, pollMs: 10, killImpl: /** @type {typeof process.kill} */ (/** @type {unknown} */ (() => {})), killGraceMs: 20 });
/** @param {string[]} [diesOn] */
const fakeGroup = (diesOn = ['SIGTERM']) => {
  /** @type {{ sent: [number, NodeJS.Signals | number | undefined][], dead: boolean, kill: typeof process.kill }} */
  const g = {
    sent: [],
    dead: false,
    kill: /** @type {typeof process.kill} */ (/** @type {unknown} */ (/** @param {number} pid @param {NodeJS.Signals | number} [sig] */ (pid, sig) => {
      if (sig === 0) { if (g.dead) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' }); return true; }
      g.sent.push([pid, sig]);
      if (diesOn.includes(/** @type {string} */ (sig))) g.dead = true;
      return true;
    })),
  };
  return g;
};

test('drive: ready run exists -> line, exit 0, no spawn', async () => {
  reset(); mkRun('20260101-000000-demo', 'demo', 'ready');
  const sp = fakeSpawn();
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(sp)));
  assert.equal(code, 0);
  assert.deepEqual(out, ['run 20260101-000000-demo ready']);
  assert.equal(sp.calls.length, 0);
});

test('drive: cwd project (no flag) falls back to the newest ready run of another; its own wins', async () => {
  const { project: cwdP } = await import('../../infra/git.mjs'), me = cwdP();
  assert.ok(me);
  reset(); mkRun('20260101-000000-other', 'other', 'ready'); mkRun('20260102-000000-x', 'x', 'ready');
  const sp = fakeSpawn();
  let r = await capture(() => drive({}, opts(sp)));
  assert.deepEqual([r.code, r.out, sp.calls.length], [0, ['run 20260102-000000-x ready'], 0]);
  mkRun('20260101-000001-own', me, 'ready');
  r = await capture(() => drive({}, opts(sp)));
  assert.deepEqual(r.out, ['run 20260101-000001-own ready']);
});

test('drive: explicit --project never takes another project\'s ready run', async () => {
  reset(); mkRun('20260101-000000-zz', 'zz', 'ready');
  const sp = fakeSpawn({ exit: 0 });
  const r = await capture(() => drive({ project: 'other' }, opts(sp)));
  assert.ok(!r.out.some(l => /ready/.test(l)));
  assert.equal(sp.calls.length, 1);
});

test('drive: no flag, non-git cwd: newest ready run of any project; none -> exit 2', async () => {
  const { project: cwdP } = await import('../../infra/git.mjs');
  const cwd = process.cwd(), d = (await import('node:fs')).mkdtempSync(join((await import('node:os')).tmpdir(), 'nogit-'));
  process.chdir(d);
  try {
    assert.equal(cwdP(), '');
    reset(); mkRun('20260101-000000-zz', 'zz', 'ready');
    let r = await capture(() => drive({}, opts(fakeSpawn())));
    assert.deepEqual([r.code, r.out], [0, ['run 20260101-000000-zz ready']]);
    reset();
    r = await capture(() => drive({}, opts(fakeSpawn())));
    assert.equal(r.code, 2);
  } finally { process.chdir(cwd); }
});

test('drive: running run -> line, exit 0, no spawn', async () => {
  reset(); mkRun('20260101-000000-demo', 'demo', 'running');
  const sp = fakeSpawn();
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(sp)));
  assert.equal(code, 0);
  assert.deepEqual(out, ['run 20260101-000000-demo running']);
  assert.equal(sp.calls.length, 0);
});

test('drive: none -> one detached spawn with --skip-session, prints started', async () => {
  reset();
  const sp = fakeSpawn({ onSpawn: () => mkRun('20260102-000000-demo', 'demo', 'running') });
  const { code, out } = await capture(() => drive({ project: 'demo', 'skip-session': 'abcdef123456' }, opts(sp)));
  assert.equal(code, 0);
  assert.deepEqual(out, ['run 20260102-000000-demo started']);
  assert.equal(sp.calls.length, 1);
  const { argv, opts: o } = sp.calls[0];
  assert.deepEqual(argv.slice(1), ['curate', '--drive-run', '--project', 'demo', '--skip-session', 'abcdef123456']);
  assert.equal(o.detached, true);
});

test('drive: child exits 0 without a run -> nothing to curate, exit 0', async () => {
  reset();
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(fakeSpawn({ exit: 0 }))));
  assert.equal(code, 0);
  assert.deepEqual(out, ['nothing to curate']);
});

test('drive: child exits non-zero early -> names bg.log, exit 1', async () => {
  reset();
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(fakeSpawn({ exit: 1 }))));
  assert.equal(code, 1);
  assert.match(out.join('\n'), /exited 1 before creating a run; see .*bg\.log/);
});

test('drive: no run within the start window -> exit 1 with the window', async () => {
  reset();
  const { code, out } = await capture(() => drive({ project: 'demo' }, { ...opts(fakeSpawn()), startMs: 50 }));
  assert.equal(code, 1);
  assert.match(out.join('\n'), /no run created within 50 ms/);
});

test('drive: no run within the start window -> stops the child process group and frees the lock, so exit 1 means nothing runs', async () => {
  reset();
  const g = fakeGroup();
  const sp = fakeSpawn({ onSpawn: () => assert.ok(takeLock(cache, Date.now(), 4242)) });
  const { code, out } = await capture(() => drive({ project: 'demo' }, { ...opts(sp), startMs: 50, killImpl: g.kill }));
  assert.equal(code, 1);
  assert.deepEqual(g.sent, [[-4242, 'SIGTERM']]);
  assert.match(out.join('\n'), /no run created within 50 ms; driver stopped/);
  assert.ok(takeLock(cache), 'lock freed after stopping the child');
  reset();
});

test('drive: start timeout leaves a lock another process holds', async () => {
  reset();
  const g = fakeGroup();
  const sp = fakeSpawn({ onSpawn: () => assert.ok(takeLock(cache, Date.now(), 999)) });
  const { code } = await capture(() => drive({ project: 'demo' }, { ...opts(sp), startMs: 50, killImpl: g.kill }));
  assert.equal(code, 1);
  assert.equal(lockPid(cache), 999, 'the other owner keeps its lock');
  reset();
});

test('drive: start timeout, child ignores SIGTERM -> SIGKILL to the group, then the lock is freed', async () => {
  reset();
  const g = fakeGroup(['SIGKILL']);
  const sp = fakeSpawn({ onSpawn: () => assert.ok(takeLock(cache, Date.now(), 4242)) });
  const { code, out } = await capture(() => drive({ project: 'demo' }, { ...opts(sp), startMs: 50, killImpl: g.kill }));
  assert.equal(code, 1);
  assert.deepEqual(g.sent, [[-4242, 'SIGTERM'], [-4242, 'SIGKILL']]);
  assert.match(out.join('\n'), /driver stopped/);
  assert.equal(lockPid(cache), null);
  reset();
});

test('drive: start timeout, child survives SIGKILL -> reports it still runs and keeps its lock', async () => {
  reset();
  const g = fakeGroup([]);
  const sp = fakeSpawn({ onSpawn: () => assert.ok(takeLock(cache, Date.now(), 4242)) });
  const { code, out } = await capture(() => drive({ project: 'demo' }, { ...opts(sp), startMs: 50, killImpl: g.kill }));
  assert.equal(code, 1);
  assert.match(out.join('\n'), /driver pid 4242 still running after SIGKILL/);
  assert.equal(lockPid(cache), 4242);
  reset();
});

test('drive: default start window covers preflight worst case plus the start margin', () => {
  const env = { NINEROUTER_URL: 'http://r', NINEROUTER_KEY: 'k' };
  assert.equal(startWindowMs(env), preflightWorstMs(env) + cfg('curate.start_wait_ms', env));
  assert.ok(startWindowMs(env) > preflightWorstMs(env));
});

test('drive --resume: resumed run closes and child exits 0 -> prints the resumed run state, exit 0, not nothing to curate', async () => {
  reset();
  const id = '20260104-000000-demo';
  mkRun(id, 'demo', 'failed', { step: 'commit', error: 'old', at: 1 });
  const sp = fakeSpawn({ onSpawn: () => mkRun(id, 'demo', 'closed'), exit: 0 });
  const { code, out } = await capture(() => drive({ resume: id }, opts(sp)));
  assert.equal(code, 0);
  assert.deepEqual(out, [`run ${id} closed`]);
});

test('drive --resume: resumed run fails before the next poll -> its status and error, exit 1', async () => {
  reset();
  const id = '20260104-000000-demo';
  mkRun(id, 'demo', 'failed', { step: 'write', error: 'old', at: 1 });
  const sp = fakeSpawn({ onSpawn: () => mkRun(id, 'demo', 'failed', { step: 'verify', error: 'failed again' }), exit: 1 });
  const { code, out } = await capture(() => drive({ resume: id }, opts(sp)));
  assert.equal(code, 1);
  assert.deepEqual(out, [`run ${id} failed`, 'step verify', 'error failed again']);
});

test('drive: --skip-session without a valid id -> exit 2, no spawn', async () => {
  for (const v of [true, 'abc']) {
    reset();
    const sp = fakeSpawn({ exit: 0 });
    const { code, out } = await capture(() => drive({ project: 'demo', 'skip-session': v }, opts(sp)));
    assert.equal(code, 2);
    assert.match(out.join('\n'), /--skip-session needs a session id/);
    assert.equal(sp.calls.length, 0);
  }
});

test('drive: lock held -> prints locked, exit 1, no spawn', async () => {
  reset(); assert.ok(takeLock(cache));
  const sp = fakeSpawn();
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(sp)));
  assert.equal(code, 1);
  assert.ok(out.includes('locked'));
  assert.equal(sp.calls.length, 0);
  reset();
});

test('drive: child exits 1 because a session start took the lock in the gap -> locked, exit 1', async () => {
  reset();
  const sp = fakeSpawn({ onSpawn: () => assert.ok(takeLock(cache)), exit: 1 });
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(sp)));
  assert.equal(code, 1);
  assert.ok(out.includes('locked'));
  assert.doesNotMatch(out.join('\n'), /before creating a run/);
  reset();
});

test('drive --all: lists runs of two projects, child argv has --all', async () => {
  reset();
  const sp = fakeSpawn({ onSpawn: () => { mkRun('20260103-000000-demo', 'demo', 'running'); mkRun('20260103-000001-other', 'other', 'ready'); } });
  const { code, out } = await capture(() => drive({ all: true }, opts(sp)));
  assert.equal(code, 0);
  assert.deepEqual(out.sort(), ['run 20260103-000000-demo running demo', 'run 20260103-000001-other ready other']);
  assert.deepEqual(sp.calls[0].argv.slice(1), ['curate', '--drive-run', '--all']);
  const again = await capture(() => drive({ all: true }, opts(sp)));
  assert.equal(again.code, 0);
  assert.equal(sp.calls.length, 1);
  assert.equal(again.out.length, 2);
});

test('--drive-run: child calls runDriver fg manual; --all loops projects sequentially', async () => {
  reset();
  /** @type {Record<string, unknown>[]} */
  const calls = [];
  /** @param {Record<string, unknown>} a */
  const driver = async a => { calls.push(a); return 0; };
  assert.equal(await driveRun({ project: 'demo', 'skip-session': 'abcdef123456' }, { driver, cacheDir: cache }), 0);
  assert.deepEqual(calls.map(c => [c.project, c.mode, c.manual, c.skipSession]), [['demo', 'fg', true, 'abcdef123456']]);
  calls.length = 0;
  assert.equal(await driveRun({ all: true }, { driver, cacheDir: cache }), 0);
  assert.deepEqual(calls.map(c => c.project), ['demo', 'other']);
});

test('status: ready 0, failed 1 with step and error, running 2, unknown non-zero', async () => {
  reset();
  mkRun('r-ready', 'demo', 'ready'); mkRun('r-fail', 'demo', 'failed', { step: 'extract', error: 'boom' }); mkRun('r-run', 'demo', 'running');
  const o = { cacheDir: cache, pollMs: 10 };
  let r = await capture(() => status('r-ready', false, o));
  assert.deepEqual([r.code, r.out], [0, ['run r-ready ready']]);
  r = await capture(() => status('r-fail', false, o));
  assert.deepEqual([r.code, r.out], [1, ['run r-fail failed', 'step extract', 'error boom']]);
  r = await capture(() => status('r-run', false, o));
  assert.deepEqual([r.code, r.out], [2, ['run r-run running']]);
  r = await capture(() => status('nope', false, o));
  assert.notEqual(r.code, 0);
  assert.match(r.out.join(''), /unknown run nope/);
});

test('status --why: failed run prints one line per role call, verify errors from findings.jsonl and role stdout paths; without --why none', async () => {
  reset();
  mkRun('r-fail', 'demo', 'failed', { step: 'draft', error: 'drafter: error_max_budget_usd' });
  const d = join(cache, 'r-fail');
  writeFileSync(join(d, 'roles.jsonl'), [
    { role: 'extractor', attempt: 1, step: 'extract', model: 'sonnet', effort: null, ok: true, code: 0, costUsd: 1.234, durationMs: 61000, at: 1 },
    { role: 'drafter', attempt: 1, step: 'draft', model: 'opus', effort: 'low', ok: false, code: 1, error: 'error_max_budget_usd', durationMs: 5000, at: 3 },
  ].map(x => JSON.stringify(x)).join('\n') + '\nnot json\n');
  putIn(runFiles(d).roleSave('drafter', 1), '{}');
  appendFinding(d, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', role: 'drafter', severity: 'error', message: 'note a: summary too long' })));
  appendFinding(d, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'verify', severity: 'warn', message: 'warn: not an error' })));
  const o = { cacheDir: cache, pollMs: 10 };
  let r = await capture(() => status('r-fail', false, { ...o, why: true }));
  assert.equal(r.code, 1);
  assert.deepEqual(r.out.slice(0, 3), ['run r-fail failed', 'step draft', 'error drafter: error_max_budget_usd']);
  assert.deepEqual(r.out.slice(3), [
    'extractor#1 step=extract model=sonnet effort=default ok $1.23 61s',
    'drafter#1 step=draft model=opus effort=low failed code=1 5s error: error_max_budget_usd',
    'verify errors',
    '  drafter: note a: summary too long',
    `stdout ${runFiles(d).roleSave('drafter', 1)}`,
  ]);
  r = await capture(() => status('r-fail', false, o));
  assert.equal(r.out.length, 3);
  mkRun('r-bare', 'demo', 'failed', { step: 'prep', error: 'x' });
  r = await capture(() => status('r-bare', false, { ...o, why: true }));
  assert.deepEqual(r.out.slice(3), ['roles.jsonl: none']);
});

test('runs and status --why print unknown-cost calls next to the cost (W1)', async () => {
  reset(); mkdirSync(cache, { recursive: true });
  appendRunEnd(cache, { run: 'r1', state: 'failed', step: 'extract', class: 'timeout', costUsd: 0.5, costUnknown: 2, durationMs: 1000 });
  appendRunEnd(cache, { run: 'r2', state: 'ready', costUsd: 0.25, costUnknown: 0, durationMs: 1000 });
  appendRunEnd(cache, { run: 'r3', state: 'ready', costUsd: 0.1, durationMs: 1000 });
  const r = await capture(() => runs(10, cache));
  assert.deepEqual(r.out.map(l => l.split(' ').slice(5).join(' ')), ['$0.50 + 2 calls of unknown cost 1s', '$0.25 1s', '$0.10 1s']);
  mkRun('r-unk', 'demo', 'failed', { step: 'extract', error: 'timeout' });
  writeFileSync(join(cache, 'r-unk', 'roles.jsonl'), JSON.stringify({ role: 'extractor', attempt: 1, step: 'extract', model: 'sonnet', effort: null, ok: false, code: null, error: 'timeout', costUnknown: true, durationMs: 5000, at: 1 }) + '\n');
  const w = await capture(() => status('r-unk', false, { cacheDir: cache, pollMs: 10, why: true }));
  assert.equal(w.out[3], 'extractor#1 step=extract model=sonnet effort=default failed code=null cost unknown 5s error: timeout');
});

test('status --wait: returns once ready; capped wait of a running run returns 2', async () => {
  reset(); mkRun('r-run', 'demo', 'running');
  setTimeout(() => mkRun('r-run', 'demo', 'ready'), 50);
  let r = await capture(() => status('r-run', true, { cacheDir: cache, pollMs: 10 }));
  assert.deepEqual([r.code, r.out], [0, ['run r-run ready']]);
  mkRun('r-slow', 'demo', 'running');
  r = await capture(() => status('r-slow', true, { cacheDir: cache, pollMs: 10, maxMs: 60 }));
  assert.deepEqual([r.code, r.out], [2, ['run r-slow running']]);
});

test('ready: prints one `<run> <project>` line per ready run, oldest first; exit 0 with none, one, two or a failed run', async () => {
  reset();
  assert.deepEqual(await capture(() => ready()), { code: 0, out: [] });
  mkRun('20261108-100000-b', 'my-b', 'ready');
  assert.deepEqual(await capture(() => ready()), { code: 0, out: ['20261108-100000-b my-b'] });
  mkRun('20261107-100000-a', 'a', 'ready');
  mkRun('20261106-100000-f', 'f', 'failed');
  assert.deepEqual(await capture(() => ready()), { code: 0, out: ['20261107-100000-a a', '20261108-100000-b my-b'] });
});

test('status: a status.json whose state is not a known state is not reported ready: exit 3, no `run <id> null` line (G4)', async () => {
  reset();
  mkRun('r-bad', 'demo', 'bogus');
  const r = await capture(() => status('r-bad', false, { cacheDir: cache, pollMs: 10 }));
  assert.equal(r.code, 3);
  assert.doesNotMatch(r.out.join('\n'), /run r-bad null/);
});

test('drive: child exits non-zero after a prep failure -> prints the -prepfail step and error, not only bg.log (G9)', async () => {
  reset();
  const onSpawn = () => {
    const d = join(cache, '20260101-000000-demo-prepfail');
    mkdirSync(d, { recursive: true });
    putIn(runFiles(d).status, JSON.stringify({ state: 'failed', project: 'demo', step: 'prep', error: 'prep exploded: no units', at: Date.now() }));
  };
  const { code, out } = await capture(() => drive({ project: 'demo' }, opts(fakeSpawn({ exit: 1, onSpawn }))));
  assert.equal(code, 1);
  const text = out.join('\n');
  assert.match(text, /step prep/);
  assert.match(text, /prep exploded: no units/);
  assert.match(text, /prepfail/);
});
