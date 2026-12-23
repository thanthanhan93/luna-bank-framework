import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { prepBank, putIn, spawnBank, mkbank, put, g, LOG } from '../../testkit.mjs';
import { runDriver } from './driver.mjs';
import { status } from './drive.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { readRunEnds } from '../../entity/run-state.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { takeLock } from '../../infra/lock.mjs';

const A = '2026-01-01-0100-a.md';
const fact = (line = 8, o = {}) => ({ line, section: 'Lessons', claim: 'a lesson', label: 'lesson', scope: 'p', ...o });
/** @param {string} f */
const readJ = f => JSON.parse(readFileSync(f, 'utf8'));

/**
 * @typedef {{
 *   extractor?: (ls: string[]) => unknown,
 *   drafter?: (F: ReturnType<typeof runFiles>) => unknown,
 * }} DriveRoles
 */

/** @param {DriveRoles} [roles] @param {{ bank?: () => string, pre?: (b: string) => void, resume?: string }} [opts] */
async function drive(roles = {}, opts = {}) {
  const b = opts.bank ? opts.bank() : prepBank(), cacheDir = curateDir(b);
  if (opts.pre) opts.pre(b);
  takeLock(cacheDir);
  /** @type {string[]} */
  const cli = [];
  /** @param {string} cmd @param {string[]} args @param {{ env?: NodeJS.ProcessEnv, cwd?: string }} spawnOpts */
  const spawnImpl = (cmd, args, spawnOpts) => {
    if (args[1] === 'context') { cli.push('context'); return { status: 0, stdout: 'CTX\n', stderr: '' }; }
    cli.push(args[2]);
    return spawnBank(args.slice(1), { env: { ...spawnOpts.env, MEMORY_BANK: b }, cwd: spawnOpts.cwd });
  };
  /** @type {string | undefined} */
  let dir;
  let roleCalls = 0;
  /** @param {{ role: 'extractor' | 'drafter', runDir: string, out: string }} roleOpts */
  const spawnRoleImpl = async ({ role, runDir, out }) => {
    dir = runDir;
    roleCalls++;
    const F = runFiles(runDir);
    let v;
    if (role === 'extractor') {
      const u = readJ(F.units);
      const logs = u.batches[0].map((/** @type {number} */ i) => u.units[i].log);
      v = (roles.extractor ?? ((/** @type {string[]} */ ls) => Object.fromEntries(ls.map(l => [l, [fact()]]))))(logs);
    } else v = (roles[role] ?? (() => []))(F);
    putIn(out, JSON.stringify(v));
    return { ok: true, costUsd: 0 };
  };
  const code = await runDriver(/** @type {Parameters<typeof runDriver>[0]} */ (/** @type {unknown} */ ({ project: 'p', mode: 'bg', cacheDir, bank: b, spawnImpl, spawnRoleImpl, preflightImpl: async () => null, resume: opts.resume })));
  const runDirPath = dir ?? (opts.resume ? join(cacheDir, opts.resume) : undefined);
  assert.ok(runDirPath);
  const status = readJ(runFiles(runDirPath).status);
  return { b, id: basename(runDirPath), code, status, F: runFiles(runDirPath), findings: readFindings(runDirPath), cli, roleCalls };
}

/** @param {ReturnType<typeof runFiles>} F */
const lessonA = F => readJ(F.claimsLesson).find((/** @type {{ log: string, id: string }} */ c) => c.log === A).id;

test('driver final: only omission errors left after the retry: run closes cleanly, findings carry class omission', async () => {
  const r = await drive();
  assert.equal(r.status.state, 'closed', r.status.error);
  const om = r.findings.filter(f => f.severity === 'error' && f.class === 'omission');
  assert.ok(om.some(f => /not in any draft/.test(f.message)), JSON.stringify(r.findings));
  assert.ok(om.every(f => f.step === 'verify'));
});

test('driver final: a draft with an item error left after the retry is dropped; the run closes cleanly', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => {
      putIn(F.draftFile('rules/p/r.md'), 'body\n');
      return [{ target: 'rules/p/r.md', claims: [lessonA(F)], decline_hint: 'h', summary: 's', quote: 'not evidence' }];
    },
  });
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.deepEqual(readJ(r.F.drafts), []);
  assert.equal(existsSync(r.F.draftFile('rules/p/r.md')), false);
  const d = readJ(r.F.dropped);
  assert.deepEqual(d.map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['rules/p/r.md', [A]]]);
  assert.match(d[0].reason, /^verify: draft rules\/p\/r\.md: quote is a log line, not evidence$/);
  assert.ok(r.findings.some(f => f.severity === 'dropped' && f.step === 'verify' && f.target === 'rules/p/r.md'));
  assert.ok(r.findings.some(f => f.severity === 'error' && f.class === 'item' && f.target === 'rules/p/r.md'));
  assert.match(readFileSync(r.F.summary, 'utf8'), /^warn: dropped rules\/p\/r\.md: draft rules\/p\/r\.md: quote is a log line/m);
});

test('driver final: a candidate line out of range after the extractor retry is dropped at validate; the run goes on', async () => {
  const r = await drive({ extractor: ls => Object.fromEntries(ls.map(l => [l, l === A ? [fact(), fact(99)] : [fact()]])) });
  assert.equal(r.status.state, 'closed', r.status.error);
  const drops = readJ(r.F.drops);
  assert.deepEqual(drops.map((/** @type {{ src: string, label: string }} */ x) => [x.src, x.label]), [[`${A}:99`, 'drop']]);
  assert.match(drops[0].reason, /^invalid: line 99 not an integer/);
  assert.equal(readJ(r.F.claimsLesson).filter((/** @type {{ log: string }} */ c) => c.log === A).length, 1);
  assert.ok(r.findings.some(f => f.step === 'validate' && f.severity === 'error' && f.class === 'item' && f.src === `${A}:99`));
  assert.ok(r.findings.some(f => f.step === 'validate' && f.severity === 'dropped' && f.src === `${A}:99`));
});

test('driver final: a format error left after the retry fails the run at verify', async () => {
  const r = await drive({ drafter: () => ({ not: 'an array' }) });
  assert.deepEqual([r.code, r.status.state, r.status.step], [1, 'failed', 'verify']);
  assert.match(r.status.error, /drafts\.json is not an array/);
  assert.ok(r.findings.some(f => f.class === 'format' && /not an array/.test(f.message)));
});

test('driver final: a bad label left after the extractor retry drops that candidate at validate; the run closes cleanly', async () => {
  const r = await drive({ extractor: ls => Object.fromEntries(ls.map(l => [l, l === A ? [fact(), fact(9, { label: 'bogus' })] : [fact()]])) });
  assert.equal(r.status.state, 'closed', r.status.error);
  const drops = readJ(r.F.drops);
  assert.deepEqual(drops.map((/** @type {{ src: string, label: string }} */ x) => [x.src, x.label]), [[`${A}:9`, 'drop']]);
  assert.match(drops[0].reason, /^invalid: label 'bogus' not in lesson/);
  assert.ok(r.findings.some(f => f.step === 'validate' && f.class === 'item' && f.src === `${A}:9`));
});

test('driver final: a draft skip without reason is dropped; the run closes cleanly', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => [{ target: 'rules/p/r.md', claims: [lessonA(F)], decline_hint: 'h', skip: 'covered' }],
  });
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.deepEqual(readJ(r.F.drafts), []);
  const d = readJ(r.F.dropped);
  assert.deepEqual(d.map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['rules/p/r.md', [A]]]);
  assert.match(d[0].reason, /skip covered needs reason/);
});

test('driver final: a draft target outside rules/ or skills/ is dropped without touching files outside the draft dir', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => [{ target: '../../../x.md', claims: [lessonA(F)], decline_hint: 'h', summary: 's' }],
  });
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.deepEqual(readJ(r.F.drafts), []);
  assert.deepEqual(readJ(r.F.dropped).map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['../../../x.md', [A]]]);
});

test('driver final: a single-unit run whose only draft is dropped closes cleanly, prints the drop, leaves the log in log/', async () => {
  const printed = /** @type {string[]} */ ([]);
  const orig = console.log;
  console.log = (...a) => printed.push(a.join(' '));
  let r;
  try {
    r = await drive({
      extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
      drafter: F => {
        putIn(F.draftFile('rules/p/r.md'), 'body\n');
        return [{ target: 'rules/p/r.md', claims: [lessonA(F)], decline_hint: 'h', summary: 's', quote: 'not evidence' }];
      },
    }, { bank: () => { const b = mkbank(); put(b, `work/p/log/${A}`, LOG('sess-a1')); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed'); return b; } });
  } finally { console.log = orig; }
  assert.equal(r.code, 0, JSON.stringify(r.status));
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.equal(existsSync(r.F.committed), false, 'no committed.txt when nothing was committed');
  assert.ok(existsSync(join(r.b, 'work/p/log', A)), 'log stays in log/');
  assert.ok(!existsSync(join(r.b, 'work/p/log/archive', A)), 'log not archived');
  assert.ok(printed.some(l => l.startsWith('dropped rules/p/r.md: ')), printed.join('\n'));
});

test('driver final: a closing run whose only lesson got no extractor candidate prints the no-lesson drop', async () => {
  const printed = /** @type {string[]} */ ([]);
  const orig = console.log;
  console.log = (...a) => printed.push(a.join(' '));
  let r;
  try {
    r = await drive(
      { extractor: ls => Object.fromEntries(ls.map(l => [l, []])) },
      { bank: () => { const b = mkbank(); put(b, `work/p/log/${A}`, LOG('sess-a1')); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed'); return b; } },
    );
  } finally { console.log = orig; }
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.deepEqual(readJ(r.F.drops).map((/** @type {{ reason: string }} */ x) => x.reason), ['no-lesson']);
  assert.ok(printed.some(l => l.startsWith('dropped no-lesson ') && l.endsWith(': - a lesson')), printed.join('\n'));
});

test('driver final: status --why on a closed run shows the dropped lesson and its reason', async () => {
  const r = await drive(
    { extractor: ls => Object.fromEntries(ls.map(l => [l, []])) },
    { bank: () => { const b = mkbank(); put(b, `work/p/log/${A}`, LOG('sess-a1')); g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed'); return b; } },
  );
  assert.equal(r.status.state, 'closed', r.status.error);
  const printed = /** @type {string[]} */ ([]);
  const orig = console.log;
  console.log = (...a) => printed.push(a.join(' '));
  try {
    await status(r.id, false, { why: true, cacheDir: curateDir(r.b) });
  } finally { console.log = orig; }
  assert.ok(printed.some(l => l.includes('no-lesson') && l.includes('- a lesson')), printed.join('\n'));
});

/** @template T @param {() => Promise<T>} fn @returns {Promise<{ out: string[], value: T }>} */
const captureLog = async fn => {
  /** @type {string[]} */
  const out = [];
  const orig = console.log;
  console.log = (...a) => out.push(a.join(' '));
  try { return { value: await fn(), out }; } finally { console.log = orig; }
};

test('driver final: a closing run prints every omitted claim with its reason and text; status --why shows them too', async () => {
  const { value: r, out } = await captureLog(() => drive({ extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(8, { claim: `lesson of ${l}` })]])) }));
  assert.equal(r.status.state, 'closed', r.status.error);
  const want = readJ(r.F.claimsLesson).map((/** @type {{ id: string, log: string }} */ c) => `omitted claim ${c.id} not in any draft: lesson of ${c.log}`);
  assert.equal(want.length, 3);
  assert.deepEqual(out.filter(l => l.startsWith('omitted ')), want);
  const why = await captureLog(() => status(r.id, false, { why: true, cacheDir: curateDir(r.b) }));
  const at = why.out.indexOf('omitted claims');
  assert.ok(at > 0, why.out.join('\n'));
  assert.deepEqual(why.out.slice(at + 1, at + 4), want.map((/** @type {string} */ l) => `  verify: ${l}`));
});

test('driver final: a claim the drafter covered on its retry is not printed as omitted', async () => {
  let calls = 0;
  const { value: r, out } = await captureLog(() => drive({
    drafter: F => {
      const rest = readJ(F.claimsLesson).map((/** @type {{ id: string }} */ c) => c.id).filter((/** @type {string} */ id) => id !== lessonA(F));
      return calls++ ? [{ target: 'rules/p/r.md', claims: rest, decline_hint: 'h', skip: 'covered', reason: 'already exists' }] : [];
    },
  }));
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.equal(calls, 2);
  assert.deepEqual(out.filter(l => l.startsWith('omitted ')), [`omitted claim ${lessonA(r.F)} not in any draft: a lesson`]);
});

test('driver final: claims of a draft dropped as target-changed are a drop in status --why, not omitted claims', async () => {
  const T = 'rules/p/r.md';
  const r = await drive({ drafter: F => {
    putIn(F.draftFile(T), 'body\n');
    return [{ target: T, claims: readJ(F.claimsLesson).map((/** @type {{ id: string }} */ c) => c.id), decline_hint: 'h', summary: 's', quote: 'user 2026-01-01 "hello"' }];
  } });
  assert.equal(r.status.state, 'ready', r.status.error);
  put(r.b, T, 'written by another session\n');
  assert.equal(spawnBank(['curate', 'apply', '--run', r.id, '--show'], { env: { ...process.env, MEMORY_BANK: r.b } }).status, 0);
  const { out } = await captureLog(() => status(r.id, false, { why: true, cacheDir: curateDir(r.b) }));
  assert.ok(out.includes(`  apply: dropped ${T}: target-changed`), out.join('\n'));
  assert.ok(!out.some(l => l.includes('omitted')), out.join('\n'));
});

test('driver final: a skill draft for a claim-scope project reaches ready', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, { scope: 'other' })]])),
    drafter: F => [{ target: 'skills/other/n/SKILL.md', claims: [lessonA(F)], decline_hint: 'h', summary: 's', description: 'Use when n.', quote: 'user 2026-01-01 "hello"' }],
  }, { pre: b => put(b, 'work/other/log/2026-01-01-0900-o.md', 'x\n') });
  assert.equal(r.status.state, 'ready', r.status.error);
  assert.deepEqual(r.status.counts, { drafts: 1 });
});

test('driver resume LBF-355: a closing run whose pending changes another session committed closes on resume', async () => {
  const b = mkbank();
  put(b, `work/p/log/${A}`, LOG('sess-a1'));
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const lock = join(b, '.git', 'index.lock');
  /** @type {DriveRoles} */
  const roles = {
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(8, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => [{ target: 'rules/p/r.md', claims: [lessonA(F)], skip: 'covered', reason: 'already exists' }],
  };
  const first = await drive(roles, { bank: () => b, pre: () => writeFileSync(lock, '') });
  assert.deepEqual([first.code, first.status.state, first.status.step], [1, 'failed', 'commit']);
  rmSync(lock, { force: true });
  g(b, 'add', '-A');
  g(b, 'commit', '-q', '-m', 'bank: other session');
  const r = await drive(roles, { bank: () => b, resume: first.id });
  assert.equal(r.code, 0, JSON.stringify(r.status));
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.equal(r.roleCalls, 0);
  assert.deepEqual(r.cli, ['apply', 'commit']);
  assert.ok(existsSync(r.F.committed), 'committed.txt written');
  assert.equal(readFileSync(r.F.committed, 'utf8').trim(), g(b, 'rev-parse', '--short', 'HEAD').trim());
});

test('driver resume LBF-355: a closing run that failed only at commit finishes after the lock is gone, with no role or step calls', async () => {
  const b = mkbank();
  put(b, `work/p/log/${A}`, LOG('sess-a1'));
  g(b, 'add', '-A'); g(b, 'commit', '-q', '-m', 'seed');
  const lock = join(b, '.git', 'index.lock');
  /** @type {DriveRoles} */
  const roles = {
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(8, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => [{ target: 'rules/p/r.md', claims: [lessonA(F)], skip: 'covered', reason: 'already exists' }],
  };
  const first = await drive(roles, { bank: () => b, pre: () => writeFileSync(lock, '') });
  assert.deepEqual([first.code, first.status.state, first.status.step], [1, 'failed', 'commit']);
  assert.ok(first.roleCalls > 0);
  rmSync(lock, { force: true });
  const r = await drive(roles, { bank: () => b, resume: first.id });
  assert.equal(r.code, 0, JSON.stringify(r.status));
  assert.equal(r.status.state, 'closed', r.status.error);
  assert.equal(r.roleCalls, 0);
  assert.deepEqual(r.cli, ['apply', 'commit']);
  assert.ok(existsSync(r.F.committed), 'committed.txt written');
  assert.equal(readRunEnds(curateDir(b)).at(-1)?.state, 'closed');
});

