import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, realpathSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmp } from '../../testkit.mjs';
import { runDriver, takeReady, CLI_TIMEOUT_MS } from './driver.mjs';
import { ROLES, spawnRole } from './runner.mjs';
import { takeLock, releaseLock, lockToken } from '../../infra/lock.mjs';
import { readRunEnds } from '../../entity/run-state.mjs';
import { cfg, cfgDefault } from '../../infra/config.mjs';
const RUN_FAILED_AFTER_MS = cfgDefault('curate.lock_stale_ms');
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { putIn } from '../../testkit.mjs';

/**
 * @typedef {{
 *   ctx?: string,
 *   nothing?: boolean,
 *   units?: number,
 *   batches?: number,
 *   noOut?: (role: string, n: number) => boolean,
 *   role?: (role: string, n: number) => unknown,
 *   manifest?: unknown[],
 *   noStaged?: boolean,
 *   drafts?: unknown[],
 *   noCost?: boolean,
 *   preflight?: string | null,
 * } & Record<string, any>} WorldCfg
 */

/** @param {WorldCfg} [cfg] */
const world = (cfg = {}) => {
  const cacheDir = join(tmp(), 'curate');
  mkdirSync(cacheDir, { recursive: true });
  takeLock(cacheDir);
  /** @type {Array<{ bankJs: string, a: string[] }>} */
  const cli = [];
  /** @type {Array<{ role: string, prompt: string, saveTo: string, out: string, fresh: boolean | undefined }>} */
  const roles = [];
  /** @type {Record<string, number>} */
  const counts = {};
  const runDir = join(cacheDir, '20260101-000000-demo');
  const out = (stdout = '', status = 0, stderr = '') => ({ status, stdout, stderr });
  /** @param {string} _ @param {string[]} args */
  const spawnImpl = (_, [bankJs, ...a]) => {
    cli.push({ bankJs, a });
    if (a[0] === 'context') return cfg.ctx === 'fail' ? out('', 1, 'boom ctx') : out(`CTX-${a[2]}\n`);
    const sub = a[1];
    counts[sub] = (counts[sub] || 0) + 1;
    if (cfg[`${sub}Code`] !== undefined && counts[sub] > (cfg[`${sub}After`] ?? 0) && counts[sub] <= (cfg[`${sub}Times`] ?? 99)) return out(cfg[`${sub}Out`] ?? '', cfg[`${sub}Code`], cfg[`${sub}Err`] ?? '');
    if (sub === 'prep') {
      if (cfg.nothing) return out('demo: nothing to curate\n');
      mkdirSync(runDir, { recursive: true });
      writeFileSync(join(runDir, 'units.json'), JSON.stringify({ project: 'demo', batch: 3, units: [] }));
      putIn(runFiles(runDir).status, JSON.stringify({ state: 'running', project: 'demo', at: Date.now() }));
      return out(JSON.stringify({ run: '20260101-000000-demo', dir: runDir, units: cfg.units ?? 1, batches: cfg.batches ?? 1 }) + '\n');
    }
    return out('');
  };
  /** @param {{ role: string, prompt: string, runDir: string, saveTo: string, out: string, fresh?: boolean }} opts */
  const spawnRoleImpl = async ({ role, prompt, runDir: rd, saveTo, out, fresh }) => {
    roles.push({ role, prompt, saveTo, out, fresh });
    const n = roles.filter(r => r.role === role).length;
    if (cfg.noOut?.(role, n)) return { ok: false, code: 0, output: true, error: `output ${out}: missing; result: r`, costUsd: 0.01 };
    if (cfg.role?.(role, n)) return cfg.role(role, n);
    if (role === 'writer') {
      mkdirSync(runFiles(rd).dir + '/write', { recursive: true });
      const man = cfg.manifest ?? [{ target: 'demo/n1', status: 'updated', summary: 's', claims: [] }];
      putIn(runFiles(rd).manifest, JSON.stringify(man));
      if (!cfg.noStaged) { mkdirSync(join(runFiles(rd).stage, 'knowledge/demo'), { recursive: true }); writeFileSync(join(runFiles(rd).stage, 'knowledge/demo/n1.md'), 'x'); }
    }
    if (role === 'drafter') putIn(runFiles(rd).drafts, JSON.stringify(cfg.drafts ?? []));
    return { ok: true, costUsd: cfg.noCost ? undefined : 0.01 };
  };
  const run = (extra = {}) => runDriver(/** @type {Parameters<typeof runDriver>[0]} */ (/** @type {unknown} */ ({ project: 'demo', mode: 'bg', cacheDir, bank: join(cacheDir, '..'), bankJs: '/stub/bank.mjs', spawnImpl, spawnRoleImpl, preflightImpl: async () => cfg.preflight ?? null, ...extra })));
  const status = () => existsSync(runFiles(runDir).status) ? JSON.parse(readFileSync(runFiles(runDir).status, 'utf8')) : null;
  return { cacheDir, cli, roles, run, status, runDir, lockGone: () => !existsSync(join(cacheDir, 'bg.lock')) };
};
/** @param {ReturnType<typeof world>} w */
const subs = w => w.cli.filter(c => c.a[0] === 'curate').map(c => c.a[1]);
/** @param {string[]} [writer] @param {string[]} [drafter] */
const vOut = (writer = [], drafter = []) => [...writer, ...drafter, 'verify failed', JSON.stringify({ writer, drafter, warnings: [] })].join('\n') + '\n';
const W_ERR = "claim id 'a:1:1' missing from writer manifest", D_ERR = 'duplicate draft target rules/demo/r.md';

test('driver: full pipeline reaches ready with counts and roleCosts, lock released', async () => {
  const w = world();
  assert.equal(await w.run(), 0);
  const s = w.status();
  assert.equal(s.state, 'ready');
  assert.deepEqual(s.counts, { drafts: 0, updates: 1 });
  assert.deepEqual(s.roleCosts, { extractor: 0.01, writer: 0.01, drafter: 0.01 });
  assert.equal(s.costUsd, 0.03);
  assert.deepEqual(subs(w), ['prep', 'validate', 'grep', 'inputs', 'repair', 'verify']);
  assert.ok(w.lockGone());
  const ends = readRunEnds(w.cacheDir);
  assert.deepEqual(ends.map(e => [e.state, e.costUsd]), [['ready', 0.03]]);
});

test('driver: a failed run appends one ledger line with step and class', async () => {
  const w = world({ preflight: 'preflight: haiku (role-fast) HTTP 404 x' });
  await w.run();
  const ends = readRunEnds(w.cacheDir);
  assert.deepEqual(ends.map(e => [e.state, e.step, e.class]), [['failed', 'preflight', 'infra']]);
});

test('driver: preflight failure ends failed at preflight with class infra, no prep, no role, lock released', async () => {
  const w = world({ preflight: 'preflight: haiku (role-fast) HTTP 404 model not found' });
  assert.equal(await w.run(), 1);
  assert.deepEqual([subs(w), w.roles.length], [[], 0]);
  const dir = readdirSync(join(w.cacheDir)).find(d => d.endsWith('-prepfail'));
  assert.ok(dir);
  const s = JSON.parse(readFileSync(join(w.cacheDir, dir, 'status.json'), 'utf8'));
  assert.deepEqual([s.state, s.step, s.class], ['failed', 'preflight', 'infra']);
  assert.ok(w.lockGone());
});

test('driver: the prep call takes one batch (--one-batch), never --batch or --latest', async () => {
  const w = world();
  assert.equal(await w.run(), 0);
  const prepHit = w.cli.find(c => c.a[0] === 'curate' && c.a[1] === 'prep');
  assert.ok(prepHit);
  const prep = prepHit.a;
  assert.ok(prep.includes('--one-batch'));
  assert.ok(!prep.includes('--batch') && !prep.includes('--latest') && !prep.includes('--stage'));
});

test('driver: nothing to curate exits 0, no run, lock released, no role spawned', async () => {
  const w = world({ nothing: true });
  assert.equal(await w.run(), 0);
  assert.equal(w.status(), null);
  assert.deepEqual(w.roles, []);
  assert.ok(w.lockGone());
});

test('driver: a noise-only run (units: 0) runs validate and verify only, no role, then ready', async () => {
  const w = world({ units: 0, batches: 0 });
  assert.equal(await w.run(), 0);
  assert.equal(w.status().state, 'ready');
  assert.deepEqual(subs(w), ['prep', 'validate', 'verify']);
  assert.deepEqual(w.roles, []);
  assert.ok(w.lockGone());
});

test('driver: a step CLI exiting non-zero fails with the step and the stderr tail', async () => {
  const w = world({ grepCode: 1, grepErr: 'grep exploded' });
  assert.equal(await w.run(), 1);
  const s = w.status();
  assert.equal(s.state, 'failed');
  assert.equal(s.step, 'grep');
  assert.match(s.error, /grep exploded/);
  assert.ok(w.lockGone());
});

test('driver: prep failure writes a prepfail run dir with failed status step prep', async () => {
  const w = world({ prepCode: 1, prepErr: 'prep exploded' });
  assert.equal(await w.run(), 1);
  const dir = readdirSync(w.cacheDir).find(x => x.endsWith('-demo-prepfail'));
  assert.ok(dir);
  const s = JSON.parse(readFileSync(join(w.cacheDir, dir, 'status.json'), 'utf8'));
  assert.deepEqual([s.state, s.step], ['failed', 'prep']);
  assert.match(s.error, /prep exploded/);
});

test('driver: spawnRole timeout fails the step with error timeout', async () => {
  const w = world({ role: (role) => role === 'extractor' ? { ok: false, code: null, error: 'timeout' } : null });
  assert.equal(await w.run(), 1);
  const s = w.status();
  assert.deepEqual([s.state, s.step], ['failed', 'extract']);
  assert.equal(s.error, 'timeout');
  assert.ok(w.lockGone());
});

test('driver: missing costUsd counts as 0, never NaN', async () => {
  const w = world({ noCost: true });
  assert.equal(await w.run(), 0);
  const s = w.status();
  assert.equal(s.costUsd, 0);
  assert.deepEqual(s.roleCosts, { extractor: 0, writer: 0, drafter: 0 });
});

test('driver: validate failure retries the failed extractor batch once with its error lines', async () => {
  const w = world({ validateCode: 1, validateTimes: 1, validateOut: 'batch-1: bad json\nfailed: 1\n' });
  assert.equal(await w.run(), 0);
  const ex = w.roles.filter(r => r.role === 'extractor');
  assert.equal(ex.length, 2);
  assert.ok(!/^batch-1:/m.test(ex[0].prompt));
  assert.match(ex[1].prompt, /^batch-1: bad json$/m);
  assert.equal(w.status().costUsd, 0.04);
});

test('driver: validate failing twice ends failed at validate', async () => {
  const w = world({ validateCode: 1, validateOut: 'batch-1: bad\nfailed: 1\n' });
  assert.equal(await w.run(), 1);
  assert.equal(w.status().step, 'validate');
  assert.equal(w.roles.filter(r => r.role === 'extractor').length, 2);
});

test('driver: extractor failure gives failed step extract', async () => {
  const w = world({ role: role => role === 'extractor' ? { ok: false, error: 'exit 1' } : null });
  assert.equal(await w.run(), 1);
  assert.equal(w.status().step, 'extract');
});

/** @param {string} f */
const jsonl = f => readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));

test('driver: writer failing verify re-runs once with its error lines and passes; the drafter is untouched', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]) });
  assert.equal(await w.run(), 0);
  const wr = w.roles.filter(r => r.role === 'writer');
  assert.equal(wr.length, 2);
  assert.equal(w.roles.filter(r => r.role === 'drafter').length, 1);
  assert.ok(wr[1].prompt.endsWith(`\n${W_ERR}`), wr[1].prompt.slice(-200));
  assert.deepEqual(subs(w).slice(-4), ['repair', 'verify', 'repair', 'verify']);
  assert.ok(w.cli.filter(c => c.a[1] === 'verify').every(c => c.a.includes('--json')));
});

test('driver: a duplicate draft target re-runs only the drafter once and passes', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([], [D_ERR]) });
  assert.equal(await w.run(), 0);
  assert.equal(w.roles.filter(r => r.role === 'writer').length, 1);
  const dr = w.roles.filter(r => r.role === 'drafter');
  assert.equal(dr.length, 2);
  assert.match(dr[1].prompt, /duplicate draft target rules\/demo\/r\.md$/);
});

test('driver: both roles failing verify each re-run once with only their own error lines', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR], [D_ERR]) });
  assert.equal(await w.run(), 0);
  const [, w2] = w.roles.filter(r => r.role === 'writer'), [, d2] = w.roles.filter(r => r.role === 'drafter');
  assert.ok(w2.prompt.includes(W_ERR) && !w2.prompt.includes(D_ERR));
  assert.ok(d2.prompt.includes(D_ERR) && !d2.prompt.includes(W_ERR));
});

test('driver: a role still failing verify after its retry fails the run at verify; roles.jsonl holds role calls only', async () => {
  const w = world({ verifyCode: 1, verifyOut: vOut([], [D_ERR]) });
  assert.equal(await w.run(), 1);
  const s = w.status();
  assert.deepEqual([s.state, s.step], ['failed', 'verify']);
  assert.equal(s.error, D_ERR);
  assert.equal(w.roles.filter(r => r.role === 'drafter').length, 2);
  assert.equal(w.roles.filter(r => r.role === 'writer').length, 1);
  assert.ok(jsonl(runFiles(w.runDir).roles).every(l => l.role && !l.kind), 'no verify lines in roles.jsonl');
  const F = readFindings(w.runDir);
  assert.deepEqual(F.filter(f => f.severity === 'retry').map(f => [f.step, f.role, f.message]), [['verify', 'drafter', D_ERR]]);
  assert.deepEqual(F.filter(f => f.severity === 'fail').map(f => [f.step, f.message]), [['verify', D_ERR]]);
  assert.ok(w.lockGone());
});

test('driver: roles.jsonl has one line per role call, the re-run writer is attempt 2', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]) });
  assert.equal(await w.run(), 0);
  const L = jsonl(runFiles(w.runDir).roles);
  assert.equal(L.length, w.roles.length);
  assert.deepEqual(L.filter(l => l.role === 'writer').map(l => l.attempt), [1, 2]);
  assert.deepEqual(L.filter(l => l.role === 'drafter').map(l => l.attempt), [1]);
  const l = L.find(x => x.role === 'writer' && x.attempt === 2);
  assert.equal(l.step, 'verify'); assert.equal(l.ok, true); assert.equal(l.costUsd, 0.01);
  assert.ok(!('error' in l));
  assert.equal(typeof l.durationMs, 'number'); assert.equal(typeof l.at, 'number');
});

test('driver: each role call gets a saveTo role-<role>-<attempt>.json in the run dir; roles.jsonl lines carry model and effort', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]) });
  assert.equal(await w.run(), 0);
  /** @param {string} role @param {number} i */
  const save = (role, i) => w.roles.filter(r => r.role === role)[i].saveTo;
  assert.equal(save('extractor', 0), runFiles(realpathSync(w.runDir)).roleSave('extractor', 1));
  assert.equal(save('writer', 0), runFiles(realpathSync(w.runDir)).roleSave('writer', 1));
  assert.equal(save('writer', 1), runFiles(realpathSync(w.runDir)).roleSave('writer', 2));
  const L = jsonl(runFiles(w.runDir).roles).filter(l => !l.kind);
  assert.equal(L.find(l => l.role === 'writer').model, ROLES.writer.model);
  assert.equal(L.find(l => l.role === 'writer').effort, 'low');
  assert.equal(L.find(l => l.role === 'extractor').model, ROLES.extractor.model);
  assert.equal(L.find(l => l.role === 'extractor').effort, 'low');
});

test('driver: roles.jsonl logs system init model from role transcript and falls back to configured model when missing', async () => {
  const w = world();
  /** @param {Parameters<typeof spawnRole>[0]} opts */
  const spawnRoleImpl = opts => spawnRole({
    ...opts,
    spawnImpl: /** @type {typeof import('node:child_process').spawn} */ (/** @type {unknown} */ (() => {
      const base = new EventEmitter();
      const c = /** @type {import('node:child_process').ChildProcessWithoutNullStreams} */ (/** @type {unknown} */ (Object.assign(base, {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill: () => base.emit('close', null),
      })));
      setImmediate(() => {
        if (opts.role === 'writer') {
          mkdirSync(join(opts.runDir, 'write'), { recursive: true });
          putIn(runFiles(opts.runDir).manifest, JSON.stringify([{ target: 'demo/n1', status: 'updated', summary: 's', claims: [] }]));
          mkdirSync(join(runFiles(opts.runDir).stage, 'knowledge/demo'), { recursive: true });
          writeFileSync(join(runFiles(opts.runDir).stage, 'knowledge/demo/n1.md'), 'x');
        } else if (opts.role === 'drafter') {
          putIn(runFiles(opts.runDir).drafts, JSON.stringify([]));
        } else if (opts.out) {
          putIn(opts.out, JSON.stringify([]));
        }
        const events = [
          ...(opts.role === 'writer' ? [{ type: 'system', subtype: 'init', model: 'role-strong[1m]' }] : []),
          { type: 'result', is_error: false, subtype: 'success', total_cost_usd: 0.01 },
        ];
        c.stdout.emit('data', events.map(e => JSON.stringify(e)).join('\n') + '\n');
        c.emit('close', 0);
      });
      return c;
    })),
  });
  assert.equal(await w.run({ spawnRoleImpl }), 0);
  const L = jsonl(runFiles(w.runDir).roles);
  assert.equal(L.find(l => l.role === 'writer').model, 'role-strong[1m]');
  assert.equal(L.find(l => l.role === 'writer').effort, 'low');
  assert.equal(L.find(l => l.role === 'drafter').model, ROLES.drafter.model);
  assert.equal(L.find(l => l.role === 'drafter').effort, null);
});

test('driver: a failed verify leaves one retry finding per failing role with its error lines, none in roles.jsonl', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR], ['bad draft entry 2']) });
  assert.equal(await w.run(), 0);
  assert.ok(!jsonl(runFiles(w.runDir).roles).some(l => l.kind === 'verify'));
  const R = readFindings(w.runDir).filter(f => f.severity === 'retry');
  assert.deepEqual(R.map(f => [f.step, f.role, f.message]).sort(), [['verify', 'drafter', 'bad draft entry 2'], ['verify', 'writer', W_ERR]]);
  assert.ok(R.every(f => typeof f.at === 'number'));
});

test('driver: a failing role leaves its error in roles.jsonl and status.json', async () => {
  const w = world({ role: role => role === 'writer' ? { ok: false, code: 1, error: 'error_max_budget_usd', costUsd: 0.4 } : null });
  assert.equal(await w.run(), 1);
  const l = jsonl(runFiles(w.runDir).roles).find(x => x.role === 'writer');
  assert.equal(l.ok, false); assert.equal(l.code, 1); assert.equal(l.error, 'error_max_budget_usd'); assert.equal(l.costUsd, 0.4); assert.equal(l.step, 'write');
  assert.equal(w.status().error, 'error_max_budget_usd');
});

test('driver: status names the role and attempt while a call runs', async () => {
  /** @type {Array<[string, number, string]>} */
  const seen = [];
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]), role: (role) => { const s = w.status(); if (role === 'writer') seen.push([s.role, s.attempt, s.step]); return null; } });
  assert.equal(await w.run(), 0);
  assert.deepEqual(seen, [['writer', 1, 'write'], ['writer', 2, 'verify']]);
});

test('driver: a failed repair fails verify with its reason and never runs verify', async () => {
  const w = world({ repairCode: 2, repairErr: 'usage: bank.mjs curate prep\n' });
  assert.equal(await w.run(), 1);
  const s = w.status();
  assert.deepEqual([s.state, s.step], ['failed', 'verify']);
  assert.match(s.error, /^repair failed: usage: bank\.mjs curate prep/);
  assert.ok(!subs(w).includes('verify'), subs(w).join(','));
});

test('driver: a repair failing before the second verify fails the step', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]), repairCode: 1, repairAfter: 1, repairErr: 'boom\n' });
  assert.equal(await w.run(), 1);
  assert.match(w.status().error, /^repair failed: boom/);
  assert.deepEqual(subs(w).filter(x => x === 'repair' || x === 'verify'), ['repair', 'verify', 'repair']);
});

test('driver: a verify exit without a result line fails at verify with its output', async () => {
  const w = world({ verifyCode: 1, verifyOut: 'bank: curate verify: run predates verify; rerun curate prep\n' });
  assert.equal(await w.run(), 1);
  assert.deepEqual([w.status().step, w.roles.filter(r => r.role !== 'extractor').length], ['verify', 2]);
  assert.match(w.status().error, /run predates verify/);
});

test('driver: writer prompt carries stage=<runDir>/stage and every prompt the stub context output', async () => {
  const w = world();
  await w.run();
  const wr = w.roles.find(r => r.role === 'writer');
  assert.ok(wr);
  assert.ok(wr.prompt.split('\n').includes(`stage=${w.runDir}/write/stage`));
  assert.ok(wr.prompt.split('\n').includes(`out=${w.runDir}/write/manifest.json`));
  for (const r of w.roles) assert.match(r.prompt, new RegExp(`^CTX-${r.role}$`, 'm'));
  const dr = w.roles.find(r => r.role === 'drafter');
  assert.ok(dr);
  assert.match(dr.prompt, /^decisions_skill=/m);
});

test('driver: failing context agent fails the step before any role call', async () => {
  const w = world({ ctx: 'fail' });
  assert.equal(await w.run(), 1);
  assert.equal(w.status().step, 'extract');
  assert.deepEqual(w.roles, []);
});

test('driver: fg mode passes --manual to prep, bg does not; skipSession reaches prep', async () => {
  const fg = world();
  fg.cli.length = 0;
  rmLock(fg);
  assert.equal(await fg.run({ mode: 'fg', skipSession: 'abcdef12' }), 0);
  const prepHit = fg.cli.find(c => c.a[1] === 'prep');
  assert.ok(prepHit);
  const prep = prepHit.a;
  assert.ok(prep.includes('--manual') && prep.includes('--json'));
  assert.equal(prep[prep.indexOf('--skip-session') + 1], 'abcdef12');
  assert.equal(fg.status().manual, true);
  assert.ok(fg.lockGone());
  const bg = world();
  await bg.run();
  const p2Hit = bg.cli.find(c => c.a[1] === 'prep');
  assert.ok(p2Hit);
  const p2 = p2Hit.a;
  assert.ok(!p2.includes('--manual') && !p2.includes('--skip-session'));
});
/** @param {ReturnType<typeof world>} w */
const rmLock = w => { releaseLock(w.cacheDir, lockToken(w.cacheDir)); };

test('driver: fg mode with a held lock returns 1 and keeps the lock', async () => {
  const w = world();
  assert.equal(await w.run({ mode: 'fg' }), 1);
  assert.deepEqual(w.cli, []);
  assert.ok(!w.lockGone());
});

test('driver: fg mode refuses with locked message when a running open run exists for the project', async () => {
  const w = world();
  rmLock(w);
  const openDir = join(w.cacheDir, '20260101-000000-demo');
  mkdirSync(openDir, { recursive: true });
  writeFileSync(join(openDir, 'units.json'), JSON.stringify({ project: 'demo', batch: 1, units: [] }));
  putIn(runFiles(openDir).status, JSON.stringify({ state: 'running', project: 'demo', at: Date.now() }));
  /** @type {string[]} */
  const errs = [];
  const origErr = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  let code;
  try { code = await w.run({ mode: 'fg' }); } finally { console.error = origErr; }
  assert.equal(code, 1);
  assert.ok(errs.some(e => e.includes('bank: curate: locked (another run holds the lock)')), `expected locked message, got: ${errs.join('; ')}`);
  assert.deepEqual(w.cli, []);
});

test('driver: live run refreshes bg.lock mtime on running status updates', async () => {
  let seenMtime = 0;
  const oldMs = Date.now() - 2 * 36e5;
  const w = world({
    role: () => {
      seenMtime = statSync(join(w.cacheDir, 'bg.lock')).mtimeMs;
      return null;
    },
  });
  utimesSync(join(w.cacheDir, 'bg.lock'), oldMs / 1000, oldMs / 1000);
  const before = statSync(join(w.cacheDir, 'bg.lock')).mtimeMs;
  assert.equal(await w.run(), 0);
  assert.ok(seenMtime > before, `expected bg.lock mtime (${seenMtime}) to advance past ${before}`);
});

test('driver: RUN_FAILED_AFTER_MS exceeds the worst-case run (every stage respawned once, one extractor batch)', () => {
  /** @param {keyof typeof ROLES} r */
  const t = r => ROLES[r].timeoutMs;
  const waves = 1;
  const worst = t('extractor') * waves * 2 + t('writer') * 2 + t('drafter') * 2 + 8 * CLI_TIMEOUT_MS;
  assert.ok(RUN_FAILED_AFTER_MS > worst, `${RUN_FAILED_AFTER_MS} <= ${worst}`);
});

test('takeReady: newest ready run of the project', () => {
  const dir = tmp();
  /** @param {string} run @param {string} state @param {string} project */
  const mk = (run, state, project) => { mkdirSync(join(dir, run)); writeFileSync(join(dir, run, 'status.json'), JSON.stringify({ state, project, at: Date.now() })); };
  mk('20260101-000000-a', 'ready', 'a'); mk('20260102-000000-a', 'ready', 'a'); mk('20260103-000000-a', 'failed', 'a'); mk('20260104-000000-b', 'ready', 'b');
  const rA = takeReady(dir, 'a');
  assert.ok(rA);
  assert.equal(rA.run, '20260102-000000-a');
  assert.equal(takeReady(dir, 'c'), null);
  const rAny = takeReady(dir, undefined);
  assert.ok(rAny);
  assert.equal(rAny.run, '20260104-000000-b');
  assert.equal(takeReady(tmp()), null);
});

test('driver: role prompts and runDir carry realpaths when the bank is reached through a symlink', async () => {
  const w = world();
  const link = join(tmp(), 'link');
  symlinkSync(join(w.cacheDir, '..'), link);
  assert.equal(await w.run({ bank: link }), 0);
  const real = realpathSync(link);
  assert.ok(w.roles.length > 0);
  for (const r of w.roles) assert.ok(r.prompt.includes(`bank=${real}`) && !r.prompt.includes(`bank=${link}`), r.prompt.slice(0, 120));
});

test('driver: each role call gets its output path', async () => {
  const w = world();
  assert.equal(await w.run(), 0);
  const ex = w.roles.find(r => r.role === 'extractor');
  assert.ok(ex?.out?.endsWith('extract/batch-1.json'), ex?.out);
  const wr = w.roles.find(r => r.role === 'writer');
  assert.ok(wr?.out?.endsWith('write/manifest.json'), wr?.out);
  const dr = w.roles.find(r => r.role === 'drafter');
  assert.ok(dr?.out?.endsWith('draft/drafts.json'), dr?.out);
});

test('driver: extractor output failure retries the batch once with the diagnostic, then validate passes', async () => {
  const w = world({ noOut: (r, n) => r === 'extractor' && n === 1 });
  assert.equal(await w.run(), 0);
  const ex = w.roles.filter(r => r.role === 'extractor');
  assert.equal(ex.length, 2);
  assert.match(ex[1].prompt, /output .*batch-1\.json: missing; result: r/);
  assert.equal(w.status().state, 'ready');
});

test('driver: an extractor batch retried for output is not retried again by validate', async () => {
  const w = world({ noOut: (r, n) => r === 'extractor' && n === 1, validateCode: 1, validateOut: 'batch-1: bad\nfailed: 1\n' });
  assert.equal(await w.run(), 1);
  assert.equal(w.status().step, 'validate');
  assert.equal(w.roles.filter(r => r.role === 'extractor').length, 2);
});

test('driver: output failing twice stops at extract', async () => {
  const w = world({ noOut: r => r === 'extractor' });
  assert.equal(await w.run(), 1);
  assert.equal(w.status().step, 'extract');
  assert.equal(w.roles.filter(r => r.role === 'extractor').length, 2);
});

test('driver: a writer with no output goes straight to its one retry with the output error; the drafter is not re-run', async () => {
  const w = world({ noOut: (r, n) => r === 'writer' && n === 1 });
  assert.equal(await w.run(), 0);
  const wr = w.roles.filter(r => r.role === 'writer');
  assert.equal(wr.length, 2);
  assert.match(wr[1].prompt, /output .*write\/manifest\.json: missing; result: r$/);
  assert.equal(w.roles.filter(r => r.role === 'drafter').length, 1);
  assert.equal(w.status().state, 'ready');
});

test('driver: verify crashing with no result fails the run at verify without the paid role retry, even with a role output error', async () => {
  const w = world({ noOut: (r, n) => r === 'drafter' && n === 1, verifyCode: 1, verifyTimes: 1, verifyOut: '', verifyErr: 'bank: curate verify: crashed\n' });
  assert.equal(await w.run(), 1);
  assert.equal(w.roles.filter(r => r.role === 'drafter').length, 1);
  assert.deepEqual([w.status().step, w.status().error], ['verify', 'bank: curate verify: crashed']);
});

test('driver: a verify retry accepts the output file the first attempt left (no stale failure when only other files needed fixing)', async () => {
  const w = world({ verifyCode: 1, verifyOut: vOut([], [D_ERR]) });
  await w.run();
  const dr = w.roles.filter(r => r.role === 'drafter');
  assert.deepEqual(dr.map(r => r.fresh), [undefined, false]);
});

test('driver: drafter output failing twice stops at verify after one retry', async () => {
  const w = world({ noOut: r => r === 'drafter' });
  assert.equal(await w.run(), 1);
  assert.deepEqual([w.status().step, w.roles.filter(r => r.role === 'drafter').length], ['verify', 2]);
  assert.match(w.status().error, /output .*drafts\.json: missing/);
});

test('driver: a role call that fails outright (no output error) fails its step with no retry', async () => {
  const w = world({ role: role => role === 'drafter' ? { ok: false, code: 1, error: 'exit 1' } : null });
  assert.equal(await w.run(), 1);
  assert.deepEqual([w.status().step, w.roles.filter(r => r.role === 'drafter').length], ['draft', 1]);
});

test('driver: a drafter call killed as stuck after its output error is retried once, and the run reaches ready', async () => {
  const stuck = { ok: false, code: null, error: 'stuck: 5 failed calls in a row: Read {}', stuck: true, costUnknown: true };
  const w = world({ noOut: (r, n) => r === 'drafter' && n === 1, role: (r, n) => r === 'drafter' && n === 2 ? stuck : null });
  assert.equal(await w.run(), 0);
  assert.deepEqual(w.roles.filter(r => r.role === 'drafter').map(r => r.saveTo.split('/').pop()), ['role-drafter-1.json', 'role-drafter-2.json', 'role-drafter-3.json']);
  assert.equal(w.status().state, 'ready');
});

test('driver: a drafter killed as stuck twice fails the run at draft with class timeout in status and ledger', async () => {
  const stuck = { ok: false, code: null, error: 'stuck: 5 failed calls in a row: Read {}', stuck: true, costUnknown: true };
  const w = world({ role: r => r === 'drafter' ? stuck : null });
  assert.equal(await w.run(), 1);
  const s = w.status();
  assert.deepEqual([s.state, s.step, s.class], ['failed', 'draft', 'timeout']);
  assert.deepEqual(readRunEnds(w.cacheDir).map(e => [e.state, e.step, e.class]), [['failed', 'draft', 'timeout']]);
});

/** @param {ReturnType<typeof world>} w @param {{ roles?: unknown[], batch?: boolean }} [opts] */
const failedRun = (w, { roles = [], batch = true } = {}) => {
  mkdirSync(w.runDir, { recursive: true });
  const f = join(w.runDir, 'log-a.md');
  writeFileSync(join(w.runDir, 'units.json'), JSON.stringify({ project: 'demo', run: '20260101-000000-demo', batch: null, batches: [[0]], units: [{ log: 'a.md', stub: null }], noise: [], started: Date.now() }));
  putIn(runFiles(w.runDir).status, JSON.stringify({ state: 'failed', project: 'demo', step: 'draft', error: 'timeout', run: '20260101-000000-demo', at: Date.now() }));
  if (batch) putIn(runFiles(w.runDir).extractOut(1), '[]');
  putIn(runFiles(w.runDir).roles, roles.map(r => JSON.stringify(r)).join('\n') + '\n');
  return f;
};
/** @param {string} role @param {number} attempt @param {boolean} ok */
const R = (role, attempt, ok, costUsd = 0.5) => ({ role, attempt, step: 'x', ok, costUsd });

test('driver resume: finished roles are not re-asked; the failed role runs with the next attempt number; costs carry over', async () => {
  const w = world();
  failedRun(w, { roles: [R('extractor', 1, true), R('writer', 1, true), R('drafter', 1, false)] });
  assert.equal(await w.run({ resume: '20260101-000000-demo' }), 0);
  assert.deepEqual(w.roles.map(r => r.role), ['drafter']);
  assert.match(w.roles[0].saveTo, /role-drafter-2\.json$/);
  const s = w.status();
  assert.equal(s.state, 'ready');
  assert.deepEqual(s.roleCosts, { extractor: 0.5, writer: 0.5, drafter: 0.51 });
  assert.ok(!subs(w).includes('prep'));
});

test('driver resume: a unit log changed since prep does not block the resume', async () => {
  const w = world();
  failedRun(w, { roles: [R('extractor', 1, true), R('writer', 1, true), R('drafter', 1, false)] });
  const u = JSON.parse(readFileSync(join(w.runDir, 'units.json'), 'utf8'));
  writeFileSync(join(w.runDir, 'units.json'), JSON.stringify({ ...u, files: { 'gone.md': 'x' } }));
  assert.equal(await w.run({ resume: '20260101-000000-demo' }), 0);
  assert.equal(w.status().state, 'ready');
  assert.deepEqual(w.roles.map(r => r.role), ['drafter']);
});

test('driver resume: a missing batch output re-asks the extractor only', async () => {
  const w = world();
  failedRun(w, { batch: false, roles: [R('extractor', 1, false)] });
  assert.equal(await w.run({ resume: '20260101-000000-demo' }), 0);
  assert.deepEqual(w.roles.map(r => r.role), ['extractor', 'writer', 'drafter']);
});

test('driver resume: refuses a run that is not failed or belongs to another project', async () => {
  /** @type {Array<[(d: string) => void, RegExp]>} */
  const cases = [
    [(d) => putIn(runFiles(d).status, JSON.stringify({ state: 'ready', project: 'demo', at: Date.now() })), /only a failed run resumes/],
    [(d) => putIn(runFiles(d).status, JSON.stringify({ state: 'failed', project: 'other', at: Date.now() })), /belongs to other/],
  ];
  for (const [mut, msg] of cases) {
    const w = world();
    failedRun(w);
    mut(w.runDir);
    /** @type {unknown[]} */
    const errs = [];
    const e = console.error;
    console.error = m => errs.push(m);
    try { assert.equal(await w.run({ resume: '20260101-000000-demo' }), 1); } finally { console.error = e; }
    assert.match(errs.join('\n'), msg);
    assert.equal(w.roles.length, 0);
    assert.ok(w.lockGone());
  }
});

test('driver resume: an unknown run id refuses without spawning anything', async () => {
  const w = world();
  const e = console.error; console.error = () => {};
  try { assert.equal(await w.run({ resume: '20260101-000000-nope' }), 1); } finally { console.error = e; }
  assert.deepEqual([w.roles.length, subs(w)], [0, []]);
});

test('driver resume: an unknown run id refuses before preflight and writes no -prepfail run', async () => {
  const w = world({ preflight: 'router down' });
  const e = console.error; console.error = () => {};
  try { assert.equal(await w.run({ resume: '20260101-000000-nope' }), 1); } finally { console.error = e; }
  assert.deepEqual(readdirSync(w.cacheDir).filter(n => n.endsWith('-prepfail')), []);
});

test('driver: a role call that times out is retried once; the second call passes and both costs count (E1)', async () => {
  const w = world({ role: (role, n) => role === 'extractor' && n === 1 ? { ok: false, code: null, error: 'timeout', costUsd: 0.5 } : null });
  assert.equal(await w.run(), 0);
  assert.deepEqual(w.roles.filter(r => r.role === 'extractor').map(r => r.saveTo.split('/').pop()), ['role-extractor-1.json', 'role-extractor-2.json']);
  assert.equal(w.status().roleCosts.extractor, 0.51);
});

test('driver: writer and drafter timeouts are each retried once; a second timeout fails the step (E1; cost mocked)', async () => {
  const w = world({ role: (role, n) => role === 'writer' && n <= 1 ? { ok: false, code: null, error: 'timeout' } : role === 'drafter' ? { ok: false, code: null, error: 'timeout', costUsd: 0.3 } : null });
  assert.equal(await w.run(), 1);
  assert.equal(w.roles.filter(r => r.role === 'writer').length, 2);
  assert.equal(w.roles.filter(r => r.role === 'drafter').length, 2);
  const s = w.status();
  assert.deepEqual([s.state, s.step, s.error], ['failed', 'draft', 'timeout']);
  assert.equal(s.costUsd, 0.62);
});

test('driver: a timed-out call is counted as unknown cost, never 0, in status.json, roles.jsonl and the ledger (W1)', async () => {
  const w = world({ role: (role, n) => role === 'extractor' && n === 1 ? { ok: false, code: null, error: 'timeout', costUnknown: true } : null });
  assert.equal(await w.run(), 0);
  const s = w.status();
  assert.deepEqual([s.costUsd, s.costUnknown], [0.03, 1]);
  assert.deepEqual(readRunEnds(w.cacheDir).map(e => [e.state, e.costUsd, e.costUnknown]), [['ready', 0.03, 1]]);
  const lines = readFileSync(runFiles(w.runDir).roles, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  assert.deepEqual(lines.map(l => [l.role, l.costUnknown === true]), [['extractor', true], ['extractor', false], ['writer', false], ['drafter', false]]);
});

test('driver: two timeouts of one role fail the run with both calls counted unknown (W1)', async () => {
  const w = world({ role: role => role === 'extractor' ? { ok: false, code: null, error: 'timeout', costUnknown: true } : null });
  assert.equal(await w.run(), 1);
  assert.deepEqual([w.status().costUsd, w.status().costUnknown], [0, 2]);
  assert.deepEqual(readRunEnds(w.cacheDir).map(e => [e.state, e.costUnknown]), [['failed', 2]]);
});

test('driver: a clean run records costUnknown 0 (W1)', async () => {
  const w = world();
  assert.equal(await w.run(), 0);
  assert.equal(w.status().costUnknown, 0);
  assert.equal(readRunEnds(w.cacheDir)[0].costUnknown, 0);
});

test('driver resume: unknown-cost calls of the failed run carry over (W1)', async () => {
  const w = world();
  failedRun(w, { roles: [R('extractor', 1, true), R('writer', 1, true), { role: 'drafter', attempt: 1, step: 'x', ok: false, costUnknown: true }] });
  assert.equal(await w.run({ resume: '20260101-000000-demo' }), 0);
  assert.equal(w.status().costUnknown, 1);
  assert.equal(readRunEnds(w.cacheDir)[0].costUnknown, 0);
});

test('driver: extractor prompt lists the existing projects (knowledge/ and work/ folders, not global)', async () => {
  const w = world();
  const bank = join(w.cacheDir, '..');
  for (const d of ['knowledge/global', 'knowledge/alpha', 'work/beta', 'work/alpha']) mkdirSync(join(bank, d), { recursive: true });
  await w.run({ bank });
  const ex = w.roles.find(r => r.role === 'extractor');
  assert.ok(ex);
  assert.ok(ex.prompt.split('\n').includes('projects=alpha,beta'), ex.prompt);
});

test('findings: an extractor re-asked after a bad output is one retry line with the output error', async () => {
  const w = world({ noOut: (r, n) => r === 'extractor' && n === 1 });
  assert.equal(await w.run(), 0);
  const R = readFindings(w.runDir).filter(f => f.severity === 'retry');
  assert.deepEqual(R.map(f => [f.step, f.role]), [['extract', 'extractor']]);
  assert.match(R[0].message, /^output .*: missing; result: r$/);
});

test('findings: an extractor re-asked after validate is one retry line with the batch error lines', async () => {
  const w = world({ validateCode: 1, validateTimes: 1, validateOut: 'batch-1: bad json\nfailed: 1\n' });
  assert.equal(await w.run(), 0);
  const R = readFindings(w.runDir).filter(f => f.severity === 'retry');
  assert.deepEqual(R.map(f => [f.step, f.role, f.message]), [['validate', 'extractor', 'batch-1: bad json']]);
});

test('findings: a timed-out role call is one timeout line with role and attempt, its re-ask a retry line', async () => {
  const w = world({ role: (role, n) => role === 'extractor' && n === 1 ? { ok: false, code: null, error: 'timeout', costUnknown: true } : null });
  assert.equal(await w.run(), 0);
  const F = readFindings(w.runDir);
  assert.deepEqual(F.filter(f => f.severity === 'timeout').map(f => [f.step, f.role, f.attempt]), [['extract', 'extractor', 1]]);
  assert.deepEqual(F.filter(f => f.severity === 'retry').map(f => [f.step, f.role, f.message]), [['extract', 'extractor', 'timeout']]);
});

test('findings: a writer re-asked after verify is one retry line per role; a passing run has no fail line', async () => {
  const w = world({ verifyCode: 1, verifyTimes: 1, verifyOut: vOut([W_ERR]) });
  assert.equal(await w.run(), 0);
  const F = readFindings(w.runDir);
  assert.deepEqual(F.filter(f => f.severity === 'retry').map(f => [f.step, f.role, f.message]), [['verify', 'writer', W_ERR]]);
  assert.ok(!F.some(f => f.severity === 'fail'));
});

test('findings: the run failure is one fail line with its step and error', async () => {
  const w = world({ grepCode: 1, grepErr: 'grep boom' });
  assert.equal(await w.run(), 1);
  assert.deepEqual(readFindings(w.runDir).filter(f => f.severity === 'fail').map(f => [f.step, f.message]), [['grep', 'grep boom']]);
});

test('findings: an unwritable findings path leaves the run result unchanged', async () => {
  /** @type {Array<[WorldCfg, number, string]>} */
  const cases = [[{}, 0, 'ready'], [{ grepCode: 1, grepErr: 'grep boom' }, 1, 'failed']];
  for (const [cfg, code, state] of cases) {
    const w = world(cfg);
    mkdirSync(runFiles(w.runDir).findings, { recursive: true });
    assert.equal(await w.run(), code);
    assert.equal(w.status().state, state);
    assert.deepEqual(readFindings(w.runDir), []);
  }
});

const cliTestTimeoutMs = () => {
  const n = Number(process.env.BANK_CURATE_TEST_CLI_MS ?? '5000');
  return Number.isInteger(n) && n > 0 ? n : 5000;
};

test('driver: a step CLI exceeding cliTimeoutMs fails at that step with class timeout and can resume', async () => {
  const bank = tmp(), cacheDir = join(bank, '.cache/curate'), runDir = join(cacheDir, '20260101-000000-demo');
  mkdirSync(cacheDir, { recursive: true });
  takeLock(cacheDir);
  const slowFlag = join(tmp(), 'slow-grep');
  writeFileSync(slowFlag, '1');
  const fakeBankJs = join(tmp(), 'fake-bank.mjs');
  writeFileSync(fakeBankJs, [
    "import { mkdirSync, writeFileSync, existsSync } from 'node:fs';",
    "import { join } from 'node:path';",
    `const runDir = ${JSON.stringify(runDir)}, slowFlag = ${JSON.stringify(slowFlag)};`,
    'const a = process.argv.slice(2);',
    "if (a[0] === 'context') { console.log('CTX-' + a[2]); process.exit(0); }",
    "if (a[1] === 'prep') {",
    '  mkdirSync(runDir, { recursive: true });',
    "  writeFileSync(join(runDir, 'units.json'), JSON.stringify({ project: 'demo', batch: null, batches: [[0]], units: [{ log: 'a.md', stub: null }], noise: [], started: Date.now() }));",
    "  writeFileSync(join(runDir, 'status.json'), JSON.stringify({ state: 'running', project: 'demo', at: Date.now() }));",
    "  console.log(JSON.stringify({ run: '20260101-000000-demo', dir: runDir, units: 1, batches: 1 }));",
    '  process.exit(0);',
    '}',
    "if (a[1] === 'grep' && existsSync(slowFlag)) { setInterval(() => {}, 1000); }",
    "else if (a[1] === 'verify') { console.log(JSON.stringify({ writer: [], drafter: [], warnings: [] })); }",
    "else { process.exit(0); }",
  ].join('\n'));
  /** @param {{ role: string, runDir: string }} opts */
  const spawnRoleImpl = async ({ role, runDir: rd }) => {
    if (role === 'writer') {
      putIn(runFiles(rd).manifest, JSON.stringify([{ target: 'demo/n1', status: 'updated', summary: 's', claims: [] }]));
      putIn(join(runFiles(rd).stage, 'knowledge/demo/n1.md'), 'x');
    }
    if (role === 'drafter') putIn(runFiles(rd).drafts, '[]');
    return { ok: true, costUsd: 0.01 };
  };
  const timeoutMs = cliTestTimeoutMs();
  const rc1 = await runDriver(/** @type {Parameters<typeof runDriver>[0]} */ (/** @type {unknown} */ ({ project: 'demo', mode: 'bg', cacheDir, bank, bankJs: fakeBankJs, cliTimeoutMs: timeoutMs, spawnRoleImpl, preflightImpl: async () => null })));
  assert.equal(rc1, 1);
  const st1 = JSON.parse(readFileSync(runFiles(runDir).status, 'utf8'));
  assert.deepEqual([st1.state, st1.step, st1.error, st1.class], ['failed', 'grep', 'timeout', 'timeout']);
  assert.deepEqual(readRunEnds(cacheDir).map(e => [e.state, e.step, e.class]), [['failed', 'grep', 'timeout']]);

  rmSync(slowFlag);
  takeLock(cacheDir);
  const rc2 = await runDriver(/** @type {Parameters<typeof runDriver>[0]} */ (/** @type {unknown} */ ({ project: 'demo', mode: 'bg', cacheDir, bank, bankJs: fakeBankJs, cliTimeoutMs: Math.max(timeoutMs, 5000), spawnRoleImpl, preflightImpl: async () => null, resume: '20260101-000000-demo' })));
  assert.equal(rc2, 0);
  assert.equal(JSON.parse(readFileSync(runFiles(runDir).status, 'utf8')).state, 'ready');
});

test('driver: backend=agy runs preflight (a listing failure ends failed at preflight) and logs agy models with null effort in roles.jsonl', async () => {
  const prevBackend = process.env.BANK_CURATE_BACKEND;
  const prevUrl = process.env.NINEROUTER_URL;
  const prevKey = process.env.NINEROUTER_KEY;
  try {
    process.env.BANK_CURATE_BACKEND = 'agy';
    process.env.NINEROUTER_URL = 'http://127.0.0.1:1';
    process.env.NINEROUTER_KEY = 'dead-key';
    const bad = world({ preflight: 'preflight: agy model x not listed' });
    assert.equal(await bad.run(), 1);
    const dir = readdirSync(bad.cacheDir).find(d => d.endsWith('-prepfail'));
    assert.ok(dir);
    const st = JSON.parse(readFileSync(join(bad.cacheDir, dir, 'status.json'), 'utf8'));
    assert.deepEqual([st.state, st.step], ['failed', 'preflight']);
    const w = world();
    assert.equal(await w.run(), 0);
    const L = jsonl(runFiles(w.runDir).roles).filter(l => !l.kind);
    assert.equal(L.find(l => l.role === 'extractor').model, cfg('curate.agy_extractor_model'));
    assert.equal(L.find(l => l.role === 'extractor').effort, null);
    assert.equal(L.find(l => l.role === 'writer').model, cfg('curate.agy_writer_model'));
    assert.equal(L.find(l => l.role === 'writer').effort, null);
    assert.equal(L.find(l => l.role === 'drafter').model, cfg('curate.agy_drafter_model'));
    assert.equal(L.find(l => l.role === 'drafter').effort, null);
  } finally {
    if (prevBackend === undefined) delete process.env.BANK_CURATE_BACKEND;
    else process.env.BANK_CURATE_BACKEND = prevBackend;
    if (prevUrl === undefined) delete process.env.NINEROUTER_URL;
    else process.env.NINEROUTER_URL = prevUrl;
    if (prevKey === undefined) delete process.env.NINEROUTER_KEY;
    else process.env.NINEROUTER_KEY = prevKey;
  }
});
