// Background curate run driver: prep --stage, extract, validate, grep, inputs, write+draft, verify on headless agents; stages everything under the run dir.
// Domain module: calls the bank only as CLI (spawnSync bank.mjs), never imports bin/curate.mjs. Imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs, curate-bg-agent.mjs, curate-lib.mjs.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, CURATE_CACHE, ROOT } from './paths.mjs';
import { readJson, BG_ENV } from './util.mjs';
import { writeStatus, releaseLock } from './curate-runs.mjs';
import { runAgent } from './curate-bg-agent.mjs';
import { runStamp } from './curate-lib.mjs';

export const BG_LATEST = 30, BG_BATCH = 3, BG_PARALLEL = 4; // units per run, units per extractor, extractors at once
export const CLI_TIMEOUT_MS = 5 * 60000; // one bank.mjs CLI step

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const cli = (args, timeout, bankJs = BANK_JS) => {
  const r = spawnSync(process.execPath, [bankJs, ...args], { env: { ...process.env, [BG_ENV]: '1' }, encoding: 'utf8', maxBuffer: 1 << 26, timeout });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  return { code: timedOut ? 1 : (r.status ?? 1), stdout: r.stdout || '', stderr: r.stderr || '', timedOut };
};
// Short reason for a failed CLI step or agent call: first lines of its output, never empty.
const why = r => r.timedOut ? 'timeout' : r.error || (r.stderr?.trim() || r.stdout?.trim() || `exit ${r.code}`).split('\n').filter(l => l.trim()).slice(0, 3).join(' | ');
const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
const slurp = (f, d) => { try { return readJson(f); } catch { return d; } };

// Verify error lines about drafts go to the drafter; every other line to the writer; no attributable line -> both.
const DRAFTER_LINE = /^(drafts\.json|draft |bad draft entry|duplicate draft target|claim (?!id )\S+ (not in |in more than one))|rules\//;
const blame = errs => {
  if (!errs.length) return { writer: true, drafter: true };
  return { writer: errs.some(l => !DRAFTER_LINE.test(l)), drafter: errs.some(l => DRAFTER_LINE.test(l)) };
};

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const at = i++; out[at] = await fn(items[at]); }
  }));
  return out;
}

export async function runBg({ project, cliTimeoutMs = CLI_TIMEOUT_MS, bankJs }) { // bankJs: test seam, a stand-in for bin/bank.mjs
  const cacheDir = CURATE_CACHE;
  let runDir = null;
  let cost = 0, called = false; // summed costUsd of every runAgent call, respawns included
  const costField = () => called ? { costUsd: Math.round(cost * 1e4) / 1e4 } : {};
  let currentStep = 'prep';
  const fail = (at, error) => { if (runDir) writeStatus(runDir, { state: 'failed', project, step: at, error, ...costField() }); return 1; };
  const step = s => { currentStep = s; writeStatus(runDir, { state: 'running', project, step: s }); };
  const curate = (sub, ...a) => cli(['curate', sub, ...a], cliTimeoutMs, bankJs);
  // an agent role prompt; empty output or a non-zero exit is a step failure (null = failed)
  const ctxOf = role => { const r = cli(['context', 'agent', role], cliTimeoutMs, bankJs); return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null; };
  const firstBad = rs => rs.find(r => !r.ok);
  try {
    const prep = curate('prep', '--project', project, '--stage', '--batch', String(BG_BATCH), '--latest', String(BG_LATEST));
    const m = prep.stdout.match(/^run (\S+) \S+: (\d+) units in (\d+) batches/m);
    if (prep.code !== 0 || !m) {
      if (prep.code === 0 && /nothing to curate/.test(prep.stdout)) return 0;
      // no run id: a dir of its own carries the failed status so the gate's cooldown sees it
      runDir = join(cacheDir, `${runStamp()}-${project.replace(/[^\w.-]/g, '_')}-prepfail`);
      mkdirSync(runDir, { recursive: true });
      return fail('prep', prep.code === 0 ? `unparsed prep output: ${prep.stdout.trim().slice(0, 150)}` : why(prep));
    }
    const id = m[1], units = Number(m[2]), nb = Number(m[3]);
    runDir = join(cacheDir, id);
    const common = { bank: BANK, repo: ROOT, project };
    const ask = async (role, prompt) => {
      const r = await runAgent({ role, runDir, bank: BANK, prompt });
      called = true;
      if (typeof r.costUsd === 'number') cost += r.costUsd;
      return r;
    };

    if (units > 0) {
      step('extract');
      const exCtx = ctxOf('extractor');
      if (exCtx === null) return fail('extract', 'context agent extractor failed');
      const exPrompt = k => lines({ ...common, out: join(runDir, `batch-${k}.json`), units: join(runDir, `batch-${k}.prompt.md`) }) + '\n' + exCtx;
      const batches = Array.from({ length: nb }, (_, i) => i + 1);
      const bad1 = firstBad(await pool(batches, BG_PARALLEL, k => ask('extractor', exPrompt(k))));
      if (bad1) return fail('extract', why(bad1));

      step('validate');
      let v = curate('validate', '--run', id);
      if (v.code !== 0) {
        const bad = (v.stdout.trim().split('\n').pop().match(/^failed: ([\d,]+)$/) || [])[1];
        if (!bad) return fail('validate', why(v));
        const ks = bad.split(',').map(Number);
        const errOf = k => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
        const bad2 = firstBad(await pool(ks, BG_PARALLEL, k => ask('extractor', exPrompt(k) + '\n' + errOf(k))));
        if (bad2) return fail('extract', why(bad2));
        step('validate');
        const v2 = curate('validate', '--run', id);
        if (v2.code !== 0) return fail('validate', why(v2));
      }
      for (const s of ['grep', 'inputs']) { step(s); const r = curate(s, '--run', id); if (r.code !== 0) return fail(s, why(r)); }

      step('write');
      const wCtx = ctxOf('writer'), dCtx = ctxOf('drafter');
      if (wCtx === null) return fail('write', 'context agent writer failed');
      if (dCtx === null) return fail('draft', 'context agent drafter failed');
      const wPrompt = lines({ ...common, facts: join(runDir, 'claims-fact-grepped.json'), index: join(runDir, 'index.txt'), decisions: join(runDir, 'decisions-note.txt'), out: join(runDir, 'writer', 'manifest.json'), stage: join(runDir, 'stage') }) + '\n' + wCtx;
      const dPrompt = lines({ ...common, lessons: join(runDir, 'claims-lesson.json'), index: join(runDir, 'index.txt'), rules: join(runDir, 'rules.json'), skills: join(runDir, 'skills.txt'), decisions: join(runDir, 'decisions-rule.txt'), out: join(runDir, 'drafts.json') }) + '\n' + dCtx;
      const [w, d] = await Promise.all([ask('writer', wPrompt), ask('drafter', dPrompt)]);
      if (!w.ok) return fail('write', why(w));
      if (!d.ok) return fail('draft', why(d));

      step('verify');
      let ver = curate('verify', '--run', id);
      if (ver.code !== 0) {
        const errs = ver.stdout.split('\n').filter(l => l.trim() && l !== 'verify failed');
        const b = blame(errs), tail = '\n' + errs.join('\n');
        const [w2, d2] = await Promise.all([b.writer ? ask('writer', wPrompt + tail) : { ok: true }, b.drafter ? ask('drafter', dPrompt + tail) : { ok: true }]);
        if (!w2.ok) return fail('write', why(w2));
        if (!d2.ok) return fail('draft', why(d2));
        step('verify');
        ver = curate('verify', '--run', id);
        if (ver.code !== 0) return fail('verify', why(ver));
      }
    } else {
      step('validate');
      const v0 = curate('validate', '--run', id);
      if (v0.code !== 0) return fail('validate', why(v0));
      step('verify');
      const ver0 = curate('verify', '--run', id);
      if (ver0.code !== 0) return fail('verify', why(ver0));
    }

    const drafts = slurp(join(runDir, 'drafts.json'), []).filter(e => !e.skip).length;
    const man = slurp(join(runDir, 'writer', 'manifest.json'), []);
    const count = s => man.filter(e => e.status === s).length;
    writeStatus(runDir, { state: 'ready', project, counts: { drafts, updates: count('updated'), newNotes: count('new') }, ...costField() });
    return 0;
  } catch (e) {
    return fail(currentStep, e?.message || String(e));
  } finally {
    releaseLock(cacheDir);
  }
}
