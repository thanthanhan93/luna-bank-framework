// Background-curate run state: status.json per run dir and the open-run listing. Domain module; imports node: builtins and util.mjs only.
// RUN_STALE_MS must exceed the worst-case run time (sum of role timeouts over the run's waves) so a live run is never reclaimed as failed.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './util.mjs';

export const READY_EXPIRY_MS = 7 * 864e5, RUN_STALE_MS = 2 * 36e5;

export function writeStatus(runDir, s) {
  writeJson(join(runDir, 'status.json'), { ...s, at: Date.now() });
}

export function readStatus(runDir) {
  try { return readJson(join(runDir, 'status.json')); } catch { return null; }
}

export function runState(runDir, now = Date.now()) {
  const s = readStatus(runDir);
  if (!s) return null;
  if (existsSync(join(runDir, 'committed.txt'))) return 'reviewed';
  if (s.state === 'running') return now - s.at > RUN_STALE_MS ? 'failed' : 'running';
  if (s.state === 'ready') return now - s.at > READY_EXPIRY_MS ? 'expired' : 'ready';
  return s.state === 'failed' ? 'failed' : null;
}

export function openRuns(cacheDir, now = Date.now()) {
  if (!existsSync(cacheDir)) return [];
  const out = [];
  for (const run of readdirSync(cacheDir)) {
    const dir = join(cacheDir, run);
    const state = runState(dir, now);
    if (state !== 'running' && state !== 'ready') continue;
    let u;
    try { u = readJson(join(dir, 'units.json')); } catch { continue; }
    out.push({ run, dir, project: u.project, state, files: Object.keys(u.files || {}) });
  }
  return out;
}
