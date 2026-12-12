// Collector for kind `test-run-week`: one row per day of an ended ISO week and project from cached test-run results; a test's `flakyHeads` counts the clean heads that both failed and passed it within that day; `kind` is the test file's kind (TEST_KINDS in entity/test-kind.mjs) read from the file under repoRoot at collect time; `orphansMax` is the most processes any of the day's runs left alive at suite end (omitted when no run recorded it).
import { isoWeek, dayOf, comparePeriods } from '../../../entity/period.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTestResults } from '../../../entity/test-result.mjs';
import { testKindOf } from '../../../entity/test-kind.mjs';
import { ROOT } from '../../../infra/roots.mjs';

/** @param {string} path @returns {string | null} null only when the file does not exist */
function readSource(path) {
  try { return readFileSync(path, 'utf8'); } catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT') return null;
    throw e;
  }
}

/**
 * @param {string} bank
 * @param {number | Date} now
 * @param {string} repoRoot
 */
function testRunWeekRows(bank, now, repoRoot) {
  /** @type {Map<string, ReturnType<typeof testKindOf>>} */
  const kinds = new Map();
  /** @param {string} file */
  const kindOf = file => {
    let k = kinds.get(file);
    if (!k) {
      kinds.set(file, k = testKindOf(readSource(join(repoRoot, file))));
    }
    return k;
  };
  const current = isoWeek(new Date(now));
  /** @type {Map<string, { week: string, day: string, project: string, records: ReturnType<typeof readTestResults> }>} */
  const groups = new Map();
  for (const r of readTestResults(bank)) {
    const t = Date.parse(r.ts);
    if (!Number.isFinite(t)) continue;
    const week = isoWeek(new Date(t));
    if (comparePeriods(week, current) >= 0) continue;
    const day = dayOf(t), project = r.project || 'unknown';
    const id = `${day}|${project}`;
    let g = groups.get(id);
    if (!g) groups.set(id, g = { week, day, project, records: [] });
    g.records.push(r);
  }

  const out = [];
  for (const g of groups.values()) {
    let failedRuns = 0;
    /** @type {Map<string, { file: string, name: string }>} */
    const failingTests = new Map();
    /** @type {number | null} */
    let orphansMax = null;
    for (const r of g.records) {
      if (typeof r.orphans === 'number') orphansMax = Math.max(orphansMax ?? 0, r.orphans);
      const failed = Array.isArray(r.failed) ? r.failed : [];
      if (r.exit !== 0 || failed.length > 0) failedRuns++;
      for (const f of failed) {
        if (!f?.file || !f?.name) continue;
        const k = `${f.file}\0${f.name}`;
        if (!failingTests.has(k)) failingTests.set(k, { file: f.file, name: f.name });
      }
    }

    const tests = [];
    for (const [k, { file, name }] of failingTests) {
      let fails = 0;
      let passes = 0;
      /** @type {Map<string, { fail: boolean, pass: boolean }>} */
      const byHead = new Map();
      for (const r of g.records) {
        const failedSet = new Set((r.failed ?? []).map(f => `${f.file}\0${f.name}`));
        const didFail = failedSet.has(k);
        const fileRan = Boolean(r.files && Object.hasOwn(r.files, file));
        if (didFail) fails++;
        else if (fileRan) passes++;
        if (!r.dirty && r.head && (didFail || fileRan)) {
          let h = byHead.get(r.head);
          if (!h) byHead.set(r.head, h = { fail: false, pass: false });
          if (didFail) h.fail = true;
          else if (fileRan) h.pass = true;
        }
      }
      let flakyHeads = 0;
      for (const h of byHead.values()) if (h.fail && h.pass) flakyHeads++;
      tests.push({ file, name, kind: kindOf(file), fails, passes, flakyHeads });
    }
    tests.sort((a, b) => b.fails - a.fails || a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
    out.push({ kind: 'test-run-week', week: g.week, day: g.day, project: g.project, runs: g.records.length, failedRuns, tests, ...(orphansMax === null ? {} : { orphansMax }) });
  }
  return out;
}

export default {
  kind: 'test-run-week',
  /** @param {{ bank: string, now: number | Date, repoRoot?: string }} ctx */
  collect({ bank, now, repoRoot = ROOT }) { return testRunWeekRows(bank, now, repoRoot); },
};
