// Curate run driver: prep, extract, validate, inputs, draft, repair+verify with one retry per failing role; one step list for background and foreground runs. Calls the bank only as CLI (`bank curate <sub>`), roles only via spawnRole.
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync, appendFileSync, readFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { bgEnv, readJson, tryJson, parseJsonLines } from '../../infra/util.mjs';
import { cfg } from '../../infra/config.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { takeLock, releaseLock, lockToken, refreshLock } from '../../infra/lock.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { projectList } from '../../entity/project.mjs';
import { runStamp, runFiles } from '../../entity/run.mjs';
import { appendFinding } from '../../entity/findings.mjs';
import { writeStatus, readStatus, runState, openRuns, appendRunEnd, failClass, STATES } from '../../entity/run-state.mjs';
import { spawnRole, roleModel } from './runner.mjs';
import { preflight } from './preflight.mjs';
import { omittedLines } from './reports.mjs';

/** @typedef {import('./runner.mjs').CurateRole} CurateRole */
/** @typedef {import('./runner.mjs').SpawnRoleResult} SpawnRoleResult */
/** @typedef {{ code: number, stdout: string, stderr: string, timedOut: boolean }} CliResult */
/**
 * @typedef {{
 *   project: string,
 *   cacheDir: string,
 *   bank: string,
 *   manual: boolean,
 *   skipSession: string | undefined,
 *   runDir: string | null,
 *   id?: string,
 *   units?: number,
 *   nb?: number,
 *   left?: number,
 *   common?: { bank: string, repo: string, project: string },
 *   roleRun?: Partial<Record<CurateRole, { step: string, out: string, prompt: string }>>,
 *   retried: Set<string>,
 *   done: Set<string>,
 *   outErr: Partial<Record<CurateRole, string>>,
 *   resume: string | undefined,
 *   end: (state: string, extra?: Record<string, unknown>) => void,
 *   finding: (f: Record<string, unknown>) => void,
 *   fail: (at: string, error: string) => number,
 *   step: (s: string) => void,
 *   curate: (sub: string, ...a: string[]) => CliResult,
 *   ctxOf: (role: string) => string | null,
 *   ask: (role: CurateRole, prompt: string, out: string, fresh?: boolean) => Promise<SpawnRoleResult>,
 *   call: (role: CurateRole, prompt: string, out: string, fresh?: boolean) => Promise<SpawnRoleResult>,
 * }} DriverState
 */

export const CLI_TIMEOUT_MS = cfg('curate.agent_timeout_ms') / 4;

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const lines = (/** @type {Record<string, unknown>} */ o) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
/**
 * @template T
 * @param {string} f
 * @param {T} d
 * @returns {T}
 */
const slurp = (f, d) => tryJson(f) ?? d;
const why = (/** @type {{ timedOut?: boolean, error?: string, stderr?: string, stdout?: string, code?: number | null }} */ r) => r.timedOut ? 'timeout' : (r.error || r.stderr?.trim() || r.stdout?.trim() || `exit ${r.code}`).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ');

const readdirSafe = (/** @type {string} */ d) => { try { return readdirSync(d); } catch { return []; } };
/**
 * True for a run whose status.json records a failure at the commit step and that is not committed.
 * @param {string} dir
 * @returns {boolean}
 */
export function failedAtCommit(dir) {
  const s = readStatus(dir);
  return Boolean(s && s.state === STATES.failed && s.step === 'commit' && runState(dir) === STATES.failed);
}

/**
 * @param {string} cacheDir
 * @param {string} [project]
 * @returns {{ run: string, dir: string } | null}
 */
export function takeReady(cacheDir, project) {
  if (!existsSync(cacheDir)) return null;
  for (const run of readdirSafe(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if ((!project || s?.project === project) && runState(dir) === STATES.ready) return { run, dir };
  }
  return null;
}

const firstBad = (/** @type {{ ok: boolean, error?: string }[]} */ rs) => rs.find(r => !r.ok);

/**
 * @template T, R
 * @param {T[]} items
 * @param {number} n
 * @param {(item: T) => Promise<R>} fn
 * @returns {Promise<R[]>}
 */
async function pool(items, n, fn) {
  /** @type {R[]} */
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const at = i++; out[at] = await fn(items[at]); }
  }));
  return out;
}

const parsePrep = (/** @type {string} */ out) => { try { const j = JSON.parse(/** @type {string} */ (out.trim().split('\n').pop())); return j && typeof j.run === 'string' && Number.isInteger(j.units) && Number.isInteger(j.batches) ? j : null; } catch { return null; } };

/**
 * @param {DriverState} S
 * @param {string} step
 * @param {string} error
 * @returns {number}
 */
function failNoRun(S, step, error) {
  S.runDir = join(S.cacheDir, `${runStamp()}-${S.project.replace(/[^\w.-]/g, '_')}-prepfail`);
  mkdirSync(S.runDir, { recursive: true });
  return S.fail(step, error);
}

/**
 * @param {DriverState} S
 * @returns {{ done: number } | null}
 */
function prepStep(S) {
  const prep = S.curate('prep', '--project', S.project, '--json', '--max-batches', String(cfg('curate.max_batches_per_run_count')),
    ...(S.manual ? ['--manual'] : []), ...(S.skipSession ? ['--skip-session', S.skipSession] : []));
  const j = prep.code === 0 ? parsePrep(prep.stdout) : null;
  if (!j) {
    if (prep.code === 0 && /nothing to curate/.test(prep.stdout)) return { done: 0 };
    return { done: failNoRun(S, 'prep', prep.code === 0 ? `unparsed prep output: ${prep.stdout.trim().slice(0, 150)}` : why(prep)) };
  }
  S.id = j.run; S.units = j.units; S.nb = j.batches; S.left = Number.isInteger(j.left) ? j.left : 0;
  S.runDir = realOrSelf(j.dir || join(S.cacheDir, /** @type {string} */ (S.id)));
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

/**
 * @param {DriverState} S
 * @param {Record<CurateRole, number>} cost
 * @param {Partial<Record<CurateRole, number>>} attempts
 * @param {{ n: number }} unknown
 * @returns {{ done: number } | null}
 */
function resumeStep(S, cost, attempts, unknown) {
  const dir = join(S.cacheDir, /** @type {string} */ (S.resume));
  const refuse = (/** @type {string} */ m) => { console.error(`bank: curate resume ${S.resume}: ${m}`); return { done: 1 }; };
  const st = readStatus(dir);
  if (!st) return refuse('unknown run');
  if (runState(dir) !== STATES.failed) return refuse(`state is ${runState(dir)}, only a failed run resumes`);
  if (st.project !== S.project) return refuse(`run belongs to ${st.project}, not ${S.project}`);
  let R;
  try { R = readJson(runFiles(dir).units); } catch { return refuse('units.json unreadable'); }
  for (const l of slurpLines(runFiles(dir).roles)) {
    if (!l.role || !(l.role in cost)) continue;
    const role = /** @type {CurateRole} */ (l.role);
    attempts[role] = Math.max(attempts[role] || 0, l.attempt || 0);
    cost[role] += typeof l.costUsd === 'number' && Number.isFinite(l.costUsd) ? l.costUsd : 0;
    if (l.costUnknown) unknown.n++;
    if (l.ok) S.done.add(role); else S.done.delete(role);
  }
  S.id = st.run || S.resume; S.units = R.units.length; S.nb = R.batches.length; S.left = Number.isInteger(R.left) ? R.left : 0; S.runDir = realOrSelf(dir);
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

const slurpLines = (/** @type {string} */ f) => {
  let raw = '';
  try { raw = readFileSync(f, 'utf8'); }
  catch (e) { const err = /** @type {NodeJS.ErrnoException} */ (e); if (err?.code !== 'ENOENT') console.error(`bank: ${f}: ${err.message}`); return []; }
  return parseJsonLines(raw, f);
};

/**
 * @param {DriverState} S
 * @returns {Promise<number | null>}
 */
async function extractStep(S) {
  S.step('extract');
  const exCtx = S.ctxOf('extractor');
  if (exCtx === null) return S.fail('extract', 'context agent extractor failed');
  const exOut = (/** @type {number} */ k) => runFiles(/** @type {string} */ (S.runDir)).extractOut(k);
  const projects = projectList(S.bank).join(',');
  const exPrompt = (/** @type {number} */ k) => lines({ ...S.common, out: exOut(k), units: runFiles(/** @type {string} */ (S.runDir)).prepPrompt(k), projects }) + '\n' + exCtx;
  const batches = Array.from({ length: /** @type {number} */ (S.nb) }, (_, i) => i + 1);
  const have = (/** @type {number} */ k) => S.resume && !!slurp(exOut(k), null);
  const bad1 = firstBad(await pool(batches, cfg('curate.bg_parallel_count'), async k => {
    if (have(k)) return { ok: true };
    let r = await S.ask('extractor', exPrompt(k), exOut(k));
    if (!r.ok && r.output) {
      S.retried.add(`extractor:${k}`);
      S.finding({ role: 'extractor', severity: 'retry', message: r.error });
      r = await S.ask('extractor', exPrompt(k) + '\n' + r.error, exOut(k));
    }
    return r;
  }));
  if (bad1) return S.fail('extract', why(bad1));
  return validateStep(S, exPrompt, exOut);
}

/**
 * @param {DriverState} S
 * @param {(k: number) => string} exPrompt
 * @param {(k: number) => string} exOut
 * @returns {Promise<number | null>}
 */
async function validateStep(S, exPrompt, exOut) {
  S.step('validate');
  const v = S.curate('validate', '--run', /** @type {string} */ (S.id));
  if (v.code === 0) return null;
  const bad = (/** @type {string} */ (v.stdout.trim().split('\n').pop()).match(/^failed: ([\d,]+)$/) || [])[1];
  if (!bad) return S.fail('validate', why(v));
  const ks = bad.split(',').map(Number).filter(k => !S.retried.has(`extractor:${k}`));
  const errOf = (/** @type {number} */ k) => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
  const bad2 = firstBad(await pool(ks, cfg('curate.bg_parallel_count'), k => {
    S.retried.add(`extractor:${k}`);
    S.finding({ role: 'extractor', severity: 'retry', message: errOf(k) });
    return S.ask('extractor', exPrompt(k) + '\n' + errOf(k), exOut(k));
  }));
  if (bad2) return S.fail('extract', why(bad2));
  S.step('validate');
  const v2 = S.curate('validate', '--run', /** @type {string} */ (S.id), '--final');
  return v2.code === 0 ? null : S.fail('validate', why(v2));
}

/**
 * @param {DriverState} S
 * @returns {Promise<number | null>}
 */
async function writeDraftStep(S) {
  S.step('inputs');
  const r = S.curate('inputs', '--run', /** @type {string} */ (S.id));
  if (r.code !== 0) return S.fail('inputs', why(r));
  S.step('draft');
  const dCtx = S.ctxOf('drafter'), { runDir } = S;
  if (dCtx === null) return S.fail('draft', 'context agent drafter failed');
  const F = runFiles(/** @type {string} */ (runDir));
  S.roleRun = {
    drafter: { step: 'draft', out: F.drafts, prompt: lines({ ...S.common, lessons: F.claimsLesson, index: F.index, rules: F.rules, skills: F.skills, decisions: F.decisions('rule'), decisions_skill: F.decisions('skill'), out: F.drafts }) + '\n' + dCtx },
  };

  const results = await Promise.all(/** @type {[CurateRole, { step: string, out: string, prompt: string }][]} */ (Object.entries(S.roleRun)).map(async ([role, { prompt, out }]) => [role, S.done.has(role) ? /** @type {SpawnRoleResult} */ ({ ok: true, code: 0 }) : await S.ask(role, prompt, out)]));
  for (const [role, r] of /** @type {[CurateRole, SpawnRoleResult][]} */ (results)) {
    if (r.ok) continue;
    if (!r.output) return S.fail(/** @type {{ step: string }} */ (S.roleRun[role]).step, why(r));
    S.outErr[role] = r.error;
  }
  return null;
}

const verifyResult = (/** @type {CliResult} */ v) => { try { const j = JSON.parse(/** @type {string} */ (v.stdout.trim().split('\n').pop())); return Array.isArray(j?.drafter) ? j : null; } catch { return null; } };

/**
 * @param {DriverState} S
 * @param {boolean} [final]
 * @returns {{ fail: string, errs?: never } | { fail?: never, errs: Partial<Record<CurateRole, string[]>> }}
 */
function check(S, final) {
  S.step('verify');
  const rep = S.curate('repair', '--run', /** @type {string} */ (S.id));
  if (rep.code !== 0) return { fail: `repair failed: ${why(rep)}` };
  const ver = S.curate('verify', '--run', /** @type {string} */ (S.id), '--json', ...(final ? ['--final'] : []));
  const res = verifyResult(ver);
  if (!res && ver.code !== 0) return { fail: why(ver) };
  /** @type {Partial<Record<CurateRole, string[]>>} */
  const errs = {};
  for (const role of /** @type {CurateRole[]} */ (Object.keys(/** @type {object} */ (S.roleRun)))) {
    const e = S.outErr[role] ? [S.outErr[role]] : (res?.[role] ?? []);
    if (e.length) errs[role] = e;
  }
  return { errs };
}

/**
 * @param {DriverState} S
 * @returns {Promise<number | null>}
 */
async function verifyStep(S) {
  const first = check(S);
  if (first.fail) return S.fail('verify', first.fail);
  const firstErrs = /** @type {Partial<Record<CurateRole, string[]>>} */ (first.errs);
  const roles = /** @type {CurateRole[]} */ (Object.keys(firstErrs));
  if (!roles.length) return null;
  S.outErr = {};
  const again = await Promise.all(roles.map(async role => {
    const { prompt, out } = /** @type {{ step: string, out: string, prompt: string }} */ (/** @type {NonNullable<DriverState['roleRun']>} */ (S.roleRun)[role]);
    const msgs = /** @type {string[]} */ (firstErrs[role]);
    S.finding({ role, severity: 'retry', message: msgs.join('\n') });
    return /** @type {[CurateRole, SpawnRoleResult]} */ ([role, await S.ask(role, `${prompt}\n${msgs.join('\n')}`, out, false)]);
  }));
  for (const [role, r] of again) {
    if (r.ok) continue;
    if (!r.output) return S.fail(/** @type {{ step: string }} */ (/** @type {NonNullable<DriverState['roleRun']>} */ (S.roleRun)[role]).step, why(r));
    S.outErr[role] = r.error;
  }
  const second = check(S, true);
  if (second.fail) return S.fail('verify', second.fail);
  const secondErrs = /** @type {Partial<Record<CurateRole, string[]>>} */ (second.errs);
  const left = Object.values(secondErrs).flat();
  if (!left.length) return null;
  return S.fail('verify', left.slice(0, 3).join(' | '));
}

/**
 * @param {DriverState} S
 * @returns {number | null}
 */
function noiseOnlySteps(S) {
  S.step('validate');
  const v0 = S.curate('validate', '--run', /** @type {string} */ (S.id), '--final');
  if (v0.code !== 0) return S.fail('validate', why(v0));
  S.step('verify');
  const ver0 = S.curate('verify', '--run', /** @type {string} */ (S.id), '--final');
  return ver0.code === 0 ? null : S.fail('verify', why(ver0));
}

/**
 * @param {{
 *   project: string,
 *   cacheDir: string,
 *   bank: string,
 *   cliTimeoutMs: number,
 *   bankJs: string,
 *   manual: boolean,
 *   skipSession: string | undefined,
 *   spawnImpl: typeof spawnSync,
 *   spawnRoleImpl: typeof spawnRole,
 *   resume: string | undefined,
 *   lock: ReturnType<typeof lockToken>,
 * }} opts
 */
function makeContext({ project, cacheDir, bank, cliTimeoutMs, bankJs, manual, skipSession, spawnImpl, spawnRoleImpl, resume, lock }) {
  /** @type {Record<CurateRole, number>} */
  const cost = { extractor: 0, drafter: 0 };
  const unknown = { n: 0 };
  /** @type {Partial<Record<CurateRole, number>>} */
  const attempts = {};
  let called = false, currentStep = 'prep', callCost = 0, callUnknown = 0;
  const t0Run = Date.now();
  const total = () => Object.values(cost).reduce((a, b) => a + b, 0);
  const round = (/** @type {number} */ n) => Math.round(n * 1e4) / 1e4;
  const costFields = () => called ? { costUsd: round(total()), costUnknown: unknown.n } : {};
  const mark = manual ? { manual: true } : {};
  const heartbeat = (/** @type {Record<string, unknown>} */ fields) => {
    writeStatus(/** @type {string} */ (S.runDir), { state: STATES.running, project, ...fields, ...mark });
    refreshLock(cacheDir, lock);
  };
  const cli = (/** @type {string[]} */ args, timeout = cliTimeoutMs) => {
    const r = spawnImpl(process.execPath, [bankJs, ...args], { env: bgEnv(), encoding: 'utf8', maxBuffer: 1 << 26, timeout });
    const err = /** @type {NodeJS.ErrnoException | undefined} */ (r.error);
    const timedOut = err?.code === 'ETIMEDOUT';
    return { code: timedOut ? 1 : (r.status ?? 1), stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
  };
  const logLine = (/** @type {Record<string, unknown>} */ obj) => {
    try { appendFileSync(runFiles(/** @type {string} */ (S.runDir)).roles, JSON.stringify(obj) + '\n'); } catch (e) { console.error(`bank: logLine: ${/** @type {Error} */ (e).message}`); }
  };
  const S = /** @type {DriverState} */ ({
    project, cacheDir, bank, manual, skipSession, runDir: null,
    retried: new Set(), done: new Set(), outErr: {}, resume,
    end: (state, extra = {}) => {
      if (!S.runDir) return;
      try { appendRunEnd(cacheDir, { run: S.id || basename(S.runDir), project, state, ...extra, costUsd: round(callCost), costUnknown: callUnknown, durationMs: Date.now() - t0Run, ...mark }); } catch (e) { console.error(`bank: appendRunEnd: ${/** @type {Error} */ (e).message}`); }
    },
    finding: f => { if (S.runDir) appendFinding(S.runDir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: currentStep, ...f }))); },
    fail: (at, error) => { if (S.runDir) { appendFinding(S.runDir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: at, severity: 'fail', message: error }))); writeStatus(S.runDir, { state: STATES.failed, project, step: at, error, ...costFields(), ...mark }); S.end(STATES.failed, { step: at, class: failClass(error) }); } return 1; },
    step: s => { currentStep = s; heartbeat({ step: s }); },
    curate: (sub, ...a) => cli(['curate', sub, ...a]),
    ctxOf: role => { const r = cli(['context', 'agent', role]); return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null; },
    ask: async (role, prompt, out, fresh) => {
      const r = await S.call(role, prompt, out, fresh);
      if (r.error !== 'timeout' && !r.stuck) return r;
      S.finding({ role, severity: 'retry', message: r.error });
      return S.call(role, prompt, out, fresh);
    },
    call: async (role, prompt, out, fresh) => {
      const attempt = (attempts[role] = (attempts[role] || 0) + 1);
      heartbeat({ step: currentStep, role, attempt });
      const t0 = Date.now();
      mkdirSync(dirname(out), { recursive: true });
      mkdirSync(dirname(runFiles(/** @type {string} */ (S.runDir)).roleSave(role, attempt)), { recursive: true });
      const r = await spawnRoleImpl({ role, runDir: /** @type {string} */ (S.runDir), bank, prompt, out, fresh, saveTo: runFiles(/** @type {string} */ (S.runDir)).roleSave(role, attempt) });
      const at = Date.now();
      called = true;
      if (r.error === 'timeout') S.finding({ role, attempt, severity: 'timeout', message: `${role} attempt ${attempt} timed out after ${at - t0} ms` });
      const { model: configuredModel, effort } = roleModel(role);
      logLine({ role, attempt, step: currentStep, model: r.model ?? configuredModel, effort, ok: r.ok, code: r.code, ...(r.ok ? {} : { error: r.error }), ...(r.costUsd !== undefined && { costUsd: r.costUsd }), ...(r.costUnknown && { costUnknown: true }), durationMs: at - t0, at });
      const c = typeof r.costUsd === 'number' && Number.isFinite(r.costUsd) ? r.costUsd : 0;
      cost[role] += c; callCost += c;
      if (r.costUnknown) { unknown.n++; callUnknown++; }
      heartbeat({ step: currentStep });
      return r;
    },
  });
  return { S, cost, attempts, unknown, total, round, mark, getStep: () => currentStep };
}

/**
 * @param {DriverState} S
 * @param {{ cost: Record<CurateRole, number>, unknown: { n: number }, total: () => number, round: (n: number) => number, mark: Record<string, unknown> }} ctx
 * @param {number} drafts
 */
function markReady(S, { cost, unknown, total, round, mark }, drafts) {
  const left = S.left ? { left: S.left } : {};
  writeStatus(/** @type {string} */ (S.runDir), { state: STATES.ready, project: S.project, counts: { drafts }, ...left, costUsd: round(total()), costUnknown: unknown.n, roleCosts: { extractor: round(cost.extractor), drafter: round(cost.drafter) }, ...mark });
  S.end(STATES.ready, left);
}

/**
 * Lessons a closing run leaves out, printed before its apply and commit: drafts dropped by
 * verify --final or apply, every validate input drop, and every claim no draft covers.
 * @param {DriverState} S
 */
function printLeftOut(S) {
  const F = runFiles(/** @type {string} */ (S.runDir));
  for (const x of slurp(F.dropped, /** @type {Array<Record<string, unknown>>} */ ([]))) {
    if (x?.target) console.log(`dropped ${x.target}: ${x.reason}`);
  }
  for (const x of slurp(F.drops, /** @type {Array<Record<string, unknown>>} */ ([]))) {
    if (typeof x?.reason === 'string') console.log(`dropped ${x.reason} ${x.id ?? x.src ?? x.log}: ${x.claim}`);
  }
  for (const l of omittedLines(/** @type {string} */ (S.runDir))) console.log(l);
}

/**
 * @param {DriverState} S
 * @param {{ cost: Record<CurateRole, number>, unknown: { n: number }, total: () => number, round: (n: number) => number, mark: Record<string, unknown> }} ctx
 */
function closeEmptyRun(S, { cost, unknown, total, round, mark }) {
  printLeftOut(S);
  const a = S.curate('apply', '--run', /** @type {string} */ (S.id), '--yes', 'none');
  if (a.code !== 0) return S.fail('apply', why(a));
  const c = S.curate('commit', '--run', /** @type {string} */ (S.id));
  if (c.code !== 0) return S.fail('commit', why(c));
  const left = S.left ? { left: S.left } : {};
  writeStatus(/** @type {string} */ (S.runDir), { state: STATES.closed, project: S.project, counts: { drafts: 0 }, ...left, costUsd: round(total()), costUnknown: unknown.n, roleCosts: { extractor: round(cost.extractor), drafter: round(cost.drafter) }, ...mark });
  S.end(STATES.closed, left);
  return 0;
}

/**
 * @param {{
 *   project: string,
 *   mode?: string,
 *   cacheDir?: string,
 *   bank?: string,
 *   cliTimeoutMs?: number,
 *   bankJs?: string,
 *   manual?: boolean,
 *   skipSession?: string,
 *   spawnImpl?: typeof spawnSync,
 *   spawnRoleImpl?: typeof spawnRole,
 *   preflightImpl?: typeof preflight,
 *   resume?: string,
 * }} opts
 * @returns {Promise<number>}
 */
export async function runDriver({ project, mode = 'bg', cacheDir = curateDir(BANK), bank = BANK, cliTimeoutMs = CLI_TIMEOUT_MS, bankJs = BANK_JS, manual = mode === 'fg', skipSession, spawnImpl = spawnSync, spawnRoleImpl = spawnRole, preflightImpl = preflight, resume }) {
  bank = realOrSelf(bank);
  const hasRunning = openRuns(cacheDir).some(r => r.project === project && r.state === STATES.running);
  if (mode === 'fg' && (hasRunning || !takeLock(cacheDir))) { console.error('bank: curate: locked (another run holds the lock)'); return 1; }
  const lock = lockToken(cacheDir);
  if (mode !== 'fg') refreshLock(cacheDir, lock);
  const X = makeContext({ project, cacheDir, bank, cliTimeoutMs, bankJs, manual, skipSession, spawnImpl, spawnRoleImpl, resume, lock });
  const { S, cost, attempts, unknown } = X;
  try {
    if (resume && !readStatus(join(cacheDir, resume))) { console.error(`bank: curate resume ${resume}: unknown run`); return 1; }
    const atCommit = Boolean(resume) && failedAtCommit(join(cacheDir, /** @type {string} */ (resume)));
    if (!atCommit) {
      const bad = await preflightImpl();
      if (bad) return failNoRun(S, 'preflight', bad);
    }
    const p = resume ? resumeStep(S, cost, attempts, unknown) : prepStep(S);
    if (p) return p.done;
    if (atCommit) return closeEmptyRun(S, X);
    const failed = /** @type {number} */ (S.units) > 0
      ? (await extractStep(S)) ?? (await writeDraftStep(S)) ?? (await verifyStep(S))
      : noiseOnlySteps(S);
    if (failed) return failed;
    const drafts = slurp(runFiles(/** @type {string} */ (S.runDir)).drafts, /** @type {Array<{ skip?: boolean }>} */ ([])).filter(e => !e.skip).length;
    if (drafts === 0) return closeEmptyRun(S, X);
    markReady(S, X, drafts);
    return 0;
  } catch (e) {
    const err = /** @type {Error | undefined} */ (e);
    return S.fail(X.getStep(), err?.message || String(e));
  } finally {
    releaseLock(cacheDir, lock);
  }
}
