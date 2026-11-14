// Curate run driver: prep --stage, extract, validate, grep, inputs, write+draft, verify, staged receipt check; one step list for background and foreground runs. Calls the bank only as CLI (`bank curate <sub>`), roles only via runRole.
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync, appendFileSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { BANK, ROOT } from '../../infra/roots.mjs';
import { bgEnv, readJson } from '../../infra/util.mjs';
import { cfg } from '../../infra/config.mjs';
import { realOrSelf } from '../../infra/fs.mjs';
import { takeLock, releaseLock } from '../../infra/lock.mjs';
import { curateDir } from '../../entity/cache.mjs';
import { runStamp, rolesLogFile } from '../../entity/run.mjs';
import { writeStatus, readStatus, runState, appendRunEnd, failClass, STATES } from '../../entity/run-state.mjs';
import { unitsFile } from '../../entity/run.mjs';
import { staleLogs } from './stale.mjs';
import { runRole, batchTranscripts, ROLES } from './runner.mjs';
import { preflight } from './preflight.mjs';
import { reportPath } from './reports.mjs';
import { WRITES } from './schema.mjs';

export const BG_PARALLEL = 4; // extractors at once
export const CLI_TIMEOUT_MS = cfg('timeouts.curate_cli_ms'); // one bank.mjs CLI step

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
const slurp = (f, d) => { try { return readJson(f); } catch { return d; } };
// Short reason for a failed CLI step or role call: first lines of its output, never empty.
const why = r => r.timedOut ? 'timeout' : (r.error || r.stderr?.trim() || r.stdout?.trim() || `exit ${r.code}`).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ');

// Verify error lines about drafts go to the drafter; every other line to the writer; no attributable line -> both.
const DRAFTER_LINE = /^(drafts\.json|draft |skill draft |bad draft entry|duplicate draft target|claim (?!id )\S+ (not in |in more than one))|rules\/|skills\//;
export const blame = errs => {
  if (!errs.length) return { writer: true, drafter: true };
  return { writer: errs.some(l => !DRAFTER_LINE.test(l)), drafter: errs.some(l => DRAFTER_LINE.test(l)) };
};

const readdirSafe = d => { try { return readdirSync(d); } catch { return []; } };
// Newest ready run of the project (any project when omitted): {run, dir} or null.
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

// No run id yet: a dir of its own carries the failed status so the gate's cooldown sees it.
function failNoRun(S, step, error) {
  S.runDir = join(S.cacheDir, `${runStamp()}-${S.project.replace(/[^\w.-]/g, '_')}-prepfail`);
  mkdirSync(S.runDir, { recursive: true });
  return S.fail(step, error);
}

// Run context S: {project, cacheDir, runDir, id, units, nb, common, curate, ctxOf, ask, logLine, fail, step}. A step returns null on success, else the exit code from S.fail.
function prepStep(S) {
  const prep = S.curate('prep', '--project', S.project, '--stage', '--json', '--one-batch',
    ...(S.manual ? ['--manual'] : []), ...(S.skipSession ? ['--skip-session', S.skipSession] : []));
  const j = prep.code === 0 ? parsePrep(prep.stdout) : null;
  if (!j) {
    if (prep.code === 0 && /nothing to curate/.test(prep.stdout)) return { done: 0 };
    return { done: failNoRun(S, 'prep', prep.code === 0 ? `unparsed prep output: ${prep.stdout.trim().slice(0, 150)}` : why(prep)) };
  }
  S.id = j.run; S.units = j.units; S.nb = j.batches;
  S.runDir = realOrSelf(j.dir || join(S.cacheDir, S.id)); // prompts carry realpaths: the runner's Edit scope is a realpath rule (/tmp -> /private/tmp)
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

// Resume a failed run: reuse its units, batch outputs and finished roles. A role is done when its last roles.jsonl line is ok; costs and attempt counters carry over so role-<role>-<n>.json files are never overwritten.
function resumeStep(S, cost, attempts) {
  const dir = join(S.cacheDir, S.resume), refuse = m => { console.error(`bank: curate resume ${S.resume}: ${m}`); return { done: 1 }; };
  const st = readStatus(dir);
  if (!st) return refuse('unknown run');
  if (runState(dir) !== STATES.failed) return refuse(`state is ${runState(dir)}, only a failed run resumes`);
  if (st.project !== S.project) return refuse(`run belongs to ${st.project}, not ${S.project}`);
  let R;
  try { R = readJson(unitsFile(dir)); } catch { return refuse('units.json unreadable'); }
  R.dir = dir;
  const stale = [...staleLogs(R)];
  if (stale.length) return refuse(`unit logs changed since prep (${stale.slice(0, 3).join(', ')}); start a new run`);
  for (const l of slurpLines(join(dir, 'roles.jsonl'))) {
    if (!l.role || !(l.role in cost)) continue;
    attempts[l.role] = Math.max(attempts[l.role] || 0, l.attempt || 0);
    cost[l.role] += typeof l.costUsd === 'number' && Number.isFinite(l.costUsd) ? l.costUsd : 0;
    if (l.ok) S.done.add(l.role); else S.done.delete(l.role);
  }
  S.id = st.run || S.resume; S.units = R.units.length; S.nb = R.batches.length; S.runDir = realOrSelf(dir);
  S.common = { bank: S.bank, repo: ROOT, project: S.project };
  return null;
}

const slurpLines = f => { try { return readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } }); } catch { return []; } };

async function extractStep(S) {
  S.step('extract');
  const exCtx = S.ctxOf('extractor');
  if (exCtx === null) return S.fail('extract', 'context agent extractor failed');
  const exOut = k => join(S.runDir, `batch-${k}.json`);
  const exPrompt = k => lines({ ...S.common, out: exOut(k), units: join(S.runDir, `batch-${k}.prompt.md`) }) + '\n' + exCtx;
  const batches = Array.from({ length: S.nb }, (_, i) => i + 1);
  const have = k => S.resume && !!slurp(exOut(k), null); // a resumed run keeps a batch output that parses; validate still judges it
  const bad1 = firstBad(await pool(batches, BG_PARALLEL, async k => {
    if (have(k)) return { ok: true };
    let r = await S.ask('extractor', exPrompt(k), S.reads(k), exOut(k));
    if (!r.ok && r.output) {
      S.retried.add(`extractor:${k}`);
      r = await S.ask('extractor', exPrompt(k) + '\n' + r.error, S.reads(k), exOut(k));
    }
    return r;
  }));
  if (bad1) return S.fail('extract', why(bad1));
  return validateStep(S, exPrompt, exOut);
}

// validate; batches the validator rejects get one extractor retry with the error lines appended
async function validateStep(S, exPrompt, exOut) {
  S.step('validate');
  const v = S.curate('validate', '--run', S.id);
  if (v.code === 0) return null;
  const bad = (v.stdout.trim().split('\n').pop().match(/^failed: ([\d,]+)$/) || [])[1];
  if (!bad) return S.fail('validate', why(v));
  const ks = bad.split(',').map(Number);
  if (ks.some(k => S.retried.has(`extractor:${k}`))) return S.fail('validate', why(v));
  const errOf = k => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
  const bad2 = firstBad(await pool(ks, BG_PARALLEL, k => {
    S.retried.add(`extractor:${k}`);
    return S.ask('extractor', exPrompt(k) + '\n' + errOf(k), S.reads(k), exOut(k));
  }));
  if (bad2) return S.fail('extract', why(bad2));
  S.step('validate');
  const v2 = S.curate('validate', '--run', S.id);
  return v2.code === 0 ? null : S.fail('validate', why(v2));
}

// grep + inputs, then writer and drafter in parallel; leaves the two prompts on S for the verify respawn
async function writeDraftStep(S) {
  for (const s of ['grep', 'inputs']) { S.step(s); const r = S.curate(s, '--run', S.id); if (r.code !== 0) return S.fail(s, why(r)); }
  S.step('write');
  const wCtx = S.ctxOf('writer'), dCtx = S.ctxOf('drafter'), { runDir } = S;
  if (wCtx === null) return S.fail('write', 'context agent writer failed');
  if (dCtx === null) return S.fail('draft', 'context agent drafter failed');
  S.wOut = join(runDir, 'writer', 'manifest.json');
  S.dOut = join(runDir, 'drafts.json');
  S.wPrompt = lines({ ...S.common, facts: join(runDir, 'claims-fact-grepped.json'), index: join(runDir, 'index.txt'), decisions: join(runDir, 'decisions-note.txt'), out: S.wOut, stage: join(runDir, 'stage') }) + '\n' + wCtx;
  S.dPrompt = lines({ ...S.common, lessons: join(runDir, 'claims-lesson.json'), index: join(runDir, 'index.txt'), rules: join(runDir, 'rules.json'), skills: join(runDir, 'skills.txt'), decisions: join(runDir, 'decisions-rule.txt'), decisions_skill: join(runDir, 'decisions-skill.txt'), out: S.dOut }) + '\n' + dCtx;
  const runOne = async (role, prompt, out) => {
    let r = await S.ask(role, prompt, undefined, out);
    if (!r.ok && r.output) {
      S.retried.add(role);
      r = await S.ask(role, prompt + '\n' + r.error, undefined, out);
    }
    return r;
  };
  const [w, d] = await Promise.all([S.done.has('writer') ? { ok: true } : runOne('writer', S.wPrompt, S.wOut), S.done.has('drafter') ? { ok: true } : runOne('drafter', S.dPrompt, S.dOut)]);
  if (!w.ok) return S.fail('write', why(w));
  if (!d.ok) return S.fail('draft', why(d));
  return null;
}

// repair (mechanical fixes in code), then verify; on errors respawn the blamed role(s) once with the error lines appended, then verify again
async function verifyStep(S) {
  S.step('verify');
  const rep1 = S.curate('repair', '--run', S.id);
  if (rep1.code !== 0) return S.fail('verify', `repair failed: ${why(rep1)}`);
  let ver = S.curate('verify', '--run', S.id);
  if (ver.code === 0) return null;
  const errLines = v => v.stdout.split('\n').filter(l => l.trim() && l !== 'verify failed');
  const errs = errLines(ver);
  S.logLine({ kind: 'verify', attempt: 1, ok: false, errors: errs.slice(0, 20), at: Date.now() });
  const b = blame(errs), tail = '\n' + errs.join('\n');
  const spawnW = b.writer && !S.retried.has('writer');
  const spawnD = b.drafter && !S.retried.has('drafter');
  if ((b.writer || b.drafter) && !spawnW && !spawnD) return S.fail('verify', why(ver));
  if (spawnW) S.retried.add('writer');
  if (spawnD) S.retried.add('drafter');
  const [w2, d2] = await Promise.all([spawnW ? S.ask('writer', S.wPrompt + tail, undefined, S.wOut) : { ok: true }, spawnD ? S.ask('drafter', S.dPrompt + tail, undefined, S.dOut) : { ok: true }]);
  if (!w2.ok) return S.fail('write', why(w2));
  if (!d2.ok) return S.fail('draft', why(d2));
  S.step('verify');
  const rep2 = S.curate('repair', '--run', S.id);
  if (rep2.code !== 0) return S.fail('verify', `repair failed: ${why(rep2)}`);
  ver = S.curate('verify', '--run', S.id);
  if (ver.code === 0) return null;
  S.logLine({ kind: 'verify', attempt: 2, ok: false, errors: errLines(ver).slice(0, 20), at: Date.now() });
  return S.fail('verify', why(ver));
}

// Noise-only run: nothing to extract or write; validate and verify the empty result.
function noiseOnlySteps(S) {
  S.step('validate');
  const v0 = S.curate('validate', '--run', S.id);
  if (v0.code !== 0) return S.fail('validate', why(v0));
  S.step('verify');
  const ver0 = S.curate('verify', '--run', S.id);
  return ver0.code === 0 ? null : S.fail('verify', why(ver0));
}

// Every manifest note and every non-skip draft staged file must exist under the run dir.
function receiptMissing(S) {
  const man = slurp(join(S.runDir, 'writer', 'manifest.json'), []), drafts = slurp(join(S.runDir, 'drafts.json'), []);
  const miss = [];
  for (const e of man) if (WRITES.includes(e.status) && !existsSync(join(S.runDir, 'stage', reportPath(e)))) miss.push(`stage/${reportPath(e)}`);
  for (const d of drafts) if (!d.skip && !existsSync(join(S.runDir, String(d.target)))) miss.push(String(d.target));
  return miss;
}

// mode 'bg': the caller (gate) already holds the lock; released in finally. mode 'fg': the driver takes it (returns 1 `locked` when held) and releases it. bankJs/spawnImpl/runRoleImpl: test seams.
export async function runDriver({ project, mode = 'bg', cacheDir = curateDir(BANK), bank = BANK, cliTimeoutMs = CLI_TIMEOUT_MS, bankJs = BANK_JS, manual = mode === 'fg', skipSession, spawnImpl = spawnSync, runRoleImpl = runRole, preflightImpl = preflight, resume }) {
  bank = realOrSelf(bank);
  if (mode === 'fg' && !takeLock(cacheDir)) { console.error('bank: curate: locked (another run holds the lock)'); return 1; }
  const cost = { extractor: 0, writer: 0, drafter: 0 }; // summed costUsd per role, respawns included; a missing costUsd counts 0
  const attempts = {}; // role calls so far in this run, respawns included
  let called = false, currentStep = 'prep', callCost = 0; // callCost: spent by this call only (a resume's earlier spend is on its earlier ledger line)
  const t0Run = Date.now();
  const total = () => Object.values(cost).reduce((a, b) => a + b, 0);
  const round = n => Math.round(n * 1e4) / 1e4;
  const costFields = () => called ? { costUsd: round(total()) } : {};
  const mark = manual ? { manual: true } : {}; // writeStatus replaces status.json: carry prep's manual flag
  const cli = (args, timeout = cliTimeoutMs) => {
    const r = spawnImpl(process.execPath, [bankJs, ...args], { env: bgEnv(), encoding: 'utf8', maxBuffer: 1 << 26, timeout });
    const timedOut = r.error?.code === 'ETIMEDOUT';
    return { code: timedOut ? 1 : (r.status ?? 1), stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
  };
  const logLine = obj => { // one roles.jsonl line; a log failure never fails the run
    try { appendFileSync(rolesLogFile(S.runDir), JSON.stringify(obj) + '\n'); } catch {}
  };
  const S = {
    project, cacheDir, bank, manual, skipSession, runDir: null, logLine,
    retried: new Set(), done: new Set(), resume,
    end: (state, extra = {}) => { // one ledger line per run end; a ledger failure never fails the run
      if (!S.runDir) return;
      try { appendRunEnd(cacheDir, { run: S.id || basename(S.runDir), project, state, ...extra, costUsd: round(callCost), durationMs: Date.now() - t0Run, ...mark }); } catch { /* ledger is best effort */ }
    },
    fail: (at, error) => { if (S.runDir) { writeStatus(S.runDir, { state: STATES.failed, project, step: at, error, ...costFields(), ...mark }); S.end(STATES.failed, { step: at, class: failClass(error) }); } return 1; },
    step: s => { currentStep = s; writeStatus(S.runDir, { state: STATES.running, project, step: s, ...mark }); },
    reads: k => batchTranscripts({ runDir: S.runDir, bank, project, k }),
    curate: (sub, ...a) => cli(['curate', sub, ...a]),
    // a role prompt slice; empty output or a non-zero exit is a step failure (null = failed)
    ctxOf: role => { const r = cli(['context', 'agent', role]); return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null; },
    ask: async (role, prompt, reads, out) => {
      const attempt = (attempts[role] = (attempts[role] || 0) + 1);
      writeStatus(S.runDir, { state: STATES.running, project, step: currentStep, role, attempt, ...mark });
      const t0 = Date.now();
      const r = await runRoleImpl({ role, runDir: S.runDir, bank, prompt, reads, out, saveTo: join(S.runDir, `role-${role}-${attempt}.json`) });
      const at = Date.now();
      called = true;
      logLine({ role, attempt, step: currentStep, model: ROLES[role].model, effort: ROLES[role].effort ?? null, ok: r.ok, code: r.code, ...(r.ok ? {} : { error: r.error }), ...(r.costUsd !== undefined && { costUsd: r.costUsd }), durationMs: at - t0, at }); // one line per role call
      const c = typeof r.costUsd === 'number' && Number.isFinite(r.costUsd) ? r.costUsd : 0;
      cost[role] += c; callCost += c;
      writeStatus(S.runDir, { state: STATES.running, project, step: currentStep, ...mark }); // after each agent exits
      return r;
    },
  };
  try {
    const bad = await preflightImpl();
    if (bad) return failNoRun(S, 'preflight', bad);
    const p = resume ? resumeStep(S, cost, attempts) : prepStep(S);
    if (p) return p.done;
    const failed = S.units > 0
      ? (await extractStep(S)) ?? (await writeDraftStep(S)) ?? (await verifyStep(S))
      : noiseOnlySteps(S);
    if (failed) return failed;
    const miss = receiptMissing(S);
    if (miss.length) return S.fail('verify', `receipt: staged file missing: ${miss.join(', ')}`);
    const drafts = slurp(join(S.runDir, 'drafts.json'), []).filter(e => !e.skip).length;
    const man = slurp(join(S.runDir, 'writer', 'manifest.json'), []);
    const count = st => man.filter(e => e.status === st).length;
    writeStatus(S.runDir, { state: STATES.ready, project, counts: { drafts, updates: count('updated'), newNotes: count('new') }, costUsd: round(total()), roleCosts: { extractor: round(cost.extractor), writer: round(cost.writer), drafter: round(cost.drafter) }, ...mark });
    S.end(STATES.ready);
    return 0;
  } catch (e) {
    return S.fail(currentStep, e?.message || String(e));
  } finally {
    releaseLock(cacheDir);
  }
}
