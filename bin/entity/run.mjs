// Run entity: the one owner of a curate run's id format, its dir under the cache and the `units.json` schema.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { curateDir } from './cache.mjs';
import { readJson, writeJson } from '../infra/util.mjs';

export const RUN_RE = /^\d{8}-\d{6}-\w[\w.-]*$/; // <yyyymmdd>-<hhmmss>-<project>[-<n>]

export const runDir = (bank, run) => join(curateDir(bank), run);
export const unitsFile = dir => join(dir, 'units.json'); // dir-based: callers that hold a run dir, not a bank
export const unitsPath = (bank, run) => unitsFile(runDir(bank, run));
export const rolesLogFile = dir => join(dir, 'roles.jsonl'); // driver appends one line per role call; `status --why` reads it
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
