// Test result entity: owns test-results cache paths, record schema, write/prune and read. Used by: tools/test-run/test-run.mjs and bin/feature/audit/collect/test-run-week.mjs.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { today, DATE_RE } from '../infra/time.mjs';
import { cfg, DAY_MS } from '../infra/config.mjs';
import { dirs } from '../infra/fs.mjs';
import { isProjectName } from './project.mjs';
import { cacheRoot, initCacheDir } from './cache.mjs';

/** @param {number} n */
const pad2 = n => String(n).padStart(2, '0');

/** @param {Date} d */
const timePart = d => `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;

/** @param {string} [bank] */
export const testResultsRoot = (bank = BANK) => join(cacheRoot(bank), 'test-results');

/** @param {string} bank @param {unknown} [project] */
export const testResultDir = (bank, project) => join(testResultsRoot(bank), typeof project === 'string' && isProjectName(project) ? project : 'unknown');

/**
 * @typedef {{ file: string, name: string }} TestFailure
 * @typedef {{ ts: string, project: string, branch: string, head: string, dirty: boolean, mode: 'full' | 'changed', exit: number, orphans: number | null, files: Record<string, { pass: number, fail: number }>, failed: TestFailure[] }} TestResultRecord
 */

/** @param {unknown} rec @param {Date} now @returns {TestResultRecord | null} */
function shape(rec, now) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const d = /** @type {Record<string, unknown>} */ (rec);
  const mode = d.mode === 'changed' ? 'changed' : d.mode === 'full' ? 'full' : null;
  if (!mode || typeof d.exit !== 'number') return null;
  const files = d.files && typeof d.files === 'object' && !Array.isArray(d.files) ? /** @type {Record<string, { pass: number, fail: number }>} */ (d.files) : {};
  const failed = Array.isArray(d.failed)
    ? d.failed.filter(f => f && typeof f === 'object' && typeof f.file === 'string' && typeof f.name === 'string').map(f => ({ file: f.file, name: f.name }))
    : [];
  return {
    ts: typeof d.ts === 'string' && d.ts ? d.ts : now.toISOString(),
    project: typeof d.project === 'string' && d.project ? d.project : 'unknown',
    branch: typeof d.branch === 'string' ? d.branch : '',
    head: typeof d.head === 'string' ? d.head : '',
    dirty: Boolean(d.dirty),
    mode,
    exit: d.exit,
    orphans: typeof d.orphans === 'number' && Number.isInteger(d.orphans) && d.orphans >= 0 ? d.orphans : null,
    files,
    failed,
  };
}

/** @param {string} bank @param {Date} now */
export function pruneTestResults(bank, now) {
  const cutoff = today(new Date(now.getTime() - cfg('windows.signal_days') * DAY_MS));
  const root = testResultsRoot(bank);
  for (const p of dirs(root)) {
    let files = /** @type {string[]} */ ([]);
    try { files = readdirSync(join(root, p)); } catch { continue; }
    for (const f of files) {
      if (f.endsWith('.json') && DATE_RE.test(f.slice(0, 10)) && f.slice(0, 10) < cutoff) {
        rmSync(join(root, p, f), { force: true });
      }
    }
  }
}

/** @param {unknown} rec @param {{ bank?: string, now?: Date, pid?: number }} [opts] */
export function writeTestResult(rec, { bank = BANK, now = new Date(), pid = process.pid } = {}) {
  const r = shape(rec, now);
  if (!r || !existsSync(bank)) return false;
  const dir = testResultDir(bank, r.project);
  const file = join(dir, `${today(now)}-${timePart(now)}-${pid}.json`);
  try {
    initCacheDir(bank, { ignoreGitignoreError: true });
    mkdirSync(dir, { recursive: true });
    pruneTestResults(bank, now);
    writeFileSync(file, `${JSON.stringify(r)}\n`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`bank: test-results write failed (${file}): ${msg}`);
    return false;
  }
}

/** @param {string} [bank] @param {{ warn?: (m: string) => void }} [opts] @returns {TestResultRecord[]} */
export function readTestResults(bank = BANK, { warn = m => console.error(`bank: ${m}`) } = {}) {
  const out = /** @type {TestResultRecord[]} */ ([]);
  const root = testResultsRoot(bank);
  for (const p of dirs(root).sort()) {
    const dir = join(root, p);
    let files = /** @type {string[]} */ ([]);
    try { files = readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { continue; }
    for (const f of files) {
      const full = join(dir, f);
      let text = '';
      try { text = readFileSync(full, 'utf8'); } catch (err) { warn(`test-results: ${full}: ${err instanceof Error ? err.message : String(err)}`); continue; }
      try {
        const obj = JSON.parse(text);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) out.push(obj);
        else warn(`test-results: ${full}: invalid record skipped`);
      } catch {
        warn(`test-results: ${full}: malformed JSON skipped`);
      }
    }
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}
