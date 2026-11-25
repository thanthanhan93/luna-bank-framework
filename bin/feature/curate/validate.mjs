// curate validate: checks batch JSONs from extractors and writes claims-<kind>.json
// (repo-grep/writer inputs) and drops.json for the run.
// Any error fails a batch (exit 1, `failed: <k,..>`), so the driver retries it. With --final (the driver's call after
// that retry) only format errors fail: omission errors are accepted and item candidates are dropped into drops.json.
import { runFiles } from '../../entity/run.mjs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../../infra/roots.mjs';
import { load2 } from '../../infra/fs.mjs';
import { readJson, writeJson } from '../../infra/util.mjs';
import { validateBatch } from './schema.mjs';
import { appendFinding, CLASSES } from '../../entity/findings.mjs';

export function validate(R, ctx) {
  const { has } = ctx;
  const final = ctx.o?.final === true;
  const n = R.batches.length;
  const errs = [];
  const failed = [];
  const c = { fact: new Map(), lesson: [], drop: [] };

  for (let k = 1; k <= n; k++) {
    const nl = f => load2(join(BANK, 'work', R.project, 'log', f)).split('\n').length;
    const info = R.batches[k - 1].map(i => R.units[i]).map(u => ({
      log: u.log,
      lines: nl(u.log),
      logText: load2(join(BANK, 'work', R.project, 'log', u.log)),
    }));
    const f = runFiles(R.dir).extractOut(k);
    let obj, readErr = null;
    try { obj = readJson(f); } catch (x) { readErr = existsSync(f) ? `invalid JSON: ${x.message}` : `missing batch-${k}.json`; }
    const v = readErr ? { errors: [{ class: CLASSES.format, message: readErr }], cands: [] } : validateBatch(obj, info, R.project, has);
    v.errors.forEach(x => appendFinding(R.dir, { step: 'validate', severity: 'error', class: x.class, message: `batch-${k}: ${x.message}`, src: x.src }));
    if (final ? v.errors.some(x => x.class === CLASSES.format) : v.errors.length) {
      failed.push(k);
      errs.push(...v.errors.map(x => `batch-${k}: ${x.message}`));
    } else {
      for (const x of v.cands) {
        if (x.label === 'fact') {
          (c.fact.get(x.scope) || c.fact.set(x.scope, []).get(x.scope)).push(x);
        } else {
          c[x.label].push(x);
        }
      }
    }
  }

  if (failed.length) {
    for (const m of errs) console.log(m);
    console.log(`failed: ${failed.join(',')}`);
    return 1;
  }

  const claimObj = x => ({ id: x.id, line: x.line, section: x.section, claim: x.claim, scope: x.scope, log: x.log });
  const loadedByLog = new Map((R.units || []).filter(u => Array.isArray(u.loadedSkills) && u.loadedSkills.length).map(u => [u.log, u.loadedSkills]));

  const facts = [...c.fact.values()].flat();
  writeJson(runFiles(R.dir).claimsFact, facts.map(claimObj));
  writeJson(runFiles(R.dir).claimsLesson, c.lesson.map(x => {
    const loaded = loadedByLog.get(x.log);
    return { ...claimObj(x), ...(x.quote ? { quote: x.quote } : {}), ...(loaded ? { loaded_skills: loaded } : {}) };
  }));
  writeJson(runFiles(R.dir).drops, c.drop);
  for (const x of c.drop) appendFinding(R.dir, { step: 'validate', severity: 'dropped', message: `dropped ${x.reason} ${x.id ?? x.src ?? x.log}: ${x.claim}`, src: x.src ?? `${x.log}:${x.line}` });

  const factCount = facts.length;
  console.log(
    `validated ${n} batches: ${factCount} facts in ${c.fact.size} scopes, ` +
    `${c.lesson.length} lessons, ${c.drop.length} drops`
  );
  return 0;
}
