import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { prepBank, putIn, KN, runT, spawnBank } from '../../testkit.mjs';
import { runDriver } from './driver.mjs';
import { runFiles } from '../../entity/run.mjs';
import { readFindings } from '../../entity/findings.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { takeLock } from '../../infra/lock.mjs';

const A = '2026-01-01-0100-a.md';
const fact = (line = 9, o = {}) => ({ line, section: 'Facts', claim: 'a fact', label: 'fact', scope: 'p', ...o });
/** @param {string} f */
const readJ = f => JSON.parse(readFileSync(f, 'utf8'));

/**
 * @typedef {{
 *   extractor?: (ls: string[]) => unknown,
 *   writer?: (F: ReturnType<typeof runFiles>) => unknown,
 *   drafter?: (F: ReturnType<typeof runFiles>) => unknown,
 * }} DriveRoles
 */

/** @param {DriveRoles} [roles] */
async function drive(roles = {}) {
  const b = prepBank(), cacheDir = curateDir(b);
  takeLock(cacheDir);
  /** @param {string} cmd @param {string[]} args @param {{ env?: NodeJS.ProcessEnv, cwd?: string }} opts */
  const spawnImpl = (cmd, args, opts) => args[1] === 'context'
    ? { status: 0, stdout: 'CTX\n', stderr: '' }
    : spawnBank(args.slice(1), { env: { ...opts.env, MEMORY_BANK: b }, cwd: opts.cwd });
  /** @type {string | undefined} */
  let dir;
  /** @param {{ role: 'extractor' | 'writer' | 'drafter', runDir: string, out: string }} opts */
  const spawnRoleImpl = async ({ role, runDir, out }) => {
    dir = runDir;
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
  const code = await runDriver(/** @type {Parameters<typeof runDriver>[0]} */ (/** @type {unknown} */ ({ project: 'p', mode: 'bg', cacheDir, bank: b, spawnImpl, spawnRoleImpl, preflightImpl: async () => null })));
  assert.ok(dir);
  const status = readJ(runFiles(dir).status);
  return { b, id: basename(dir), code, status, F: runFiles(dir), findings: readFindings(dir) };
}

/** @param {ReturnType<typeof runFiles>} F */
const lessonA = F => readJ(F.claimsLesson).find((/** @type {{ log: string, id: string }} */ c) => c.log === A).id;

test('driver final: only omission errors left after the retry: run ready, findings carry class omission', async () => {
  const r = await drive();
  assert.equal(r.status.state, 'ready', r.status.error);
  const om = r.findings.filter(f => f.severity === 'error' && f.class === 'omission');
  assert.ok(om.some(f => /missing from writer manifest/.test(f.message)), JSON.stringify(r.findings));
  assert.ok(om.every(f => f.step === 'verify'));
});

test('driver final: a draft with an item error left after the retry is dropped; the run is ready', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => {
      putIn(F.draftFile('rules/p/r.md'), 'body\n');
      return [{ target: 'rules/p/r.md', claims: [lessonA(F)], decline_hint: 'h', summary: 's', quote: 'not evidence' }];
    },
  });
  assert.equal(r.status.state, 'ready', r.status.error);
  assert.deepEqual(readJ(r.F.drafts), []);
  assert.equal(existsSync(r.F.draftFile('rules/p/r.md')), false);
  const d = readJ(r.F.dropped);
  assert.deepEqual(d.map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['rules/p/r.md', [A]]]);
  assert.match(d[0].reason, /^verify: draft rules\/p\/r\.md: quote is a log line, not evidence$/);
  assert.ok(r.findings.some(f => f.severity === 'dropped' && f.step === 'verify' && f.target === 'rules/p/r.md'));
  assert.ok(r.findings.some(f => f.severity === 'error' && f.class === 'item' && f.target === 'rules/p/r.md'));
  assert.match(readFileSync(r.F.summary, 'utf8'), /^warn: dropped rules\/p\/r\.md: draft rules\/p\/r\.md: quote is a log line/m);
});

test('driver final: a writer report with an item error left after the retry is dropped with its staged note; the run is ready', async () => {
  const r = await drive({
    writer: F => {
      putIn(join(F.stage, 'knowledge/p/n1.md'), 'no frontmatter\n');
      putIn(join(F.stage, 'knowledge/p/n2.md'), KN());
      const ids = readJ(F.claimsGrepped).map((/** @type {{ id: string }} */ c) => c.id);
      return [{ target: 'p/n1', status: 'updated', summary: 's', claims: [ids[0]] }, { target: 'p/n2', status: 'updated', summary: 's', claims: ids.slice(1) }];
    },
  });
  assert.equal(r.status.state, 'ready', r.status.error);
  assert.deepEqual(readJ(r.F.manifest).map((/** @type {{ target: string }} */ x) => x.target), ['p/n2']);
  assert.equal(existsSync(join(r.F.stage, 'knowledge/p/n1.md')), false);
  assert.equal(existsSync(join(r.F.stage, 'knowledge/p/n2.md')), true);
  assert.deepEqual(readJ(r.F.dropped).map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['knowledge/p/n1.md', [A]]]);
  assert.ok(r.findings.some(f => f.severity === 'dropped' && f.role === 'writer' && f.target === 'p/n1'));
  assert.equal(r.status.counts.updates, 1);
  const show = runT(r.b, 'curate', 'apply', '--run', r.id, '--show');
  assert.equal(show.status, 0, show.stderr);
  assert.match(show.stdout, /^MANIFEST$/m);
  assert.ok(!show.stdout.includes('p/n1 '), show.stdout);
  const ap = runT(r.b, 'curate', 'apply', '--run', r.id, '--yes', 'none');
  assert.equal(ap.status, 0, ap.stdout + ap.stderr);
  const cm = runT(r.b, 'curate', 'commit', '--run', r.id);
  assert.equal(cm.status, 0, cm.stdout + cm.stderr);
  assert.ok(existsSync(join(r.b, 'knowledge/p/n2.md')) && !existsSync(join(r.b, 'knowledge/p/n1.md')));
  assert.ok(existsSync(join(r.b, 'work/p/log', A)), 'the dropped note keeps its source log in log/');
});

test('driver final: a candidate line out of range after the extractor retry is dropped at validate; the run goes on', async () => {
  const r = await drive({ extractor: ls => Object.fromEntries(ls.map(l => [l, l === A ? [fact(), fact(99)] : [fact()]])) });
  assert.equal(r.status.state, 'ready', r.status.error);
  const drops = readJ(r.F.drops);
  assert.deepEqual(drops.map((/** @type {{ src: string, label: string }} */ x) => [x.src, x.label]), [[`${A}:99`, 'drop']]);
  assert.match(drops[0].reason, /^invalid: line 99 not an integer/);
  assert.equal(readJ(r.F.claimsFact).filter((/** @type {{ log: string }} */ c) => c.log === A).length, 1);
  assert.ok(r.findings.some(f => f.step === 'validate' && f.severity === 'error' && f.class === 'item' && f.src === `${A}:99`));
  assert.ok(r.findings.some(f => f.step === 'validate' && f.severity === 'dropped' && f.src === `${A}:99`));
});

test('driver final: a format error left after the retry fails the run at verify', async () => {
  const r = await drive({ drafter: () => ({ not: 'an array' }) });
  assert.deepEqual([r.code, r.status.state, r.status.step], [1, 'failed', 'verify']);
  assert.match(r.status.error, /drafts\.json is not an array/);
  assert.ok(r.findings.some(f => f.class === 'format' && /not an array/.test(f.message)));
});

test('driver final: a bad label left after the extractor retry drops that candidate at validate; the run is ready', async () => {
  const r = await drive({ extractor: ls => Object.fromEntries(ls.map(l => [l, l === A ? [fact(), fact(9, { label: 'bogus' })] : [fact()]])) });
  assert.equal(r.status.state, 'ready', r.status.error);
  const drops = readJ(r.F.drops);
  assert.deepEqual(drops.map((/** @type {{ src: string, label: string }} */ x) => [x.src, x.label]), [[`${A}:9`, 'drop']]);
  assert.match(drops[0].reason, /^invalid: label 'bogus' not in fact\|lesson/);
  assert.ok(r.findings.some(f => f.step === 'validate' && f.class === 'item' && f.src === `${A}:9`));
});

test('driver final: a draft skip without reason is dropped; the run is ready', async () => {
  const r = await drive({
    extractor: ls => Object.fromEntries(ls.map(l => [l, [fact(9, l === A ? { label: 'lesson' } : {})]])),
    drafter: F => [{ target: 'rules/p/r.md', claims: [lessonA(F)], decline_hint: 'h', skip: 'covered' }],
  });
  assert.equal(r.status.state, 'ready', r.status.error);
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
  assert.equal(r.status.state, 'ready', r.status.error);
  assert.deepEqual(readJ(r.F.drafts), []);
  assert.deepEqual(readJ(r.F.dropped).map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['../../../x.md', [A]]]);
});

test('driver final: a writer report with a bad status is dropped; the run is ready', async () => {
  const r = await drive({
    writer: F => {
      putIn(join(F.stage, 'knowledge/p/n1.md'), KN());
      putIn(join(F.stage, 'knowledge/p/n2.md'), KN());
      const ids = readJ(F.claimsGrepped).map((/** @type {{ id: string }} */ c) => c.id);
      return [{ target: 'p/n1', status: 'bogus', summary: 's', claims: [ids[0]] }, { target: 'p/n2', status: 'updated', summary: 's', claims: ids.slice(1) }];
    },
  });
  assert.equal(r.status.state, 'ready', r.status.error);
  assert.deepEqual(readJ(r.F.manifest).map((/** @type {{ target: string }} */ x) => x.target), ['p/n2']);
  assert.equal(existsSync(join(r.F.stage, 'knowledge/p/n1.md')), false);
  const d = readJ(r.F.dropped);
  assert.deepEqual(d.map((/** @type {{ target: string, src: string[] }} */ x) => [x.target, x.src]), [['knowledge/p/n1.md', [A]]]);
  assert.match(d[0].reason, /status 'bogus'/);
});

test('driver final: a writer report with no usable target fails the run at verify', async () => {
  const r = await drive({ writer: F => [{ status: 'updated', summary: 's', claims: readJ(F.claimsGrepped).map((/** @type {{ id: string }} */ c) => c.id) }] });
  assert.deepEqual([r.code, r.status.state, r.status.step], [1, 'failed', 'verify']);
});
