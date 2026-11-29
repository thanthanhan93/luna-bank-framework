// Curate run driver: prep --stage, extract, validate, grep, inputs, write+draft, repair+verify with one retry per failing role; one step list for background and foreground runs. Calls the bank only as CLI (`bank curate <sub>`), roles only via spawnRole.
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
import { spawnRole, ROLES } from './runner.mjs';
import { preflight } from './preflight.mjs';

export const CLI_TIMEOUT_MS = cfg('curate.agent_timeout_ms') / 4;

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
const slurp = (f, d) => tryJson(f) ?? d;
const why = r => r.timedOut ? 'timeout' : (r.error || r.stderr?.trim() || r.stdout?.trim() || `exit ${r.code}`).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ');

const readdirSafe = d => { try { return readdirSync(d); } catch { return []; } };
export function takeReady(cacheDir, project) {
  if (!existsSync(cacheDir)) return null;
  for (const run of readdirSafe(cacheDir).sort().reverse()) {
    const dir = join(cacheDir, run), s = readStatus(dir);
    if ((!project || s?.project === project) && runState(dir) === STATES.ready) return { run, dir };
  }
  return null;
}

const firstBad = rs => rs.find(r => !r.ok);

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const at = i++; out[at] = await fn(items[at]); }
  }));
  return out;
}

const parsePrep = out => { try { const j = JSON.parse(out.trim().split('\n').pop()); return j && typeof j.run === 'string' && Number.isInteger(j.units) && Number.isInteger(j.batches) ? j : null; } catch { return null; } };

function failNoRun(S, step, error) {
  S.runDir = join(S.cacheDir, `${runStamp()}-${S.project.replace(/[^\w.-]/g, '_')}-prepfail`);
  mkdirSync(S.runDir, { recursive: true });
  return S.fail(step, error);
}

function prepStep(S) {
  const prep = S.curate('prep', '--project', S.project, '--stage', '--json', '--one-batch',
    ...(S.manual ? ['--manual'] : []), ...(S.skipSession ? ['--skip-session', S.skipSession] : []));
  const j = prep.code === 0 ? parsePrep(prep.stdout) : null;
  if (!j) {
    if (prep.code === 0 && /nothing to curate/.test(prep.stdout)) return { done: 0 };
    return { done: failNoRun(S, 'prep', prep.code === 0 ? `unparsed prep output: ${prep.stdout.trim().slice(0, 150)}` : why(prep)) };
  }
  S.id = j.run; S.units = j.units; S.nb = j.batches;
  S.runDir = realOrSelf(j.dir || join(S.cacheDir, S.id));
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

function resumeStep(S, cost, attempts, unknown) {
  const dir = join(S.cacheDir, S.resume), refuse = m => { console.error(`bank: curate resume ${S.resume}: ${m}`); return { done: 1 }; };
  const st = readStatus(dir);
  if (!st) return refuse('unknown run');
  if (runState(dir) !== STATES.failed) return refuse(`state is ${runState(dir)}, only a failed run resumes`);
  if (st.project !== S.project) return refuse(`run belongs to ${st.project}, not ${S.project}`);
  let R;
  try { R = readJson(runFiles(dir).units); } catch { return refuse('units.json unreadable'); }
  for (const l of slurpLines(runFiles(dir).roles)) {
    if (!l.role || !(l.role in cost)) continue;
    attempts[l.role] = Math.max(attempts[l.role] || 0, l.attempt || 0);
    cost[l.role] += typeof l.costUsd === 'number' && Number.isFinite(l.costUsd) ? l.costUsd : 0;
    if (l.costUnknown) unknown.n++;
    if (l.ok) S.done.add(l.role); else S.done.delete(l.role);
  }
  S.id = st.run || S.resume; S.units = R.units.length; S.nb = R.batches.length; S.runDir = realOrSelf(dir);
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

const slurpLines = f => {
  let raw = '';
  try { raw = readFileSync(f, 'utf8'); }
  catch (e) { if (e?.code !== 'ENOENT') console.error(`bank: ${f}: ${e.message}`); return []; }
  return parseJsonLines(raw, f);
};

async function extractStep(S) {
  S.step('extract');
  const exCtx = S.ctxOf('extractor');
  if (exCtx === null) return S.fail('extract', 'context agent extractor failed');
  const exOut = k => runFiles(S.runDir).extractOut(k);
  const projects = projectList(S.bank).join(',');
  const exPrompt = k => lines({ ...S.common, out: exOut(k), units: runFiles(S.runDir).prepPrompt(k), projects }) + '\n' + exCtx;
  const batches = Array.from({ length: S.nb }, (_, i) => i + 1);
  const have = k => S.resume && !!slurp(exOut(k), null);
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

async function validateStep(S, exPrompt, exOut) {
  S.step('validate');
  const v = S.curate('validate', '--run', S.id);
  if (v.code === 0) return null;
  const bad = (v.stdout.trim().split('\n').pop().match(/^failed: ([\d,]+)$/) || [])[1];
  if (!bad) return S.fail('validate', why(v));
  const ks = bad.split(',').map(Number).filter(k => !S.retried.has(`extractor:${k}`));
  const errOf = k => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
  const bad2 = firstBad(await pool(ks, cfg('curate.bg_parallel_count'), k => {
    S.retried.add(`extractor:${k}`);
    S.finding({ role: 'extractor', severity: 'retry', message: errOf(k) });
    return S.ask('extractor', exPrompt(k) + '\n' + errOf(k), exOut(k));
  }));
  if (bad2) return S.fail('extract', why(bad2));
  S.step('validate');
  const v2 = S.curate('validate', '--run', S.id, '--final');
  return v2.code === 0 ? null : S.fail('validate', why(v2));
}

async function writeDraftStep(S) {
  for (const s of ['grep', 'inputs']) { S.step(s); const r = S.curate(s, '--run', S.id); if (r.code !== 0) return S.fail(s, why(r)); }
  S.step('write');
  const wCtx = S.ctxOf('writer'), dCtx = S.ctxOf('drafter'), { runDir } = S;
  if (wCtx === null) return S.fail('write', 'context agent writer failed');
  if (dCtx === null) return S.fail('draft', 'context agent drafter failed');
  const F = runFiles(runDir);
  S.roleRun = {
    writer: { step: 'write', out: F.manifest, prompt: lines({ ...S.common, facts: F.claimsGrepped, index: F.index, decisions: F.decisions('note'), out: F.manifest, stage: F.stage }) + '\n' + wCtx },
    drafter: { step: 'draft', out: F.drafts, prompt: lines({ ...S.common, lessons: F.claimsLesson, index: F.index, rules: F.rules, skills: F.skills, decisions: F.decisions('rule'), decisions_skill: F.decisions('skill'), out: F.drafts }) + '\n' + dCtx },
  };

  const results = await Promise.all(Object.entries(S.roleRun).map(async ([role, { prompt, out }]) => [role, S.done.has(role) ? { ok: true } : await S.ask(role, prompt, out)]));
  for (const [role, r] of results) {
    if (r.ok) continue;
    if (!r.output) return S.fail(S.roleRun[role].step, why(r));
    S.outErr[role] = r.error;
  }
  return null;
}

const verifyResult = v => { try { const j = JSON.parse(v.stdout.trim().split('\n').pop()); return Array.isArray(j?.writer) && Array.isArray(j?.drafter) ? j : null; } catch { return null; } };

function check(S, final) {
  S.step('verify');
  const rep = S.curate('repair', '--run', S.id);
  if (rep.code !== 0) return { fail: `repair failed: ${why(rep)}` };
  const ver = S.curate('verify', '--run', S.id, '--json', ...(final ? ['--final'] : []));
  const res = verifyResult(ver);
  if (!res && ver.code !== 0) return { fail: why(ver) };
  const errs = {};
  for (const role of Object.keys(S.roleRun)) {
    const e = S.outErr[role] ? [S.outErr[role]] : (res?.[role] ?? []);
    if (e.length) errs[role] = e;
  }
  return { errs };
}

async function verifyStep(S) {
  const first = check(S);
  if (first.fail) return S.fail('verify', first.fail);
  const roles = Object.keys(first.errs);
  if (!roles.length) return null;
  S.outErr = {};
  const again = await Promise.all(roles.map(async role => {
    const { prompt, out } = S.roleRun[role];
    S.finding({ role, severity: 'retry', message: first.errs[role].join('\n') });
    return [role, await S.ask(role, `${prompt}\n${first.errs[role].join('\n')}`, out, false)];
  }));
  for (const [role, r] of again) {
    if (r.ok) continue;
    if (!r.output) return S.fail(S.roleRun[role].step, why(r));
    S.outErr[role] = r.error;
  }
  const second = check(S, true);
  if (second.fail) return S.fail('verify', second.fail);
  const left = Object.values(second.errs).flat();
  if (!left.length) return null;
  return S.fail('verify', left.slice(0, 3).join(' | '));
}

function noiseOnlySteps(S) {
  S.step('validate');
  const v0 = S.curate('validate', '--run', S.id, '--final');
  if (v0.code !== 0) return S.fail('validate', why(v0));
  S.step('verify');
  const ver0 = S.curate('verify', '--run', S.id, '--final');
  return ver0.code === 0 ? null : S.fail('verify', why(ver0));
}

function makeContext({ project, cacheDir, bank, cliTimeoutMs, bankJs, manual, skipSession, spawnImpl, spawnRoleImpl, resume, lock }) {
  const cost = { extractor: 0, writer: 0, drafter: 0 };
  const unknown = { n: 0 };
  const attempts = {};
  let called = false, currentStep = 'prep', callCost = 0, callUnknown = 0;
  const t0Run = Date.now();
  const total = () => Object.values(cost).reduce((a, b) => a + b, 0);
  const round = n => Math.round(n * 1e4) / 1e4;
  const costFields = () => called ? { costUsd: round(total()), costUnknown: unknown.n } : {};
  const mark = manual ? { manual: true } : {};
  const heartbeat = fields => {
    writeStatus(S.runDir, { state: STATES.running, project, ...fields, ...mark });
    refreshLock(cacheDir, lock);
  };
  const cli = (args, timeout = cliTimeoutMs) => {
    const r = spawnImpl(process.execPath, [bankJs, ...args], { env: bgEnv(), encoding: 'utf8', maxBuffer: 1 << 26, timeout });
    const timedOut = r.error?.code === 'ETIMEDOUT';
    return { code: timedOut ? 1 : (r.status ?? 1), stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
  };
  const logLine = obj => {
    try { appendFileSync(runFiles(S.runDir).roles, JSON.stringify(obj) + '\n'); } catch (e) { console.error(`bank: logLine: ${e.message}`); }
  };
  const S = {
    project, cacheDir, bank, manual, skipSession, runDir: null,
    retried: new Set(), done: new Set(), outErr: {}, resume,
    end: (state, extra = {}) => {
      if (!S.runDir) return;
      try { appendRunEnd(cacheDir, { run: S.id || basename(S.runDir), project, state, ...extra, costUsd: round(callCost), costUnknown: callUnknown, durationMs: Date.now() - t0Run, ...mark }); } catch (e) { console.error(`bank: appendRunEnd: ${e.message}`); }
    },
    finding: f => { if (S.runDir) appendFinding(S.runDir, { step: currentStep, ...f }); },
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
      mkdirSync(dirname(runFiles(S.runDir).roleSave(role, attempt)), { recursive: true });
      const r = await spawnRoleImpl({ role, runDir: S.runDir, bank, prompt, out, fresh, saveTo: runFiles(S.runDir).roleSave(role, attempt) });
      const at = Date.now();
      called = true;
      if (r.error === 'timeout') S.finding({ role, attempt, severity: 'timeout', message: `${role} attempt ${attempt} timed out after ${at - t0} ms` });
      logLine({ role, attempt, step: currentStep, model: ROLES[role].model, effort: ROLES[role].effort ?? null, ok: r.ok, code: r.code, ...(r.ok ? {} : { error: r.error }), ...(r.costUsd !== undefined && { costUsd: r.costUsd }), ...(r.costUnknown && { costUnknown: true }), durationMs: at - t0, at });
      const c = typeof r.costUsd === 'number' && Number.isFinite(r.costUsd) ? r.costUsd : 0;
      cost[role] += c; callCost += c;
      if (r.costUnknown) { unknown.n++; callUnknown++; }
      heartbeat({ step: currentStep });
      return r;
    },
  };
  return { S, cost, attempts, unknown, total, round, mark, getStep: () => currentStep };
}

function markReady(S, { cost, unknown, total, round, mark }) {
  const drafts = slurp(runFiles(S.runDir).drafts, []).filter(e => !e.skip).length;
  const man = slurp(runFiles(S.runDir).manifest, []);
  const count = st => man.filter(e => e.status === st).length;
  writeStatus(S.runDir, { state: STATES.ready, project: S.project, counts: { drafts, updates: count('updated'), newNotes: count('new') }, costUsd: round(total()), costUnknown: unknown.n, roleCosts: { extractor: round(cost.extractor), writer: round(cost.writer), drafter: round(cost.drafter) }, ...mark });
  S.end(STATES.ready);
}

export async function runDriver({ project, mode = 'bg', cacheDir = curateDir(BANK), bank = BANK, cliTimeoutMs = CLI_TIMEOUT_MS, bankJs = BANK_JS, manual = mode === 'fg', skipSession, spawnImpl = spawnSync, spawnRoleImpl = spawnRole, preflightImpl = preflight, resume }) {
  bank = realOrSelf(bank);
  const hasRunning = openRuns(cacheDir).some(r => r.project === project && r.state === STATES.running);
  if (mode === 'fg' && (hasRunning || !takeLock(cacheDir))) { console.error('bank: curate: locked (another run holds the lock)'); return 1; }
  const lock = lockToken(cacheDir);
  if (mode !== 'fg') refreshLock(cacheDir, lock);
  const X = makeContext({ project, cacheDir, bank, cliTimeoutMs, bankJs, manual, skipSession, spawnImpl, spawnRoleImpl, resume, lock });
  const { S, cost, attempts, unknown } = X;
  try {
    const bad = await preflightImpl();
    if (bad) return failNoRun(S, 'preflight', bad);
    const p = resume ? resumeStep(S, cost, attempts, unknown) : prepStep(S);
    if (p) return p.done;
    const failed = S.units > 0
      ? (await extractStep(S)) ?? (await writeDraftStep(S)) ?? (await verifyStep(S))
      : noiseOnlySteps(S);
    if (failed) return failed;
    markReady(S, X);
    return 0;
  } catch (e) {
    return S.fail(X.getStep(), e?.message || String(e));
  } finally {
    releaseLock(cacheDir, lock);
  }
}
