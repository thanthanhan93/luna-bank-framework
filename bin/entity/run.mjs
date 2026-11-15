// Run entity: the one owner of a curate run's id format, its dir under the cache and the `units.json` schema.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from './cache.mjs';
import { readJson, writeJson } from '../infra/util.mjs';

export const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/; // <yyyymmdd>-<hhmmss>-<project>[-<n>]

export const runDir = (bank, run) => join(curateDir(bank), run);

// The one owner of every file name in a run dir: one folder per step, named after it.
// Run level (no step): units.json, status.json, roles.jsonl (one line per role call; `status --why` reads it),
// findings.jsonl (every bad event of the run; format owned by entity/findings.mjs),
// committed.txt (stays here: `runState` reads it to mark a run reviewed).
export function runFiles(dir) {
  const at = (step, ...rest) => join(dir, step, ...rest);
  const decisions = k => at('inputs', `decisions-${k}.txt`);
  const draftDir = at('draft'); // the drafter stages rule and skill drafts under the dir of its `out=`
  return {
    dir,
    units: join(dir, 'units.json'),
    status: join(dir, 'status.json'),
    roles: join(dir, 'roles.jsonl'),
    findings: join(dir, 'findings.jsonl'),
    committed: join(dir, 'committed.txt'),
    prepPrompt: k => at('prep', `batch-${k}.prompt.md`),
    extractOut: k => at('extract', `batch-${k}.json`),
    claimsFact: at('validate', 'claims-fact.json'),
    claimsLesson: at('validate', 'claims-lesson.json'),
    drops: at('validate', 'drops.json'),
    claimsGrepped: at('grep', 'claims-fact-grepped.json'),
    index: at('inputs', 'index.txt'),
    rules: at('inputs', 'rules.json'),
    skills: at('inputs', 'skills.txt'),
    decisions,
    manifest: at('write', 'manifest.json'),
    stage: at('write', 'stage'),
    drafts: at('draft', 'drafts.json'),
    draftDir,
    draftFile: target => join(draftDir, target),
    summary: at('verify', 'summary.txt'),
    apply: at('apply', 'apply.json'),
    shown: at('apply', 'shown.json'),
    applyPending: at('apply', 'apply-pending.json'),
    dropped: at('apply', 'dropped.json'),
    refused: at('apply', 'refused.json'),
    tmp: at('apply', 'tmp'),
    moving: at('apply', 'moving'),
    body: at('commit', 'body.txt'),
    roleSave: (role, attempt) => at(ROLE_STEP[role], `role-${role}-${attempt}.json`),
  };
}
const ROLE_STEP = { extractor: 'extract', writer: 'write', drafter: 'draft' };

// Saved role stdout files of a run, across the step folders that hold them.
export const roleSaveFiles = dir => Object.values(ROLE_STEP).flatMap(step => {
  try { return readdirSync(join(dir, step)).filter(f => /^role-.*\.json$/.test(f)).sort().map(f => join(dir, step, f)); } catch { return []; }
});

// runFiles plus the flat layout older runs left (`<run>/apply.json`, `<run>/drafts.json`; pruned 30 days after review): an existing flat file wins only when the step-folder file is absent.
export function runFilesOrFlat(dir) {
  const F = runFiles(dir);
  const pick = (p, name) => !existsSync(p) && existsSync(join(dir, name)) ? join(dir, name) : p;
  return { ...F, drafts: pick(F.drafts, 'drafts.json'), apply: pick(F.apply, 'apply.json') };
}

export const unitsPath = (bank, run) => runFiles(runDir(bank, run)).units;
export const runExists = (bank, run) => RUN_RE.test(run) && existsSync(unitsPath(bank, run));

// UTC second-resolution stamp: yyyymmdd-hhmmss.
export const runStamp = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');

// Run ids are second-resolution: bump a numeric suffix so two preps in one second never alias into one run dir.
export function newRunId(bank, stamp, project) {
  const base = `${stamp}-${project}`;
  let run = base;
  for (let n = 2; existsSync(runDir(bank, run)); n++) run = `${base}-${n}`;
  return run;
}

export const readUnits = (bank, run) => readJson(unitsPath(bank, run));

// Names of the log, stub and noise files a run holds (units.json `units` and `noise`).
export const sourceFiles = u => [...new Set([...(u?.units || []).flatMap(x => [x?.log, x?.stub]), ...(u?.noise || [])].filter(Boolean))];

// units.json schema; field order is the file's key order.
export const writeUnits = (bank, run, { project, batch, budget, batches, units, noise, started, startCommit, staged }) =>
  writeJson(unitsPath(bank, run), { project, run, batch, budget, batches, units, noise, started, startCommit, ...(staged ? { staged: true } : {}) });
