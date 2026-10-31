// Background curate run driver: prep --stage, extract, validate, grep, inputs, write+draft, verify on headless agents; stages everything under the run dir.
// Domain module: calls the bank only as CLI (spawnSync bank.mjs), never imports bin/curate.mjs. Imports node: builtins, paths.mjs, util.mjs, curate-runs.mjs (status, agents.jsonl, runCounts), curate-bg-agent.mjs.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { BANK, CURATE_CACHE, ROOT } from './paths.mjs';
import { BG_ENV } from './util.mjs';
import { writeStatus, releaseLock, appendAgentRow, runCounts } from './curate-runs.mjs';
import { runAgent } from './curate-bg-agent.mjs';

export const BG_LATEST = 30, BG_BATCH = 3, BG_PARALLEL = 4; // units per run, units per extractor, extractors at once

const BANK_JS = join(ROOT, 'bin', 'bank.mjs');
const cli = args => {
  const r = spawnSync(process.execPath, [BANK_JS, ...args], { env: { ...process.env, [BG_ENV]: '1' }, encoding: 'utf8', maxBuffer: 1 << 26 });
  return { code: r.status ?? 1, stdout: r.stdout || '' };
};
const curate = (sub, ...a) => cli(['curate', sub, ...a]);
const ctxOf = role => cli(['context', 'agent', role]).stdout.trim();
const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');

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

export async function runBg({ project }) {
  const cacheDir = CURATE_CACHE;
  let runDir = null;
  let cost = 0, called = false; // summed costUsd of every runAgent call, respawns included
  const costField = () => called ? { costUsd: Math.round(cost * 1e4) / 1e4 } : {};
  const fail = step => { if (runDir) writeStatus(runDir, { state: 'failed', project, step, ...costField() }); return 1; };
  const step = s => writeStatus(runDir, { state: 'running', project, step: s });
  try {
    const prep = curate('prep', '--project', project, '--stage', '--batch', String(BG_BATCH), '--latest', String(BG_LATEST));
    const m = prep.stdout.match(/^run (\S+) \S+: (\d+) units in (\d+) batches/m);
    if (prep.code !== 0 || !m) return prep.code === 0 && /nothing to curate/.test(prep.stdout) ? 0 : 1;
    const id = m[1], units = Number(m[2]), nb = Number(m[3]);
    runDir = join(cacheDir, id);
    const common = { bank: BANK, repo: ROOT, project };
    const ask = async (role, prompt) => {
      const r = await runAgent({ role, runDir, bank: BANK, prompt });
      called = true;
      if (typeof r.costUsd === 'number') cost += r.costUsd;
      const u = r.usage;
      try {
        appendAgentRow(runDir, { role, ok: r.ok, ms: r.ms, model: u?.model ?? null, in: u?.input ?? null, cw: u?.cw ?? null, cr: u?.cr ?? null, out: u?.out ?? null, reportedUsd: r.costUsd ?? null, ...(r.error ? { error: r.error } : {}) });
      } catch { /* cost rows are best effort; the run goes on */ }
      return r;
    };

    if (units > 0) {
      step('extract');
      const exCtx = ctxOf('extractor');
      const exPrompt = k => lines({ ...common, out: join(runDir, `batch-${k}.json`), units: join(runDir, `batch-${k}.prompt.md`) }) + '\n' + exCtx;
      const batches = Array.from({ length: nb }, (_, i) => i + 1);
      if ((await pool(batches, BG_PARALLEL, k => ask('extractor', exPrompt(k)))).some(r => !r.ok)) return fail('extract');

      step('validate');
      let v = curate('validate', '--run', id);
      if (v.code !== 0) {
        const bad = (v.stdout.trim().split('\n').pop().match(/^failed: ([\d,]+)$/) || [])[1];
        if (!bad) return fail('validate');
        const ks = bad.split(',').map(Number);
        const errOf = k => v.stdout.split('\n').filter(l => l.startsWith(`batch-${k}:`)).join('\n');
        if ((await pool(ks, BG_PARALLEL, k => ask('extractor', exPrompt(k) + '\n' + errOf(k)))).some(r => !r.ok)) return fail('extract');
        step('validate');
        if (curate('validate', '--run', id).code !== 0) return fail('validate');
      }
      for (const s of ['grep', 'inputs']) { step(s); if (curate(s, '--run', id).code !== 0) return fail(s); }

      step('write');
      const wPrompt = lines({ ...common, facts: join(runDir, 'claims-fact-grepped.json'), index: join(runDir, 'index.txt'), decisions: join(runDir, 'decisions-note.txt'), out: join(runDir, 'writer', 'manifest.json'), stage: join(runDir, 'stage') }) + '\n' + ctxOf('writer');
      const dPrompt = lines({ ...common, lessons: join(runDir, 'claims-lesson.json'), index: join(runDir, 'index.txt'), rules: join(runDir, 'rules.json'), skills: join(runDir, 'skills.txt'), decisions: join(runDir, 'decisions-rule.txt'), out: join(runDir, 'drafts.json') }) + '\n' + ctxOf('drafter');
      const [w, d] = await Promise.all([ask('writer', wPrompt), ask('drafter', dPrompt)]);
      if (!w.ok) return fail('write');
      if (!d.ok) return fail('draft');

      step('verify');
      let ver = curate('verify', '--run', id);
      if (ver.code !== 0) {
        const errs = ver.stdout.split('\n').filter(l => l.trim() && l !== 'verify failed');
        const b = blame(errs), tail = '\n' + errs.join('\n');
        const [w2, d2] = await Promise.all([b.writer ? ask('writer', wPrompt + tail) : { ok: true }, b.drafter ? ask('drafter', dPrompt + tail) : { ok: true }]);
        if (!w2.ok) return fail('write');
        if (!d2.ok) return fail('draft');
        step('verify');
        ver = curate('verify', '--run', id);
        if (ver.code !== 0) return fail('verify');
      }
    } else {
      step('validate');
      if (curate('validate', '--run', id).code !== 0) return fail('validate');
      step('verify');
      if (curate('verify', '--run', id).code !== 0) return fail('verify');
    }

    const c = runCounts(runDir);
    writeStatus(runDir, { state: 'ready', project, counts: { drafts: c.drafts ?? 0, updates: c.notesUpdated ?? 0, newNotes: c.notesNew ?? 0 }, ...costField() });
    return 0;
  } catch {
    return fail('verify');
  } finally {
    releaseLock(cacheDir);
  }
}
