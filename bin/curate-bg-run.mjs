// Background curate run driver: prep --stage, extract, validate, grep, inputs, write+draft, verify on headless agents; stages everything under the run dir.
// Domain module: calls the bank only as CLI (spawnSync bank.mjs), never imports bin/curate.mjs. Imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs, curate-bg-agent.mjs, curate-lib.mjs.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, CURATE_CACHE, ROOT } from './paths.mjs';
import { readJson, bgEnv } from './util.mjs';
import { writeStatus, releaseLock, STATES } from './curate-runs.mjs';
import { runAgent, batchTranscripts } from './curate-bg-agent.mjs';
import { runStamp } from './curate-lib.mjs';

export const BG_LATEST = 30, BG_BATCH = 3, BG_PARALLEL = 4; // units per run, units per extractor, extractors at once
export const CLI_TIMEOUT_MS = 5 * 60000; // one bank.mjs CLI step

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const cli = (args, timeout, bankJs = BANK_JS) => {
  const r = spawnSync(process.execPath, [bankJs, ...args], { env: bgEnv(), encoding: 'utf8', maxBuffer: 1 << 26, timeout });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  return { code: timedOut ? 1 : (r.status ?? 1), stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
};
// Short reason for a failed CLI step or agent call: first lines of its output, never empty.
const why = r => r.timedOut ? 'timeout' : r.error || (r.stderr?.trim() || r.stdout?.trim() || `exit ${r.code}`).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ');
const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
const slurp = (f, d) => { try { return readJson(f); } catch { return d; } };

// Verify error lines about drafts go to the drafter; every other line to the writer; no attributable line -> both.
const DRAFTER_LINE = /^(drafts\.json|draft |bad draft entry|duplicate draft target|claim (?!id )\S+ (not in |in more than one))|rules\//;
export const blame = errs => {
  if (!errs.length) return { writer: true, drafter: true };
  return { writer: errs.some(l => !DRAFTER_LINE.test(l)), drafter: errs.some(l => DRAFTER_LINE.test(l)) };
};

const firstBad = rs => rs.find(r => !r.ok);

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const at = i++; out[at] = await fn(items[at]); }
  }));
  return out;
}

// Run context S: {project, cacheDir, runDir, id, units, nb, common, curate, ctxOf, ask, fail, step}. A step returns null on success, else the exit code from S.fail.
const parsePrep = out => { try { const j = JSON.parse(out.trim().split('\n').pop()); return j && typeof j.run === 'string' && Number.isInteger(j.units) && Number.isInteger(j.batches) ? j : null; } catch { return null; } };

// Returns {done: exit code} when the run ends here (nothing to curate, or prep failed), else sets S.id/units/nb/runDir.
function prepStep(S) {
  const prep = S.curate('prep', '--project', S.project, '--stage', '--json', '--batch', String(BG_BATCH), '--latest', String(BG_LATEST));
  const j = prep.code === 0 ? parsePrep(prep.stdout) : null;
  if (!j) {
    if (prep.code === 0 && /nothing to curate/.test(prep.stdout)) return { done: 0 };
    // no run id: a dir of its own carries the failed status so the gate's cooldown sees it
    S.runDir = join(S.cacheDir, `${runStamp()}-${S.project.replace(/[^\w.-]/g, '_')}-prepfail`);
    mkdirSync(S.runDir, { recursive: true });
    return { done: S.fail('prep', prep.code === 0 ? `unparsed prep output: ${prep.stdout.trim().slice(0, 150)}` : why(prep)) };
  }
  S.id = j.run; S.units = j.units; S.nb = j.batches;
  S.runDir = join(S.cacheDir, S.id);
  S.common = { bank: BANK, repo: ROOT, project: S.project };
  return null;
}

async function extractStep(S) {
  S.step('extract');
  const exCtx = S.ctxOf('extractor');
  if (exCtx === null) return S.fail('extract', 'context agent extractor failed');
  const exPrompt = k => lines({ ...S.common, out: join(S.runDir, `batch-${k}.json`), units: join(S.runDir, `batch-${k}.prompt.md`) }) + '\n' + exCtx;
  const batches = Array.from({ length: S.nb }, (_, i) => i + 1);
  const bad1 = firstBad(await pool(batches, BG_PARALLEL, k => S.ask('extractor', exPrompt(k), S.reads(k))));
  if (bad1) return S.fail('extract', why(bad1));
  return validateStep(S, exPrompt);
}

// validate; batches the validator rejects get one extractor retry with the error lines appended
async function validateStep(S, exPrompt) {
  S.step('validate');
  const v = S.curate('validate', '--run', S.id);
  if (v.code === 0) return null;
  const bad = (v.stdout.trim().split('\n').pop().match(/^failed: ([\d,]+)$/) || [])[1];
  if (!bad) return S.fail('validate', why(v));
  const ks = bad.split(',').map(Number);
  const errOf = k => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
  const bad2 = firstBad(await pool(ks, BG_PARALLEL, k => S.ask('extractor', exPrompt(k) + '\n' + errOf(k), S.reads(k))));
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
  S.wPrompt = lines({ ...S.common, facts: join(runDir, 'claims-fact-grepped.json'), index: join(runDir, 'index.txt'), decisions: join(runDir, 'decisions-note.txt'), out: join(runDir, 'writer', 'manifest.json'), stage: join(runDir, 'stage') }) + '\n' + wCtx;
  S.dPrompt = lines({ ...S.common, lessons: join(runDir, 'claims-lesson.json'), index: join(runDir, 'index.txt'), rules: join(runDir, 'rules.json'), skills: join(runDir, 'skills.txt'), decisions: join(runDir, 'decisions-rule.txt'), out: join(runDir, 'drafts.json') }) + '\n' + dCtx;
  const [w, d] = await Promise.all([S.ask('writer', S.wPrompt), S.ask('drafter', S.dPrompt)]);
  if (!w.ok) return S.fail('write', why(w));
  if (!d.ok) return S.fail('draft', why(d));
  return null;
}

// verify; on errors respawn the blamed role(s) once with the error lines appended, then verify again
async function verifyStep(S) {
  S.step('verify');
  let ver = S.curate('verify', '--run', S.id);
  if (ver.code === 0) return null;
  const errs = ver.stdout.split('\n').filter(l => l.trim() && l !== 'verify failed');
  const b = blame(errs), tail = '\n' + errs.join('\n');
  const [w2, d2] = await Promise.all([b.writer ? S.ask('writer', S.wPrompt + tail) : { ok: true }, b.drafter ? S.ask('drafter', S.dPrompt + tail) : { ok: true }]);
  if (!w2.ok) return S.fail('write', why(w2));
  if (!d2.ok) return S.fail('draft', why(d2));
  S.step('verify');
  ver = S.curate('verify', '--run', S.id);
  return ver.code === 0 ? null : S.fail('verify', why(ver));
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

export async function runBg({ project, cliTimeoutMs = CLI_TIMEOUT_MS, bankJs }) { // bankJs: test seam, a stand-in for bin/bank.mjs
  let cost = 0, called = false; // summed costUsd of every runAgent call, respawns included
  const costField = () => called ? { costUsd: Math.round(cost * 1e4) / 1e4 } : {};
  let currentStep = 'prep';
  const S = {
    project, cacheDir: CURATE_CACHE, runDir: null,
    fail: (at, error) => { if (S.runDir) writeStatus(S.runDir, { state: STATES.failed, project, step: at, error, ...costField() }); return 1; },
    step: s => { currentStep = s; writeStatus(S.runDir, { state: STATES.running, project, step: s }); },
    reads: k => batchTranscripts({ runDir: S.runDir, bank: BANK, project, k }),
    curate: (sub, ...a) => cli(['curate', sub, ...a], cliTimeoutMs, bankJs),
    // an agent role prompt; empty output or a non-zero exit is a step failure (null = failed)
    ctxOf: role => { const r = cli(['context', 'agent', role], cliTimeoutMs, bankJs); return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null; },
    ask: async (role, prompt, reads) => {
      const r = await runAgent({ role, runDir: S.runDir, bank: BANK, prompt, reads });
      called = true;
      if (typeof r.costUsd === 'number') cost += r.costUsd;
      return r;
    },
  };
  try {
    const p = prepStep(S);
    if (p) return p.done;
    const failed = S.units > 0
      ? (await extractStep(S)) ?? (await writeDraftStep(S)) ?? (await verifyStep(S))
      : noiseOnlySteps(S);
    if (failed) return failed;
    const drafts = slurp(join(S.runDir, 'drafts.json'), []).filter(e => !e.skip).length;
    const man = slurp(join(S.runDir, 'writer', 'manifest.json'), []);
    const count = st => man.filter(e => e.status === st).length;
    writeStatus(S.runDir, { state: STATES.ready, project, counts: { drafts, updates: count('updated'), newNotes: count('new') }, ...costField() });
    return 0;
  } catch (e) {
    return S.fail(currentStep, e?.message || String(e));
  } finally {
    releaseLock(S.cacheDir);
  }
}
