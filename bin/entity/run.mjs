// Run entity: the one owner of a curate run's id format, its dir under the cache and the `units.json` schema.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from './cache.mjs';
import { readJson, writeJson } from '../infra/util.mjs';

export const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/;

/** Names of the run dirs under a bank's curate cache; empty when the cache is missing. @param {string} bank @returns {string[]} */
export const runNames = bank => { try { return readdirSync(curateDir(bank)).filter(n => RUN_RE.test(n)); } catch { return []; } };
/** @param {string} run */
export const runProject = run => (RUN_RE.test(run) ? run.slice(16).replace(/-\d+$/, '') : '');

const RUN_START_RE = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/;
/** @param {string} run */
export const runDate = run => { const m = RUN_START_RE.exec(run); return m ? new Date(Date.UTC(+m[1], /** @type {number} */ (/** @type {unknown} */ (m[2])) - 1, +m[3], +m[4], +m[5], +m[6])) : null; };

/** @param {string} bank @param {string} run */
export const runDir = (bank, run) => join(curateDir(bank), run);

/** @param {string} dir */
export function runFiles(dir) {
  /** @param {string} step @param {string[]} rest */
  const at = (step, ...rest) => join(dir, step, ...rest);
  /** @param {string | number} k */
  const decisions = k => at('inputs', `decisions-${k}.txt`);
  const draftDir = at('draft');
  return {
    dir,
    units: join(dir, 'units.json'),
    status: join(dir, 'status.json'),
    roles: join(dir, 'roles.jsonl'),
    findings: join(dir, 'findings.jsonl'),
    committed: join(dir, 'committed.txt'),
    /** @param {string | number} k */
    prepPrompt: k => at('prep', `batch-${k}.prompt.md`),
    /** @param {string | number} k */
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
    /** @param {string} target */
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
    /** @param {string} role @param {string | number} attempt */
    roleSave: (role, attempt) => at(ROLE_STEP[role], `role-${role}-${attempt}.json`),
  };
}
/** @type {Record<string, string>} */
const ROLE_STEP = { extractor: 'extract', writer: 'write', drafter: 'draft' };

/** @param {string} dir */
export const roleSaveFiles = dir => Object.values(ROLE_STEP).flatMap(step => {
  try { return readdirSync(join(dir, step)).filter(f => /^role-.*\.json$/.test(f)).sort().map(f => join(dir, step, f)); } catch { return []; }
});

/** @param {string} dir */
export function runFilesOrFlat(dir) {
  const F = runFiles(dir);
  /** @param {string} p @param {string} name */
  const pick = (p, name) => !existsSync(p) && existsSync(join(dir, name)) ? join(dir, name) : p;
  return { ...F, drafts: pick(F.drafts, 'drafts.json'), apply: pick(F.apply, 'apply.json') };
}

/** @param {string} bank @param {string} run */
export const unitsPath = (bank, run) => runFiles(runDir(bank, run)).units;
/** @param {string} bank @param {string} run */
export const runExists = (bank, run) => RUN_RE.test(run) && existsSync(unitsPath(bank, run));

export const runStamp = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');

/** @param {string} bank @param {string} stamp @param {string} project */
export function newRunId(bank, stamp, project) {
  const base = `${stamp}-${project}`;
  let run = base;
  for (let n = 2; existsSync(runDir(bank, run)); n++) run = `${base}-${n}`;
  return run;
}

/** @param {string} bank @param {string} run */
export const readUnits = (bank, run) => readJson(unitsPath(bank, run));

/**
 * @param {{ units?: { log?: string, stub?: string | null }[], noise?: string[] } | null | undefined} u
 * @returns {string[]}
 */
export const sourceFiles = u => /** @type {string[]} */ ([...new Set([...(u?.units || []).flatMap(x => [x?.log, x?.stub]), ...(u?.noise || [])].filter(Boolean))]);

/**
 * @param {string} bank
 * @param {string} run
 * @param {{ project: string, batch: unknown, budget: unknown, batches: unknown, units: unknown, noise: unknown, started: unknown, startCommit: unknown }} data
 */
export const writeUnits = (bank, run, { project, batch, budget, batches, units, noise, started, startCommit }) =>
  writeJson(unitsPath(bank, run), { project, run, batch, budget, batches, units, noise, started, startCommit });
