// curate validate: checks batch JSONs from extractors and writes claims-<kind>.json
import { runFiles } from '../../entity/run.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { load2 } from '../../infra/fs.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { validateBatch } from './schema.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';

/**
 * @param {{ dir: string, project: string, batches: number[][], units: Array<{ log: string, loadedSkills?: string[] }> }} R
 * @param {{ has: (p: string) => boolean, o?: { final?: boolean } }} ctx
 */
export function validate(R, ctx) {
  const { has } = ctx;
  const final = ctx.o?.final === true;
  const n = R.batches.length;
  /** @type {string[]} */
  const errs = [];
  /** @type {number[]} */
  const failed = [];
  /** @type {{ fact: Map<unknown, Array<Record<string, unknown>>>, lesson: Array<Record<string, unknown>>, drop: Array<Record<string, unknown>> }} */
  const c = { fact: new Map(), lesson: [], drop: [] };

  for (let k = 1; k <= n; k++) {
    /** @param {string} f */
    const nl = f => load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
    const info = R.batches[k - 1].map(i => R.units[i]).map(u => ({
      log: u.log,
      lines: nl(u.log),
      logText: load2(join(BANK, 'work', R.project, 'log', u.log)),
    }));
    const f = runFiles(R.dir).extractOut(k);
    /** @type {Record<string, unknown> | undefined} */
    let obj;
    /** @type {string | null} */
    let readErr = null;
    try { obj = readJson(f); } catch (x) {
      const err = /** @type {Error} */ (x);
      readErr = existsSync(f) ? `invalid JSON: ${err.message}` : `missing batch-${k}.json`;
    }
    const v = readErr ? { errors: [{ class: CLASSES.format, message: readErr }], cands: [] } : validateBatch(/** @type {Record<string, unknown>} */ (obj), info, R.project, has);
    v.errors.forEach(x => appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'validate', severity: 'error', class: x.class, message: `batch-${k}: ${x.message}`, src: x.src }))));
    if (final ? v.errors.some(x => x.class === CLASSES.format) : v.errors.length) {
      failed.push(k);
      errs.push(...v.errors.map(x => `batch-${k}: ${x.message}`));
    } else {
      for (const x of v.cands) {
        if (x.label === 'fact') {
          let bucket = c.fact.get(x.scope);
          if (!bucket) { bucket = []; c.fact.set(x.scope, bucket); }
          bucket.push(x);
        } else {
          c[/** @type {'lesson' | 'drop'} */ (x.label)].push(x);
        }
      }
    }
  }

  if (failed.length) {
    for (const m of errs) console.log(m);
    console.log(`failed: ${failed.join(',')}`);
    return 1;
  }

  /** @param {Record<string, unknown>} x */
  const claimObj = x => ({ id: x.id, line: x.line, section: x.section, claim: x.claim, scope: x.scope, log: x.log });
  const loadedByLog = new Map((R.units || []).filter(u => Array.isArray(u.loadedSkills) && u.loadedSkills.length).map(u => [u.log, u.loadedSkills]));

  const facts = [...c.fact.values()].flat();
  writeJson(runFiles(R.dir).claimsFact, facts.map(claimObj));
  writeJson(runFiles(R.dir).claimsLesson, c.lesson.map(x => {
    const loaded = loadedByLog.get(/** @type {string} */ (x.log));
    return { ...claimObj(x), ...(x.quote ? { quote: x.quote } : {}), ...(loaded ? { loaded_skills: loaded } : {}) };
  }));
  writeJson(runFiles(R.dir).drops, c.drop);
  for (const x of c.drop) appendFinding(R.dir, /** @type {Parameters<typeof appendFinding>[1]} */ (/** @type {unknown} */ ({ step: 'validate', severity: 'dropped', message: `dropped ${x.reason} ${x.id ?? x.src ?? x.log}: ${x.claim}`, src: x.src ?? `${x.log}:${x.line}` })));

  const factCount = facts.length;
  console.log(
    `validated ${n} batches: ${factCount} facts in ${c.fact.size} scopes, ` +
    `${c.lesson.length} lessons, ${c.drop.length} drops`
  );
  return 0;
}
